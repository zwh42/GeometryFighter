"""Rebuild the game's CJK face from the unmodified Fusion Pixel distribution.

python3 -B scripts/pixel/font.py /path/to/fusion-pixel-font-12px-monospaced-ttf.woff2-v2026.11.10.zip
"""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZipFile

from fontTools import subset
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
FONTS = ROOT / 'fonts'
SOURCE = 'https://github.com/TakWolf/fusion-pixel-font/releases/tag/2026.11.10'
DIGEST = '48bed8f8b0e8990bc8d3ed124a1987820b6d6c79bacbdb6bfcbbdad549177824'
POPUPS = ROOT / 'assets/scripts/popup-data.ts'
# Only the floating combat captions need vector glyphs. Other labels use the TTF directly.
CAPTIONS = '僚机编队 电弧死光 追踪齐射 集束裂弹 棱镜弹射 超载散射 护盾 击破部件 超新星爆发！ 地雷 奇点 借势破盾 擦弹 淬炼'


def popup_glyphs():
    face = ImageFont.truetype(FONTS / 'NovaPixelSC.ttf', 12)
    lines = [
        '// Generated from Nova Pixel SC by scripts/pixel/font.py. See fonts/OFL-NovaPixelSC.txt.',
        'export const POPUP_GLYPHS = {'
    ]
    with TTFont(FONTS / 'NovaPixelSC.ttf') as font:
        cmap = font.getBestCmap()
    for char in sorted(set(CAPTIONS) - {' '}):
        if ord(char) not in cmap:
            raise ValueError(f'Missing combat glyph {char}')
        card = Image.new('1', (12, 12))
        ImageDraw.Draw(card).text((0, 0), char, font=face, fill=1)
        rows = [''.join('1' if card.getpixel((x, y)) else '0' for x in range(12)) for y in range(12)]
        lines.append(f"  '{char}': '{' '.join(rows)}',")
    return '\n'.join(lines + ['} as const', ''])


def game_characters():
    # Preserve existing support for player names as well as all current UI copy.
    with TTFont(FONTS / 'NotoSansSC-Game-Bold.ttf') as original:
        points = set(original.getBestCmap())
    for script in (ROOT / 'assets/scripts').glob('*.ts'):
        if not script.name.endswith('-data.ts'):
            points.update(ord(c) for c in script.read_text('utf-8') if ord(c) > 127)
    return points | set(range(32, 127))


def subset_face(archive):
    if sha256(archive.read_bytes()).hexdigest() != DIGEST:
        raise ValueError(f'Expected Fusion Pixel 12px Mono WOFF2 from {SOURCE}')
    with ZipFile(archive) as dist:
        face = TTFont(BytesIO(dist.read('fusion-pixel-12px-monospaced-zh_hans.ttf.woff2')), recalcTimestamp=False)
        licenses = [dist.read(path).decode('utf-8').strip() for path in dist.namelist() if path.endswith('.txt')]
    points = game_characters()
    missing = points.difference(face.getBestCmap())
    if missing:
        raise ValueError(f'Uncovered code points: {sorted(missing)}')
    options = subset.Options()
    options.name_IDs = ['*']
    builder = subset.Subsetter(options)
    builder.populate(unicodes=points)
    builder.subset(face)
    family = 'Nova Pixel SC'
    names = {1: family, 2: 'Regular', 3: 'NovaPixelSC-Regular;2026.11.10', 4: family + ' Regular',
             6: 'NovaPixelSC-Regular', 16: family, 17: 'Regular'}
    for rec in face['name'].names:
        if rec.nameID in names:
            rec.string = names[rec.nameID].encode(rec.getEncoding())
    face.flavor = None
    face.save(FONTS / 'NovaPixelSC.ttf')
    (FONTS / 'OFL-NovaPixelSC.txt').write_text(
        f'{family} is a subset of Fusion Pixel 12px Mono zh-Hans.\n{SOURCE}\n\n'
        + '\n\n'.join(licenses) + '\n', encoding='utf-8')
    print(f'{family} · {len(points)} code points')


if __name__ == '__main__':
    if sys.argv[1:] == ['--check-popups']:
        if POPUPS.read_text('utf-8') != popup_glyphs():
            raise SystemExit('Stale floating combat captions. Rebuild with --popups.')
    else:
        if sys.argv[1:] != ['--popups']:
            subset_face(Path(sys.argv[1]))
        POPUPS.write_text(popup_glyphs(), encoding='utf-8')
