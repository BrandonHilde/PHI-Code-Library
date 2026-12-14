#!/usr/bin/env python3
"""Make libs/media/medialib/opussilktables.phi: the tables Opus's SILK decoder reads (RFC 6716's,
section 4.2), from libopus's source (BSD 3-clause, github.com/xiph/opus).

    python3 -I tools/media/opus_silk_tables.py PATH/TO/opus

It reads each table's initializer from the C files under opus/silk (numbers, and the few written as
sums such as `39083 - 65536`), checks its size against what the decoder expects, and writes the PHI
class MdOpusSilkTables. Tables of more than one dimension are written flat, row after row.
"""
import os, re, sys

if len(sys.argv) != 2:
    sys.exit(__doc__)
silk = os.path.join(sys.argv[1], 'silk')
here = os.path.dirname(os.path.abspath(__file__))
out_path = os.path.join(here, '..', '..', 'libs', 'media', 'medialib', 'opussilktables.phi')

def strip_comments(text):
    text = re.sub(r'/\*.*?\*/', ' ', text, flags=re.S)
    return re.sub(r'//[^\n]*', ' ', text)

# whole-number #defines (define.h's OFFSET_VL_Q10 and the like), for initializers that name them
DEFINES = {}
for m in re.finditer(r'^#define\s+(\w+)\s+(-?\d+)\s*$', strip_comments(open(os.path.join(silk, 'define.h')).read()), re.M):
    DEFINES[m.group(1)] = int(m.group(2))

def table(file, name):
    text = strip_comments(open(os.path.join(silk, file)).read())
    m = re.search(r'\b' + re.escape(name) + r'\s*(\[[^=]*\])?\s*=\s*\{', text)
    if not m:
        sys.exit('no %s in %s' % (name, file))
    i = m.end()
    depth = 1
    j = i
    while depth > 0:
        if text[j] == '{':
            depth += 1
        elif text[j] == '}':
            depth -= 1
        j += 1
    body = text[i:j - 1].replace('{', ' ').replace('}', ' ')
    values = []
    for item in body.split(','):
        item = item.strip()
        if not item:
            continue
        item = re.sub(r'[A-Za-z_]\w*', lambda d: str(DEFINES[d.group(0)]) if d.group(0) in DEFINES else d.group(0), item)
        if not re.fullmatch(r'[-+0-9 x]+', item):
            sys.exit('%s: an element I can\'t read: %r' % (name, item))
        values.append(eval(item, {'__builtins__': {}}))   # (digits, + and - only)
    return values

