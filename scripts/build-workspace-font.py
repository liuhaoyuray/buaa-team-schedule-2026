"""Build Unicode-ranged WOFF2 files from the OFL Noto Sans SC and Inter variable fonts."""

from argparse import ArgumentParser
from concurrent.futures import ProcessPoolExecutor
from itertools import groupby, product
import json
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[1]
FONT_DIR = ROOT / 'public/theme/fonts'
SOURCES = [
    'features/volunteer-monitor/index.html', 'features/volunteer-monitor/panel.html',
    'features/volunteer-monitor/app.mjs', 'features/volunteer-monitor/publish.html',
    'features/students/index.html', 'features/students/app.mjs',
    'features/students/directory-model.mjs', 'features/students/private-directory.mjs',
    'features/workspace/navigation.mjs', 'features/workspace/home.html',
    'features/workspace/workspace.html', 'features/workspace/dialogs.html',
    'features/workspace/query-tools.html',
    'features/awards/index.html', 'features/bv2008-members/guide.html',
    'features/hours/index.html', 'features/league/index.html', 'features/lottery/lottery.html',
    'features/office/signature.html', 'features/reimbursement/index.html',
    'features/teaching-roster/index.html',
]
COMMON_SURNAMES = (
    '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜谢邹喻柏'
    '水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳鲍史唐费廉岑薛雷贺倪汤滕殷'
    '罗毕郝邬安常乐于时傅皮卞齐康伍余元顾孟平黄和穆萧尹姚邵汪毛童郭梅林钟徐邱'
    '高夏蔡田胡杜丁叶程曾卢陆梁邓赖万董龚崔廖贾莫侯郑刘欧熊谭任孔肖宋戴闵向龙'
    '向江傅柯甘沈聂岳单成代颜牛龙白石邢殷洪左包尉冉蒲钟翟吉'
)

def is_interface_character(character):
    value = ord(character)
    return (
        0x3400 <= value <= 0x9FFF
        or 0x2000 <= value <= 0x206F
        or 0x3000 <= value <= 0x303F
        or 0xFF00 <= value <= 0xFFEF
    )

def save_subset(input_font, codepoints, filename, layout_features, rename_inter=False):
    font = TTFont(input_font)
    options = subset.Options()
    options.hinting = False
    options.layout_features = layout_features
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 16, 17, 25]
    cut = subset.Subsetter(options=options)
    cut.populate(unicodes=codepoints)
    cut.subset(font)
    font = instantiateVariableFont(font, {'wght': (400, 800)}, inplace=True)
    if rename_inter:
        # The OFL reserves Inter for the original font. Keep the licensing records.
        for record in font['name'].names:
            if record.nameID in (1, 2, 3, 4, 6, 16, 17, 25):
                alias = 'CampusText' if record.nameID in (6, 25) else 'Campus Text'
                record.string = record.toUnicode().replace('InterVariable', alias).replace('Inter', alias)
    font.flavor = 'woff2'
    output = FONT_DIR / filename
    font.save(output)
    print(f'{filename}: {len(font.getBestCmap())} supported characters, {output.stat().st_size} bytes')
    return set(font.getBestCmap())


def unicode_ranges(codepoints):
    for _, contiguous in groupby(enumerate(sorted(codepoints)), key=lambda pair: pair[1] - pair[0]):
        values = [value for _, value in contiguous]
        start, end = values[0], values[-1]
        yield f'U+{start:04X}' if start == end else f'U+{start:04X}-{end:04X}'


def css_face(family, filename, codepoints):
    ranges = ', '.join(unicode_ranges(codepoints))
    return f'''@font-face {{
  font-family: "{family}";
  src: url("./{filename}") format("woff2");
  font-weight: 400 800;
  font-style: normal;
  font-display: swap;
  unicode-range: {ranges};
}}'''


def common_hanzi():
    # GB 2312 level 1 covers 3,755 frequently used simplified Chinese characters.
    for lead, trail in product(range(0xB0, 0xD8), range(0xA1, 0xFF)):
        character = bytes((lead, trail)).decode('gb2312', errors='ignore')
        if character:
            yield ord(character)


def batches(codepoints, size):
    values = sorted(codepoints)
    for start in range(0, len(values), size):
        yield values[start:start + size]


def chinese_part(task):
    source, label, codepoints = task
    filename = f'noto-sans-sc-v2-{label}.woff2'
    coverage = save_subset(source, codepoints, filename, ['ccmp', 'locl', 'kern'])
    if coverage != set(codepoints):
        raise ValueError(f'Incomplete glyph coverage in {filename}')
    return css_face('Campus Sans SC', filename, coverage)


