"""Build the small interface subset from the OFL Noto Sans SC variable TTF."""

from argparse import ArgumentParser
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[1]
SOURCES = [
    'features/volunteer-monitor/index.html', 'features/volunteer-monitor/panel.html',
    'features/volunteer-monitor/app.mjs', 'features/volunteer-monitor/publish.html',
    'features/students/index.html', 'features/students/app.mjs',
    'features/students/directory-model.mjs', 'features/students/private-directory.mjs',
    'features/workspace/navigation.mjs', 'features/workspace/home.html',
    'features/workspace/workspace.html', 'features/workspace/dialogs.html',
    'features/workspace/query-tools.html',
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

def build(input_font):
    characters = set(COMMON_SURNAMES + '·×←→↗−—–…％℃ⅠⅡⅢ')
    for name in SOURCES:
        characters.update(c for c in (ROOT / name).read_text(encoding='utf-8') if is_interface_character(c))
    characters.update(chr(i) for i in range(32,127))
    characters.update(chr(i) for i in range(160,256))
    font = TTFont(input_font)
    options = subset.Options()
    options.hinting = False
    options.layout_features = ['ccmp','locl','kern']
    options.name_IDs = [0,1,2,3,4,5,6,11,13,14,16,17]
    cut = subset.Subsetter(options=options)
    cut.populate(text=''.join(sorted(characters)))
    cut.subset(font)
    font = instantiateVariableFont(font, {'wght':(400,800)}, inplace=True)
    font.flavor = 'woff2'
    output = ROOT / 'public/theme/fonts/noto-sans-sc-ui.woff2'
    output.parent.mkdir(parents=True, exist_ok=True)
    font.save(output)
    print(f'{len(font.getBestCmap())} supported characters, {output.stat().st_size} bytes')

if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('input_font',type=Path)
    build(parser.parse_args().input_font)