# (PHI name, PHI type, file, C name, count)
TABLES = [
    ('stereo_pred_quant_Q13', 'i16', 'tables_other.c', 'silk_stereo_pred_quant_Q13', 16),
    ('stereo_pred_joint_iCDF', 'u8', 'tables_other.c', 'silk_stereo_pred_joint_iCDF', 25),
    ('stereo_only_code_mid_iCDF', 'u8', 'tables_other.c', 'silk_stereo_only_code_mid_iCDF', 2),
    ('LBRR_flags_2_iCDF', 'u8', 'tables_other.c', 'silk_LBRR_flags_2_iCDF', 3),
    ('LBRR_flags_3_iCDF', 'u8', 'tables_other.c', 'silk_LBRR_flags_3_iCDF', 7),
    ('lsb_iCDF', 'u8', 'tables_other.c', 'silk_lsb_iCDF', 2),
    ('LTPscale_iCDF', 'u8', 'tables_other.c', 'silk_LTPscale_iCDF', 3),
    ('type_offset_VAD_iCDF', 'u8', 'tables_other.c', 'silk_type_offset_VAD_iCDF', 4),
    ('type_offset_no_VAD_iCDF', 'u8', 'tables_other.c', 'silk_type_offset_no_VAD_iCDF', 2),
    ('NLSF_interpolation_factor_iCDF', 'u8', 'tables_other.c', 'silk_NLSF_interpolation_factor_iCDF', 5),
    ('Quantization_Offsets_Q10', 'i16', 'tables_other.c', 'silk_Quantization_Offsets_Q10', 4),
    ('LTPScales_table_Q14', 'i16', 'tables_other.c', 'silk_LTPScales_table_Q14', 3),
    ('uniform3_iCDF', 'u8', 'tables_other.c', 'silk_uniform3_iCDF', 3),
    ('uniform4_iCDF', 'u8', 'tables_other.c', 'silk_uniform4_iCDF', 4),
    ('uniform5_iCDF', 'u8', 'tables_other.c', 'silk_uniform5_iCDF', 5),
    ('uniform6_iCDF', 'u8', 'tables_other.c', 'silk_uniform6_iCDF', 6),
    ('uniform8_iCDF', 'u8', 'tables_other.c', 'silk_uniform8_iCDF', 8),
    ('NLSF_EXT_iCDF', 'u8', 'tables_other.c', 'silk_NLSF_EXT_iCDF', 7),
    ('gain_iCDF', 'u8', 'tables_gain.c', 'silk_gain_iCDF', 24),
    ('delta_gain_iCDF', 'u8', 'tables_gain.c', 'silk_delta_gain_iCDF', 41),
    ('pitch_lag_iCDF', 'u8', 'tables_pitch_lag.c', 'silk_pitch_lag_iCDF', 32),
    ('pitch_delta_iCDF', 'u8', 'tables_pitch_lag.c', 'silk_pitch_delta_iCDF', 21),
    ('pitch_contour_iCDF', 'u8', 'tables_pitch_lag.c', 'silk_pitch_contour_iCDF', 34),
    ('pitch_contour_NB_iCDF', 'u8', 'tables_pitch_lag.c', 'silk_pitch_contour_NB_iCDF', 11),
    ('pitch_contour_10_ms_iCDF', 'u8', 'tables_pitch_lag.c', 'silk_pitch_contour_10_ms_iCDF', 12),
    ('pitch_contour_10_ms_NB_iCDF', 'u8', 'tables_pitch_lag.c', 'silk_pitch_contour_10_ms_NB_iCDF', 3),
    ('LTP_per_index_iCDF', 'u8', 'tables_LTP.c', 'silk_LTP_per_index_iCDF', 3),
    ('LTP_gain_iCDF_0', 'u8', 'tables_LTP.c', 'silk_LTP_gain_iCDF_0', 8),
    ('LTP_gain_iCDF_1', 'u8', 'tables_LTP.c', 'silk_LTP_gain_iCDF_1', 16),
    ('LTP_gain_iCDF_2', 'u8', 'tables_LTP.c', 'silk_LTP_gain_iCDF_2', 32),
    ('LTP_gain_vq_0', 'i8', 'tables_LTP.c', 'silk_LTP_gain_vq_0', 40),
    ('LTP_gain_vq_1', 'i8', 'tables_LTP.c', 'silk_LTP_gain_vq_1', 80),
    ('LTP_gain_vq_2', 'i8', 'tables_LTP.c', 'silk_LTP_gain_vq_2', 160),
    ('pulses_per_block_iCDF', 'u8', 'tables_pulses_per_block.c', 'silk_pulses_per_block_iCDF', 180),
    ('rate_levels_iCDF', 'u8', 'tables_pulses_per_block.c', 'silk_rate_levels_iCDF', 18),
    ('shell_code_table0', 'u8', 'tables_pulses_per_block.c', 'silk_shell_code_table0', 152),
    ('shell_code_table1', 'u8', 'tables_pulses_per_block.c', 'silk_shell_code_table1', 152),
    ('shell_code_table2', 'u8', 'tables_pulses_per_block.c', 'silk_shell_code_table2', 152),
    ('shell_code_table3', 'u8', 'tables_pulses_per_block.c', 'silk_shell_code_table3', 152),
    ('shell_code_table_offsets', 'u8', 'tables_pulses_per_block.c', 'silk_shell_code_table_offsets', 17),
    ('sign_iCDF', 'u8', 'tables_pulses_per_block.c', 'silk_sign_iCDF', 42),
    ('NLSF_CB1_NB_MB_Q8', 'u8', 'tables_NLSF_CB_NB_MB.c', 'silk_NLSF_CB1_NB_MB_Q8', 320),
    ('NLSF_CB1_Wght_NB_MB_Q9', 'i16', 'tables_NLSF_CB_NB_MB.c', 'silk_NLSF_CB1_Wght_Q9', 320),
    ('NLSF_CB1_iCDF_NB_MB', 'u8', 'tables_NLSF_CB_NB_MB.c', 'silk_NLSF_CB1_iCDF_NB_MB', 64),
    ('NLSF_CB2_SELECT_NB_MB', 'u8', 'tables_NLSF_CB_NB_MB.c', 'silk_NLSF_CB2_SELECT_NB_MB', 160),
    ('NLSF_CB2_iCDF_NB_MB', 'u8', 'tables_NLSF_CB_NB_MB.c', 'silk_NLSF_CB2_iCDF_NB_MB', 72),
    ('NLSF_PRED_NB_MB_Q8', 'u8', 'tables_NLSF_CB_NB_MB.c', 'silk_NLSF_PRED_NB_MB_Q8', 18),
    ('NLSF_DELTA_MIN_NB_MB_Q15', 'i16', 'tables_NLSF_CB_NB_MB.c', 'silk_NLSF_DELTA_MIN_NB_MB_Q15', 11),
    ('NLSF_CB1_WB_Q8', 'u8', 'tables_NLSF_CB_WB.c', 'silk_NLSF_CB1_WB_Q8', 512),
    ('NLSF_CB1_Wght_WB_Q9', 'i16', 'tables_NLSF_CB_WB.c', 'silk_NLSF_CB1_WB_Wght_Q9', 512),
    ('NLSF_CB1_iCDF_WB', 'u8', 'tables_NLSF_CB_WB.c', 'silk_NLSF_CB1_iCDF_WB', 64),
    ('NLSF_CB2_SELECT_WB', 'u8', 'tables_NLSF_CB_WB.c', 'silk_NLSF_CB2_SELECT_WB', 256),
    ('NLSF_CB2_iCDF_WB', 'u8', 'tables_NLSF_CB_WB.c', 'silk_NLSF_CB2_iCDF_WB', 72),
    ('NLSF_PRED_WB_Q8', 'u8', 'tables_NLSF_CB_WB.c', 'silk_NLSF_PRED_WB_Q8', 30),
    ('NLSF_DELTA_MIN_WB_Q15', 'i16', 'tables_NLSF_CB_WB.c', 'silk_NLSF_DELTA_MIN_WB_Q15', 17),
    ('LSFCosTab_FIX_Q12', 'i16', 'table_LSF_cos.c', 'silk_LSFCosTab_FIX_Q12', 129),
    ('CB_lags_stage2', 'i8', 'pitch_est_tables.c', 'silk_CB_lags_stage2', 44),
    ('CB_lags_stage3', 'i8', 'pitch_est_tables.c', 'silk_CB_lags_stage3', 136),
    ('CB_lags_stage2_10_ms', 'i8', 'pitch_est_tables.c', 'silk_CB_lags_stage2_10_ms', 6),
    ('CB_lags_stage3_10_ms', 'i8', 'pitch_est_tables.c', 'silk_CB_lags_stage3_10_ms', 24),
    ('resampler_up2_hq_0', 'i16', 'resampler_rom.h', 'silk_resampler_up2_hq_0', 3),
    ('resampler_up2_hq_1', 'i16', 'resampler_rom.h', 'silk_resampler_up2_hq_1', 3),
    ('resampler_frac_FIR_12', 'i16', 'resampler_rom.c', 'silk_resampler_frac_FIR_12', 48),
]