def build_directory_fonts(chinese, latin, supplement):
    # Cover the initial table and its filter menus. Only individual glyphs are
    # packed. The existing workspace ranges cover subsequent pages and queries.
    snapshot = json.loads((ROOT / 'public/students/directory-start.json').read_text(encoding='utf-8'))
    strings = [text for row in snapshot['rows'] for text in row if isinstance(text, str)]
    strings.extend(label for options in snapshot['filters'].values() for label, _ in options)
    for source in SOURCES:
        if source.startswith('features/students/'):
            strings.append(''.join(
                character for character in (ROOT / source).read_text(encoding='utf-8')
                if is_interface_character(character)
            ))
    used = set(map(ord, ''.join(strings) + '尚未注册（截至年月日）·—–…×→'))
    latin_options = ['ccmp', 'kern', 'calt', 'mark', 'mkmk', 'tnum', 'lnum']
    latin_first = set(range(0x20, 0x7F)) | set(range(0xA0, 0x100)) | set(map(ord, '–—‘’“”…−'))
    with TTFont(FONT_DIR / 'campus-text-ui-v2.woff2') as font:
        latin_coverage = set(font.getBestCmap())
    faces = ['/* Generated by scripts/build-workspace-font.py --directory-only. */']
    latin_file = 'student-directory-text.woff2'
    coverage = save_subset(latin, (used | latin_first) & latin_coverage, latin_file, latin_options, rename_inter=True)
    faces.append(css_face('Campus Text', latin_file, coverage))
    used -= latin_coverage
    for name, source in [('sc', chinese), ('supplement', supplement)]:
        with TTFont(source) as font:
            target = set(font.getBestCmap()) & used
        if target:
            filename = f'student-directory-{name}.woff2'
            coverage = save_subset(source, target, filename, ['ccmp', 'locl', 'kern'])
            faces.append(css_face('Campus Sans SC', filename, coverage))
            used -= coverage
    (FONT_DIR / 'student-directory-first.css').write_text('\n\n'.join(faces) + '\n', encoding='utf-8')


def build(chinese, latin, supplement):
    FONT_DIR.mkdir(parents=True, exist_ok=True)
    characters = set(COMMON_SURNAMES + '·×←→↗−—–…％℃ⅠⅡⅢ')
    for name in SOURCES:
        characters.update(c for c in (ROOT / name).read_text(encoding='utf-8') if is_interface_character(c))
    western = set(range(0x20, 0x7F)) | set(range(0xA0, 0x250)) | set(range(0x300, 0x370))
    western.update(map(ord, '–—‘’“”…−'))
    faces = ['/* Generated by scripts/build-workspace-font.py. */']
    filename = 'campus-text-ui-v2.woff2'
    latin_coverage = save_subset(
        latin, western, filename, ['ccmp', 'kern', 'calt', 'mark', 'mkmk', 'tnum', 'lnum'],
        rename_inter=True,
    )
    faces.append(css_face('Campus Text', filename, latin_coverage))

    with TTFont(chinese) as source:
        remaining = set(source.getBestCmap()) - latin_coverage
    with TTFont(supplement) as source:
        extra_hanzi = {value for value in source.getBestCmap() if value >= 0x3400} - remaining - latin_coverage
    interface = set(map(ord, characters)) & remaining
    remaining -= interface
    common = set(common_hanzi()) & remaining
    remaining -= common
    # Keep the uncommon Han pages small. A typical table uses only a few glyphs
    # from each range, while an ordinary heading can use the interface file alone.
    text_hanzi = {value for value in remaining if 0x3400 <= value <= 0x9FFF}
    tasks = [(chinese, 'ui', interface)]
    for source, label, codepoints, size in [
        (chinese, 'common', common, 360),
        (chinese, 'han', text_hanzi, 128),
        (chinese, 'extended', remaining - text_hanzi, 512),
        (supplement, 'supplement', extra_hanzi, 320),
    ]:
        tasks.extend((source, f'{label}-{i:02d}', chunk)
                     for i, chunk in enumerate(batches(codepoints, size), 1))
    with ProcessPoolExecutor(max_workers=4) as pool:
        faces.extend(pool.map(chinese_part, tasks))

    (FONT_DIR / 'workspace-fonts-v2.css').write_text('\n\n'.join(faces) + '\n', encoding='utf-8')

if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('noto_sans_sc', type=Path)
    parser.add_argument('inter', type=Path)
    parser.add_argument('noto_sans_cjk_sc', type=Path,
                        help='Full NotoSansCJKsc-VF.ttf to cover characters outside the web font')
    parser.add_argument('--directory-only', action='store_true',
                        help='Rebuild the first-page fonts from the generated student directory')
    args = parser.parse_args()
    if not args.directory_only:
        build(args.noto_sans_sc, args.inter, args.noto_sans_cjk_sc)
    build_directory_fonts(args.noto_sans_sc, args.inter, args.noto_sans_cjk_sc)
