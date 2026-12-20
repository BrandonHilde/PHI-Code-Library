// Made by tools/web/make_temporal.py --calendars: the calendars that are tables, as ICU has
// them (read through Node). Run that to remake it; it says what the lines are.
var CHINESE_FIRST = 1600;
var CHINESE_START = [1600, 2, 14];
var CHINESE_DATA = (
  "2llA 1alA 5alC 1laA 5baL 2lbA 1alA 3alI 1baA 2lbA 2laE 3alA 2mlM 1amA 2laA 6laJ " +
  "2mlA 1amA 5alG 2laA 2mlA 2ldC 1alA 5alK 1daA 2ldA 2lbH 1alA 1daA 5aqE 2lbA 2laN " +
  "2qlA 1aqA 5amJ 2laA 2qlA 2llF 1amA 2laA 5laC 2llA 2ldL 1alA 1laA 5baH 2ldA 1alA " +
  "3alE 1baA 5aqN 2laA 3alA 2mlK 1amA 2laA 6laG 2mlA 1amA 5alC 2laA 5daL 2ldA 1alA " +
  "5alI 1daA 2ldA 2lbE 1alA 2qlM 1aqA 2lbA 2laJ 2qlA 1aqA 5amG 2laA 2qlA 2llD 1amA " +
  "5alL 1laA 2llA 2ldH 1alA 1laA 5baE 2ldA 2laN 3alA 1baA 5aqJ 2laA 3alA 2mlF 1aqA " +
  "2laA 6laD 2mlA 2llM 1alA 2laA 5daI 2llA 1alA 5alE 1daA 5baN 2lbA 1alA 2qlK 1baA " +
  "2lbA 2laG 2qlA 1baA 5amC 2laA 5laL 2mlA 1amA 5alI 1laA 2llA 2ldF 1alA 3alN 1baA " +
  "2ldA 2laJ 3alA 1baA 5aqG 2laA 3alA 2mlD 1aqA 5alL 2laA 2mlA 2llH 1alA 2laA 5daE " +
  "2llA 1alA 5alC 1daA 5baK 2lbA 1alA 2qlG 1baA 2lbA 2laD 2qlA 2mlM 1amA 2laA 5laI " +
  "2mlA 1amA 5alE 1laA 5daN 2ldA 1alA 3alK 1daA 2ldA 2laH 3alA 1daA 5aqD 2laA 6laL " +
  "2qlA 1aqA 5alI 2laA 2qlA 2llF 1alA 5alN 1laA 2llA 2lbJ 1alA 1laA 5baG 2lbA 1alA " +
  "3alE 1baA 5amM 2laA 2qlA 2mlI 1amA 2laA 5laF 2mlA 1amA 5alC 1laA 5daK 2ldA 1alA " +
  "3alG 1daA 2ldA 2laD 3alA 2qlM 1aqA 2laA 6laJ 2qlA 1aqA 5alF 2laA 5laN 2llA 1alA " +
  "5alK 1laA 2llA 2lbH 1alA 1laA 5baD 2lbA 2laL 3alA 1baA 5amI 2laA 3alA 2mlF 1amA " +
  "2laA 6laC 2mlA 2ldK 1alA 2laA 5daH 2ldA 1alA 5alE 1daA 5aqM 2lbA 1alA 2qlI 1aqA " +
  "2lbA 2laF 2qlA 1aqA 5amC 2laA 5laL 2llA 1alA 5alH 1laA 2llA 2lbD 1alA 3alM 1baA " +
  "2lbA 2laJ 3alA 1baA 5amF 2laA 6laN 2mlA 1amA 5alK 2laA 2mlA 2ldH 1alA 2laA 5daE " +
  "2ldA 2lbM 1alA 1daA 5aqI 2lbA 1alA 2qlG 1aqA 2lbA 2laC 2qlA 2bdJ 15eA 2inA 2idG " +
  "396A 3clA 3alF 1baA 2ddA 2atD 15eA 54rH 2idA 395A 6l5G 2qkA 3baA 4mqD 2arA 29nI " +
  "14nA 2ibA 5ibG 1l5A 1mkA 5dlF lmA 2anA 29fD 14nA 34mH 3aaA 3l5A 3d9G 1ddA lmA " +
  "4jeE 29eA 69dI 34lA 3aaA 6qaH 2qlA 1baA 5arF itA 29dA 69bD 2klA 5klI 1maA 2qlA " +
  "2llG 16qA 2irA 2inE 19bA 59aJ 3klA 1laA 5daH 2llA 15mA 55eF 2inA 196A 796E 3clA " +
  "2qlI 1baA 2bdA 2atG 15dA 2idA 6idF 395A 6l5J 2qkA 2raA 4mqH 2arA 14rA 54nF 2ibA " +
  "5ibL 1l5A 1mkA 5dkH 2lmA 2anA 29fG 14nA 1ibA 3aaE 3l5A 3b5J 1dcA 2lmA 4jdG 29eA " +
  "34mA 6klF 3aaA 3d5A 2qlD 1baA 5arI itA 29dA 69bG 2klA 2qaA 5laF 2mlA 2llK 15qA " +
  "2irA 2inH 19bA 2kjA 3klF 1laA 2mlA 2dlD 15mA 55eH 2ieA 396A 796G 3ajA 1daA 3baE " +
  "2bdA 2atM 15dA 2idA 6ibH 395A 3aiA 6qkG 2qqA 1bdA 2arD 14rA 54nI 2ibA 2l5A 5l5G " +
  "1miA 2mqA 2lmE 29nA 29fJ 14nA 1ibA 3aaH 3l5A 1laA 5bcF 2leA 29eA 69eE 34mA 6klI " +
  "3aaA 3d5A 2qlG 1baA 2jdA 2itF 19dA 59bJ 2klA 2qaA 5laH 2mlA 1aqA 55qF 2irA 19bA " +
  "597E 1kjA 3ijI 1laA 2mlA 2dlG 15mA 2inA 2ieF 38mA 796J 3aiA 3daA 3baH 1bdA 15eA " +
  "54tF 2hdA 38lA 6p5D 3aiA 6qiI 2qqA 2laA 6laH 2mlA 1aqA 5alD 2laA 5daL 2ldA 1alA " +
  "5alI 1daA 2ldA 2lbF 1alA 2qlN 1aqA 2lbA 2laJ 2qlA 1aqA 5amG 2laA 2qlA 2llD 1amA " +
  "5alM 1laA 2llA 2ldI 1alA 1laA 5baE 2ldA 2laN 3alA 1baA 5aqK 2laA 3alA 2mlG 1aqA " +
  "2laA 6laD 2mlA 2llM 1alA 2laA 5daJ 2llA 1alA 5alF 1daA 5baN 2lbA 1alA 2qlK 1baA " +
  "2lbA 2laH 2qlA 1baA 5amD 2laA 5laL 2mlA 1amA 5alI 1laA 2mlA 2ldF 1alA 1laA 5daC " +
  "2ldA 2laK 3alA 1daA 5aqG 2laA 3alA 2mlD 1aqA 5alM 2laA 2mlA 2llI 1alA 2laA 5daE " +
  "2llA 1alA 5alC 1daA 5baL 2lbA 1alA 2qlH 1baA 2lbA 2laD 2qlA 2mlM 1amA 2laA 5laJ " +
  "2mlA 1amA 5alF 1laA 5daN 2ldA 1alA 3alK 1daA 2ldA 2laH 3alA 1daA 5aqE 2laA 6laM " +
  "2qlA 1aqA 5alI 2laA 2qlA 2llF 1alA 2laA 5laC 2llA 2lbK 1alA 1laA 5baG 2lbA 1alA " +
  "3alE 1baA 5amM 2laA 3alA 2mlJ 1amA 2laA 6laF 2mlA 1amA 5alC 1laA 5daL 2ldA 1alA " +
  "3alH 1daA 2ldA 2laD 3alA 2qlM 1aqA 2laA 6laJ 2qlA 1aqA 5alF 2laA 5laN 2llA 1alA " +
  "5alK 1laA 2llA 2lbH 1alA 1laA 5baE 2lbA 2laM 3alA 1baA 5amI 2laA 3alA 2mlF 1amA " +
  "2laA 6laC 2mlA 2ldK 1alA 2laA 5daH 2ldA 1alA 5alE 1daA 5aqN 2lbA 1alA 2qlJ 1aqA " +
  "2lbA 2laF 2qlA 1aqA 5amC 2laA 5laL 2llA 1amA 5alH 1laA 2llA 2ldD 1alA 3alM 1baA " +
  "2ldA 2laJ 3alA 1baA 5amG 2laA 3alA 2mlC 1amA 5alK 2laA 2mlA 2ldH 1alA 2laA 5daE " +
  "2ldA 2lbM 1alA 1daA 5aqI 2lbA 1alA 2qlG 1aqA 2lbA 2laD 2qlA 2llL 1amA 2laA 5laH " +
  "2llA 1amA 5alE 1laA 5baN 2ldA 1alA 3alJ 1baA 2ldA 2laF 3alA 1baA 5aqC 2laA 6laL " +
  "2mlA 1aqA 5alI 2laA 2mlA 2llE 1alA 5alM 1daA 2llA 2lbJ 1alA 1daA 5baG 2lbA 1alA " +
  "2qlC 1baA 5amK 2laA 2qlA 2mlI 1amA 2laA 5laF 2llA 2ldN 1alA 1laA 5baJ 2ldA 1alA " +
  "3alG " +
  "");