RANGES = {'u8': (0, 255), 'i8': (-128, 127), 'i16': (-32768, 32767)}

lines = [
    '# The tables of Opus\'s SILK decoder (RFC 6716, 4.2), made by tools/media/opus_silk_tables.py from',
    '# libopus\'s source (silk/tables_*.c, table_LSF_cos.c, pitch_est_tables.c, resampler_rom.*; BSD 3-clause,',
    '# github.com/xiph/opus). Don\'t change them by hand. Tables of more than one dimension are flat, row',
    '# after row.',
    '',
    'phi.MdOpusSilkTables:Library',
    '{',
]
for name, typ, file, cname, count in TABLES:
    v = table(file, cname)
    if len(v) != count:
        sys.exit('%s: %d values, not %d' % (cname, len(v), count))
    lo, hi = RANGES[typ]
    if min(v) < lo or max(v) > hi:
        sys.exit('%s: a value outside %s' % (cname, typ))
    if cname.endswith('iCDF') and v[-1] != 0 and name not in ('gain_iCDF', 'pulses_per_block_iCDF', 'rate_levels_iCDF', 'pitch_lag_iCDF', 'sign_iCDF'):
        sys.exit('%s: an inverse CDF that doesn\'t end in 0' % cname)
    lines.append('\t' + typ + ' ' + name + ':')
    for k in range(0, len(v), 24):
        lines.append('\t\t' + ' '.join(str(x) for x in v[k:k + 24]) + ('' if k + 24 < len(v) else ';'))
lines.append('}')
open(out_path, 'w', newline='\n').write('\n'.join(lines) + '\n')
print('wrote', os.path.normpath(out_path))
