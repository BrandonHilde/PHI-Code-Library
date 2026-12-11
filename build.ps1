# Builds the libraries in dependency order into dist/, and runs their tests.
#
#   .\build.ps1             every library
#   .\build.ps1 image       one library, and what it depends on
#   .\build.ps1 -Test       and run the tests: the everyday ones, test_*.phi
#   .\build.ps1 web -Test -Only test_css,test_page
#                           only the test programs whose names start with those: a library whose
#                           tests take over 3 minutes is run in groups, each well under (see
#                           docs/conventions.md)
#   .\build.ps1 -Test -Release
#                           and the release ones too, release_*.phi: the edge cases, fuzzing and
#                           stress that wait until a library is near release
#
# This only makes .philib files. Which systems they hold, and which systems a program built with
# them runs on, is up to PHI's compiler and the project using the library.
#
# It works this way because of how PHI finds libraries (plan.md has the details):
#  - `use` has no include path, so a library's dependencies are copied next to its main file
#  - a program needs everything it reaches, so tests get the whole set copied beside them
#  - a .philib only loads with the phi that built it, so everything is always rebuilt
#
# The compiler is $env:PHI_EXE, or else the build in a PHI repo next to this one.
[CmdletBinding()]
param(
	[Parameter(Position = 0)]
	[string[]]$Name = @(),

	[switch]$Test,

	[switch]$Release,

	[int]$Timeout = 60,
	# only the test programs whose names start with this (test_css, say), so that a library with many
	# runs in groups, each well under 3 minutes
	[string[]]$Only = @()
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$dist = Join-Path $root 'dist'

# A path written with \ (as libraries.psd1's are), with this system's separator: phi on Linux
# takes / only
function ConvertTo-LocalPath {
	param([string]$Path)
	return $Path -replace '[\\/]', [IO.Path]::DirectorySeparatorChar
}

$phi = $env:PHI_EXE
if (-not $phi) {
	$exe = if ($env:OS -eq 'Windows_NT') { 'phi.exe' } else { 'phi' }
	$phi = Join-Path $root (ConvertTo-LocalPath "..\PHI\Compiler\Phi.Cli\bin\Debug\net10.0\$exe")
}
if (-not (Test-Path $phi)) {
	throw "phi not found at $phi. Build the PHI repo (dotnet build PHI.sln), or set PHI_EXE."
}
$phi = (Resolve-Path $phi).Path

# NASM's default optimizer takes minutes on code this size; -O1 takes seconds and is about 3% bigger
if (-not $env:NASMENV) {
	$env:NASMENV = '-O1'
}

# Runs phi, showing its output as it comes, and gives back its lines and exit code.
function Invoke-Phi {
	param([string[]]$Arguments)

	# (in Windows PowerShell, stderr through 2>&1 would otherwise stop the script)
	$ErrorActionPreference = 'Continue'
	$lines = New-Object System.Collections.Generic.List[string]
	& $phi @Arguments 2>&1 | ForEach-Object {
		$line = "$_"
		$lines.Add($line)
		Write-Host $line
	}
	return [pscustomobject]@{ Code = $LASTEXITCODE; Lines = $lines }
}

$manifest = Import-PowerShellDataFile (Join-Path $root 'libraries.psd1')
$libraries = @($manifest.Libraries)
foreach ($library in $libraries) {
	$library.Folder = ConvertTo-LocalPath $library.Folder
}

# Each library's dependencies must be listed before it, so one pass is the build order.
$known = @{}
foreach ($library in $libraries) {
	foreach ($used in $library.Uses) {
		if (-not $known.ContainsKey($used)) {
			throw "$($library.Name) uses $used, which must be listed before it in libraries.psd1."
		}
	}
	$known[$library.Name] = $library
}

# Every library something reaches, in build order.
function Get-Closure {
	param([string]$LibraryName)

	$found = New-Object System.Collections.Generic.List[string]
	foreach ($used in $known[$LibraryName].Uses) {
		foreach ($item in (Get-Closure $used)) {
			if (-not $found.Contains($item)) { $found.Add($item) }
		}
		if (-not $found.Contains($used)) { $found.Add($used) }
	}
	return $found
}

# What was asked for, by file name (imagelib) or folder (image), and what those need.
$wanted = New-Object System.Collections.Generic.HashSet[string]
if ($Name.Count -eq 0) {
	foreach ($library in $libraries) { [void]$wanted.Add($library.Name) }
}
else {
	foreach ($item in $Name) {
		$match = $libraries | Where-Object { $_.Name -eq $item -or (Split-Path $_.Folder -Leaf) -eq $item }
		if (-not $match) {
			throw "There's no library called $item in libraries.psd1."
		}
		[void]$wanted.Add($match.Name)
		foreach ($used in (Get-Closure $match.Name)) { [void]$wanted.Add($used) }
	}
}

if ($libraries.Count -eq 0) {
	Write-Host 'libraries.psd1 lists no libraries yet: nothing to build.'
	exit 0
}

New-Item -ItemType Directory -Force -Path $dist | Out-Null
$built = @($libraries | Where-Object { $wanted.Contains($_.Name) })

# ---------------------------------------------------------------- build

Push-Location $root
try {
	foreach ($library in $built) {
		$folder = Join-Path $root $library.Folder
		$source = Join-Path $library.Folder "$($library.Name).phi"
		if (-not (Test-Path (Join-Path $root $source))) {
			throw "$source doesn't exist."
		}

		foreach ($used in (Get-Closure $library.Name)) {
			Copy-Item (Join-Path $dist "$used.philib") $folder -Force
		}

		Write-Host "== building $($library.Name)"
		$result = Invoke-Phi @('build', $source, '--library', '-o', 'dist')
		if ($result.Code -ne 0) {
			Write-Host "FAILED: $($library.Name) didn't build." -ForegroundColor Red
			exit 1
		}

		$warnings = @($result.Lines | Where-Object { $_ -match '(^|: )warning: ' })
		if ($warnings.Count -gt 0) {
			Write-Host "FAILED: $($library.Name) has $($warnings.Count) warning(s), and warnings count as bugs here." -ForegroundColor Red
			exit 1
		}
	}
}
finally {
	Pop-Location
}

if (-not $Test) {
	Write-Host "Built $($built.Count) librar$(if ($built.Count -eq 1) { 'y' } else { 'ies' }) into dist/."
	exit 0
}

# ---------------------------------------------------------------- test

$results = New-Object System.Collections.Generic.List[object]

# A folder whose tests are one program (suite.phi: tools/suite.py makes it from test_*.phi) is built
# once for each system this computer runs programs for, not once a test: macOS here, and Linux's two
# when PHI_LINUX_RUN names a Linux machine (or Linux's two on Linux). It runs once, and what it prints
# is split at its "=== suite begin NAME" and "=== suite end NAME" lines into each test's part, which
# is checked against NAME.expected as `phi test` checks a program's (each line's trailing spaces and
# the blank lines at the ends don't count; what differs is saved to NAME.SYSTEM.actual). A test that
# fails runs once more by itself; one that stops the program is reported, and the tests after it run
# in another start.
# (Windows PowerShell 5.1, the one Windows comes with, has no $IsWindows, $IsMacOS or $IsLinux, and
# its .NET no ArgumentList or Kill($true): it only runs on Windows, and $desktop says it's the one)
$desktop = $PSVersionTable.PSEdition -ne 'Core'

function Get-SuiteSystems {
	$systems = @()
	if ($desktop -or $IsWindows) { $systems += 'windows64', 'windows' }
	elseif ($IsMacOS) {
		$systems += 'macos'
		if ($env:PHI_LINUX_RUN) { $systems += 'linux64', 'linux' }
	}
	elseif ($IsLinux) { $systems += 'linux64', 'linux' }
	return $systems
}

# one line of arguments for a program, as Windows' programs take them apart
function Join-SuiteArguments {
	param([string[]]$Arguments)
	return (@($Arguments | ForEach-Object { if ($_ -match '[\s"]' -or $_ -eq '') { '"' + ($_ -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"' } else { $_ } }) -join ' ')
}

function Get-SuiteNormal {
	param([string]$Text)
	$lines = ($Text -replace "`r", '') -split "`n" | ForEach-Object { $_.TrimEnd() }
	return ($lines -join "`n").Trim("`n")
}

# runs the suite (its arguments, a time limit): what it printed, and how it ended
function Invoke-SuiteProgram {
	param([string]$System, [string]$Program, [string[]]$Arguments, [int]$Seconds)
	$command = $Program
	$before = @()
	if ($System -like 'linux*' -and $IsMacOS) {
		$parts = @($env:PHI_LINUX_RUN -split ' ' | Where-Object { $_ -ne '' })
		$command = $parts[0]
		$before = @($parts | Select-Object -Skip 1) + $Program
	}
	$info = New-Object System.Diagnostics.ProcessStartInfo
	$info.FileName = $command
	if ($desktop) { $info.Arguments = Join-SuiteArguments @($before + $Arguments) }
	else { foreach ($a in $before + $Arguments) { $info.ArgumentList.Add($a) } }
	$info.RedirectStandardOutput = $true
	$info.RedirectStandardError = $true
	# a PHI program prints UTF-8; without this, Windows' .NET reads it in the console's code page (437)
	$info.StandardOutputEncoding = [System.Text.UTF8Encoding]::new($false)
	$info.StandardErrorEncoding = [System.Text.UTF8Encoding]::new($false)
	$info.UseShellExecute = $false
	$info.WorkingDirectory = (Get-Location).Path
	$process = [System.Diagnostics.Process]::Start($info)
	$out = $process.StandardOutput.ReadToEndAsync()
	$err = $process.StandardError.ReadToEndAsync()
	$timedOut = -not $process.WaitForExit($Seconds * 1000)
	if ($timedOut) {
		# (and what it started)
		if ($desktop) { & taskkill /t /f /pid $process.Id 2>&1 | Out-Null }
		else { $process.Kill($true) }
		$process.WaitForExit()
	}
	return [pscustomobject]@{ Output = $out.Result + $err.Result; Code = $(if ($timedOut) { -1 } else { $process.ExitCode }); TimedOut = $timedOut }
}

function Invoke-Suite {
	param([string[]]$Filters, [string]$Prefix = 'test_')
	# (the release tests' suite is release_suite.phi, made the same way: tools/suite.py --release)
	$suiteName = if ($Prefix -eq 'release_') { 'release_suite' } else { 'suite' }
	$names = @(Get-ChildItem . -Filter "$Prefix*.phi" | ForEach-Object { $_.BaseName } | Sort-Object |
		Where-Object { $_ -ne 'release_suite' } |
		Where-Object { $n = $_; @($Filters | Where-Object { $n.StartsWith($_) }).Count -gt 0 })
	if ($names.Count -eq 0) { return [pscustomobject]@{ Code = 0; Ran = 0 } }
	$code = 0
	$total = 0
	$passed = 0
	$alone = @()
	$systems = @(Get-SuiteSystems)
	if ($systems.Count -eq 0) {
		# (never "0/0 passed": tests that didn't run haven't passed)
		Write-Host "FAIL the suite: no system to run its $($names.Count) tests on was found" -ForegroundColor Red
		return [pscustomobject]@{ Code = 1; Ran = $names.Count }
	}
	foreach ($system in $systems) {
		$started = Get-Date
		$outDir = Join-Path 'build' "$suiteName.$system"
		$build = Invoke-Phi @('build', "$suiteName.phi", '-o', $outDir, '--target', $system)
		$program = Join-Path (Resolve-Path $outDir).Path $suiteName
		if ($system -like 'windows*') { $program += '.exe' }
		if ($build.Code -ne 0 -or -not (Test-Path $program)) {
			Write-Host "FAIL the suite ($system): it didn't build" -ForegroundColor Red
			$code = 1
			$total += $names.Count
			continue
		}
		$built = Get-Date
		# each test's part, from as many starts as it takes
		$parts = @{}
		$stopped = @{}
		$left = $names
		$seconds = [Math]::Max(600, $Timeout * $names.Count)
		while ($left.Count -gt 0) {
			# (all of them: no parameters; otherwise the ones left, by name)
			$arguments = @($left)
			if ($left.Count -eq $names.Count -and $Only.Count -eq 0) { $arguments = @() }
			$run = Invoke-SuiteProgram $system $program $arguments $seconds
			$text = $run.Output -replace "`r", ''
			$current = $null
			$buffer = New-Object System.Text.StringBuilder
			$seen = @()
			foreach ($line in $text -split "`n") {
				if ($line -match '^=== suite begin (\S+)$') { $current = $Matches[1]; [void]$buffer.Clear(); continue }
				if ($line -match '^=== suite end (\S+)$') {
					if ($current -eq $Matches[1]) { $parts[$current] = $buffer.ToString(); $seen += $current }
					$current = $null
					continue
				}
				if ($current) { [void]$buffer.Append($line).Append("`n") }
			}
			if ($current) {
				# (it stopped in this one)
				$why = if ($run.TimedOut) { "timed out after $seconds s" } else { "the program ended with $($run.Code)" }
				$stopped[$current] = "$why in it:`n" + $buffer.ToString()
				$seen += $current
			}
			$next = @($left | Where-Object { $seen -notcontains $_ })
			if ($next.Count -eq $left.Count) {
				foreach ($n in $left) { $stopped[$n] = "it didn't start: $($run.Output.Trim())" }
				break
			}
			$left = $next
		}
		# each test's part, against what it should be; one that's different runs once more by itself
		foreach ($name in $names) {
			$total++
			$actualFile = "$name.$system.actual"
			if (Test-Path $actualFile) { Remove-Item $actualFile }
			if (Test-Path "$name.$system.first.actual") { Remove-Item "$name.$system.first.actual" }
			# (as UTF-8, said outright: Windows PowerShell 5.1 would read a file with no mark at its
			# start in the system's own code page, and five of weblib's hold text past ASCII)
			$expected = Get-SuiteNormal (Get-Content -Raw -Encoding UTF8 "$name.expected" -ErrorAction SilentlyContinue)
			$got = if ($stopped.ContainsKey($name)) { $null } else { Get-SuiteNormal $parts[$name] }
			if ($got -ne $expected -and -not $stopped.ContainsKey($name)) {
				$first = $got
				$again = Invoke-SuiteProgram $system $program @($name) $Timeout
				$text = $again.Output -replace "`r", ''
				$m = [regex]::Match($text, "(?s)=== suite begin $name`n(.*?)`n=== suite end $name")
				if ($m.Success) { $got = Get-SuiteNormal $m.Groups[1].Value }
				if ($got -eq $expected) {
					# (it's said, and what it printed with the others is kept: see the end)
					$alone += "$name ($system)"
					[IO.File]::WriteAllText((Join-Path (Get-Location).Path "$name.$system.first.actual"), "$first")
				}
			}
			if ($stopped.ContainsKey($name)) {
				Write-Host "FAIL $name ($system)" -ForegroundColor Red
				Write-Host "     $($stopped[$name] -replace "`n", "`n     ")"
				[IO.File]::WriteAllText((Join-Path (Get-Location).Path $actualFile), $stopped[$name])
				$code = 1
			}
			elseif ($got -ne $expected) {
				Write-Host "FAIL $name ($system)" -ForegroundColor Red
				Write-Host "     output did not match (saved to $actualFile)"
				[IO.File]::WriteAllText((Join-Path (Get-Location).Path $actualFile), $got)
				$code = 1
			}
			else {
				$passed++
			}
		}
		$done = Get-Date
		Write-Host ("suite ({0}): {1} tests; built in {2:0} s, ran in {3:0} s" -f $system, $names.Count, ($built - $started).TotalSeconds, ($done - $built).TotalSeconds)
	}
	Write-Host "$passed/$total passed"
	if ($alone.Count -gt 0) {
		Write-Host "$($alone.Count) passed only by themselves: $($alone -join ', ')" -ForegroundColor Yellow
		Write-Host "(with the tests before them they printed something else, kept in NAME.SYSTEM.first.actual: the tests share a program, so something an earlier one left is worth a look)"
	}
	return [pscustomobject]@{ Code = $code; Ran = $names.Count }
}


function Add-Run {
	param([string]$LibraryName, [string]$Kind, [string]$Folder, [string]$Prefix = 'test_')

	Write-Host "== $LibraryName, $Kind tests"
	Push-Location $Folder
	try {
		$filters = @($Prefix)
		if ($Only.Count -gt 0) {
			# (a list from another shell arrives as one string: test_html,test_page)
			$filters = @($Only | ForEach-Object { $_ -split ',' } | Where-Object { $_ -ne '' } |
				ForEach-Object { if ($_.StartsWith($Prefix)) { $_ } else { $Prefix + $_ } })
		}
		$code = 0
		$ran = 0
		if (Test-Path $(if ($Prefix -eq 'release_') { 'release_suite.phi' } else { 'suite.phi' })) {
			# (its tests are one program: built once for each system, not once a test)
			$run = Invoke-Suite $filters $Prefix
			$code = $run.Code
			$ran = $run.Ran
			$filters = @()
		}
		foreach ($filter in $filters) {
			# a prefix none of this folder's programs has is left out
			$programs = @(Get-ChildItem . -Filter "$filter*.phi").Count
			if ($programs -eq 0) { continue }
			$ran += $programs
			$one = Invoke-Phi @('test', '.', '-f', $filter, '--timeout', "$Timeout")
			if ($one.Code -ne 0) { $code = $one.Code }
		}
		$run = [pscustomobject]@{ Code = $code; Ran = $ran }
	}
	finally {
		Pop-Location
	}
	$results.Add([pscustomobject]@{
			Library = $LibraryName
			Kind    = $Kind
			Result  = if ($run.Ran -eq 0) { 'none' } elseif ($run.Code -eq 0) { 'pass' } else { 'FAIL' }
		})
}

foreach ($library in $built) {
	$folder = Join-Path $root $library.Folder
	$useFolder = Join-Path (Join-Path $folder 'tests') 'use'
	$hasInternal = @(Get-ChildItem $folder -Filter 'test_*.phi').Count -gt 0
	$hasCompiled = (Test-Path $useFolder) -and @(Get-ChildItem $useFolder -Filter 'test_*.phi').Count -gt 0

	if (-not $hasInternal -and -not $hasCompiled) {
		Write-Host "note: $($library.Name) has no tests."
	}
	if ($hasInternal) {
		Add-Run $library.Name 'internal' $folder
	}
	if ($Release -and @(Get-ChildItem $folder -Filter 'release_*.phi').Count -gt 0) {
		Add-Run $library.Name 'release' $folder 'release_'
	}
	if ($hasCompiled) {
		foreach ($item in @((Get-Closure $library.Name)) + $library.Name) {
			Copy-Item (Join-Path $dist "$item.philib") $useFolder -Force
		}
		Add-Run $library.Name 'compiled' $useFolder
	}
}

Write-Host ''
$results | Format-Table -AutoSize | Out-String | Write-Host

if ($results.Count -eq 0) {
	Write-Host 'No tests were run.'
	exit 0
}
if (@($results | Where-Object { $_.Result -ne 'none' }).Count -eq 0) {
	Write-Host "FAILED: no test program's name starts with $($Only -join ', ')." -ForegroundColor Red
	exit 1
}
$results = @($results | Where-Object { $_.Result -ne 'none' })
$failed = @($results | Where-Object { $_.Result -eq 'FAIL' })
if ($failed.Count -gt 0) {
	Write-Host "FAILED: $($failed.Count) of $($results.Count) test runs." -ForegroundColor Red
	exit 1
}
Write-Host "All $($results.Count) test runs passed."
exit 0