var DANGI_FIRST = 1600;
var DANGI_START = [1600, 2, 14];
var DANGI_DATA = (
  "2llA 1alA 5alC 1laA 5baL 2lbA 1alA 3alI 1baA 2lbA 2laE 3alA 2mlM 1amA 2laA 6laJ " +
  "2mlA 1amA 5alG 2laA 2mlA 2ldC 1alA 5alK 1daA 2ldA 2lbH 1alA 1daA 5aqE 2lbA 2laN " +
  "2qlA 1aqA 5amJ 2laA 2qlA 2llF 1amA 2laA 5laC 2llA 2ldL 1alA 1laA 5baH 2ldA 1alA " +
  "3alE 1baA 5aqN 2laA 3alA 2mlK 1amA 2laA 6laG 2mlA 1amA 5alC 2laA 5daL 2ldA 1alA " +
  "5alI 1daA 2ldA 2lbE 1alA 2qlM 1aqA 2lbA 2laJ 2qlA 1aqA 5amG 2laA 2qlA 2llD 1amA " +
  "5alL 1laA 2llA 2ldH 1alA 1laA 5baE 2ldA 2laN 3alA 1baA 5aqJ 2laA 3alA 2mlF 1aqA " +
  "2laA 6laD 2mlA 2llM 1alA 2laA 5daI 2llA 1alA 5alE 1daA 5baN 2lbA 1alA 2qlK 1baA " +
  "2lbA 2laG 2qlA 1baA 5amC 2laA 5laL 2mlA 1amA 5alI 1laA 2llA 2ldF 1alA 3alN 1baA " +
  "2ldA 2laJ 3alA 1baA 5aqG 2laA 3alA 2mlD 1aqA 5alL 2laA 2mlA 2llH 1alA 2laA 5daE " +
  "2llA 1alA 5alC 1daA 5baK 2lbA 1alA 2qlG 1baA 2lbA 2laD 2qlA 2mlM 1amA 2laA 5laI " +
  "2mlA 1amA 5alE 1laA 5daN 2ldA 1alA 3alK 1daA 2ldA 2laH 3alA 1daA 5aqD 2laA 6laL " +
  "2qlA 1aqA 5alI 2laA 2qlA 2llF 1alA 5alN 1laA 2llA 2lbJ 1alA 1laA 5baG 2lbA 1alA " +
  "3alE 1baA 5amM 2laA 2qlA 2mlI 1amA 2laA 5laF 2mlA 1amA 5alC 1laA 5daK 2ldA 1alA " +
  "3alG 1daA 2ldA 2laD 3alA 2qlM 1aqA 2laA 6laJ 2qlA 1aqA 5alF 2laA 5laN 2llA 1alA " +
  "5alK 1laA 2llA 2lbH 1alA 1laA 5baD 2lbA 2laL 3alA 1baA 5amI 2laA 3alA 2mlF 1amA " +
  "2laA 6laC 2mlA 2ldK 1alA 2laA 5daH 2ldA 1alA 5alE 1daA 5aqM 2lbA 1alA 2qlI 1aqA " +
  "2lbA 2laF 2qlA 1aqA 5amC 2laA 5laL 2llA 1alA 5alH 1laA 2llA 2lbD 1alA 3alM 1baA " +
  "2lbA 2laJ 3alA 1baA 5amF 2laA 6laN 2mlA 1amA 5alK 2laA 2mlA 2ldH 1alA 2laA 5daE " +
  "2ldA 2lbM 1alA 1daA 5aqI 2lbA 1alA 2qlG 1aqA 2lbA 2laC 2qlA 2bdJ 15eA 2inA 2idG " +
  "396A 3clA 3alF 1baA 2ddA 2atD 15eA 54rH 2idA 395A 6p9G 2qlA 1baA 4mqD 2atA 2arI " +
  "14rA 2ibA 5ibG 1l9A 2mkA 5llF lmA 2arA 29nD 14nA 34mH 3iaA 3l5A 3d9G 1dlA lmA " +
  "4leE 29eA 69dI 34lA 3aaA 6qaH 2r9A 1bdA 1arF itA 29dA 69bD 2klA 6klI 2qaA 2qlA " +
  "2mlG 16rA irA 4inE 19bA 59bJ 1klA 1laA 5daH 2llA 15mA 55eF 2inA 197A 396E 3clA " +
  "3alI 1baA 2ddA 2atG 15eA 2ieA 6idF 395A 6l9J 2qkA 3baA 4mqH 2arA 14rA 54rF 2ibA " +
  "5ibL 1l5A 1mkA 5llH lmA 2arA 29nG 14nA 1ibA 3aaE 3l5A 3d9J 1ddA lmA 4jeG 29eA " +
  "34mA 74lF 3aaA 3d5A 2qlD 1bcA 5arI itA 29dA 69bG 2klA 2qaA 5qaE 2qlA 2llK 15qA " +
  "2irA 2inG 19bA 2klA 5klF 1laA 2mlA 2llD 15mA 55eH 2inA 197A 396G 3cjA 1daA 5baE " +
  "2bdA 2atM 15eA 2idA 6idH 395A 3aiA 6qkG 2raA 2bdA 2arD 14rA 54nI 2ibA 2p5A 5l5G " +
  "1mkA 2mqA 4lmE 2anA 29nJ 14nA 1ibA 3aaH 3l5A 1liA 5dcF 2lmA 29nA 29eE 34mA 6klI " +
  "3aaA 3d5A 2qlG 1baA 2ldA 4itF 29dA 69bJ 2klA 2qaA 5laH 2mlA 1aqA 55qF 2irA 19bA " +
  "59bE 2kjA 3klI 1laA 2mlA 2dlG 15mA 2inA 2ifF 196A 796J 3ajA 1daA 5baH 2bdA 15eA " +
  "55dF 2idA 396A 795E 3aiA 6qkI 2qqA 2lbA 2laH 2qlA 1aqA 5amD 2laA 5laL 2llA 1amA " +
  "5alI 1laA 2llA 2lbF 1alA 3alN 1baA 2lbA 2laJ 3alA 1baA 5amG 2laA 3alA 2mlD 1amA " +
  "5alM 2laA 2mlA 2ldI 1alA 2laA 5daE 2ldA 1alA 5alC 1daA 5aqK 2lbA 1alA 2qlG 1aqA " +
  "2lbA 2laD 2qlA 2llM 1amA 2laA 5laI 2llA 1amA 5alF 1laA 5baN 2ldA 1alA 3alK 1baA " +
  "2ldA 2laH 3alA 1baA 5aqD 2laA 6laL 2mlA 1aqA 5alI 2laA 2mlA 2llF 1alA 5alN 1daA " +
  "2llA 2lbK 1alA 1daA 5baG 2lbA 1alA 2qlD 1aqA 5amM 2laA 2qlA 2llI 1amA 2laA 5laF " +
  "2llA 1amA 5alC 1laA 5baK 2ldA 1alA 3alG 1baA 2ldA 2laD 3alA 2mlM 1aqA 2laA 6laJ " +
  "2mlA 1aqA 5alF 2laA 5daN 2llA 1alA 5alK 1daA 2llA 2lbH 1alA 1daA 5baD 2lbA 2laL " +
  "2qlA 1baA 5amI 2laA 2qlA 2mlF 1amA 2laA 5laC 2mlA 2ldK 1alA 1laA 5daH 2ldA 1alA " +
  "3alE 1daA 5aqM 2laA 3alA 2qlI 1aqA 2laA 6laF 2qlA 1aqA 5alC 2laA 5laL 2llA 1alA " +
  "5alH 1daA 2llA 2lbD 1alA 2qlM 1baA 2lbA 2laJ 2qlA 1baA 5amF 2laA 5laN 2mlA 1amA " +
  "5alK 1laA 2mlA 2ldH 1alA 1laA 5daE 2ldA 2laM 3alA 1daA 5aqI 2laA 3alA 2qlG 1aqA " +
  "2laA 6laC 2qlA 2llK 1alA 2laA 5laH 2llA 1alA 5alE 1laA 5baN 2lbA 1alA 3alJ 1baA " +
  "2lbA 2laF 3alA 1baA 5amC 2laA 6laL 2mlA 1amA 5alH 2laA 2mlA 2ldD 1alA 5alM 1daA " +
  "2ldA 2lbJ 1alA 1daA 5aqG 2laA 3alA 2qlC 1aqA 5alK 2laA 2qlA 2llH 1alA 2laA 5laE " +
  "2llA 2lbM 1alA 1laA 5baJ 2lbA 1alA 3alG 1baA 2lbA 2laD 3alA 2mlL 1amA 2laA 6laH " +
  "2mlA 1amA 5alE 2laA 5daN 2ldA 1alA 5alJ 1daA 2ldA 2lbF 1alA 1daA 5aqC 2lbA 2laL " +
  "2qlA 1aqA 5amI 2laA 2qlA 2llE 1amA 5alM 1laA 2llA 2ldJ 1alA 1laA 5baG 2ldA 1alA " +
  "3alC 1baA 5aqL 2laA 3alA 2mlI 1aqA 2laA 6laF 2mlA 2llN 1alA 2laA 5daJ 2ldA 1alA " +
  "5alG " +
  "");
var UMALQURA_FIRST = 1300;
var UMALQURA_START = [1882, 11, 12];
var UMALQURA_DATA = (
  "2laA 3akA 3m9A 1mkA 1naA rcA 2ldA 1alA 1l9A 1siA 2t9A 1ekA 2mqA 1asA 39dA 1klA " +
  "1qaA 2qkA 2raA 1ddA 15eA 2ifA 18nA 1kbA 1l5A 2mlA mmA 2arA 14tA 2idA 396A 3clA " +
  "1dcA 2dmA lqA 2irA 19bA 2klA 1maA 2n9A nkA 2bmA lmA 2amA 2maA 2t4A 2uiA 1epA " +
  "msA 2bdA 1adA 2l5A 2qiA 2t5A 1dkA 2dmA 1anA knA 1abA 1l3A 1qiA 2r5A 1baA 2lbA " +
  "19bA 34lA 3aaA 3d5A 1eaA 2mmA 2anA 15bA 2abA 2l5A 2qiA 2raA 1blA jmA 25nA 12rA " +
  "1alA 1d9A 1dkA 2eqA 16tA jeA 29mA 2laA 3akA 3diA 1elA mqA 2arA 15bA 2ilA 2q9A " +
  "2r4A 2rhA 1dkA 2llA 2ilA 395A 3kiA 3m9A 1mkA 2n9A 2bbA 15bA 2kjA 3a9A 3d4A 3diA " +
  "2lpA 15qA 2irA 19bA 2klA 2paA 2qlA 1asA 15tA htA 28tA 2klA 2qaA 2qqA 1bdA lmA " +
  "29rA 14rA 1ilA 1l9A 1qkA 2raA 1bcA 2ldA 1alA 2p9A 2siA 2t9A 1ekA 2mqA 1aqA 2lbA " +
  "1clA 1q9A 1r4A 2taA 1dlA lmA 2imA 3idA 2p5A 2qiA 2raA 1ddA leA 29fA 14nA 1ibA " +
  "1l5A 1lcA 2mmA 1atA 14tA 2idA 38mA 3clA 1daA 1dlA mqA 2arA 15dA 1clA 1maA 1n4A " +
  "2naA 17lA lmA 2amA 2laA 2qkA 2uiA 1epA naA 2bdA 15dA 2klA 2qaA 2t5A 1diA 2dlA " +
  "16mA 2knA 1a7A 1kjA 1q9A 2qlA 1baA 2jbA 19bA 2kbA 3a6A 3d3A 1eaA 2mmA 16rA jbA " +
  "2abA 2l5A 2qiA 2r9A 1blA bmA 25nA irA 19bA 1b5A 1dkA 2eqA 17dA bdA 25mA 2l6A " +
  "3aiA 3d9A 1ekA 2mqA 2arA 15bA 1ijA 1p9A 1r2A 2t9A 1diA 2llA 1alA 2p5A 3ciA 3m9A " +
  "1miA 2n9A 1bbA 15bA 2ilA 399A 3akA 3daA 2dlA 15qA 2hrA 14rA 2idA 2laA 2mlA mqA " +
  "2atA 12uA 2heA 34qA 3alA 1liA 1lpA 15qA 2itA 19dA 2klA 2qiA 2t8A 2tkA 1dpA mqA " +
  "2aqA 2qaA 3d4A 3mhA 1n8A 2raA 1bdA 19lA 1klA 3aaA 3d8A 3ekA 1mqA 1arA ktA 1hbA " +
  "2olA 2qaA 2slA 1daA 2leA 29eA 34fA 197A 1klA 1laA 2mmA 1atA ktA " +
  "");
// the Persian years the 33-year rule makes leap years and ICU doesn't (the next year is one instead)
var PERSIAN_NOT_LEAP = [
  1502, 1601, 1634, 1667, 1700, 1733, 1766, 1799, 1832, 1865, 1898, 1931, 1964, 1997, 2030, 2059,
  2063, 2096, 2129, 2158, 2162, 2191, 2195, 2224, 2228, 2257, 2261, 2290, 2294, 2323, 2327, 2356,
  2360, 2389, 2393, 2422, 2426, 2455, 2459, 2488, 2492, 2521, 2525, 2554, 2558, 2587, 2591, 2620,
  2624, 2653, 2657, 2686, 2690, 2719, 2723, 2748, 2752, 2756, 2781, 2785, 2789, 2818, 2822, 2847,
  2851, 2855, 2880, 2884, 2888, 2913, 2917, 2921, 2946, 2950, 2954, 2979, 2983, 2987,
];
