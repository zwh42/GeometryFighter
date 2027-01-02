"""Separate indexed skies. The full-size project paintings are read-only underdrawings."""
from io import BytesIO
import math

from PIL import Image, ImageFilter
from wet_pixels import Drawing

# Separate hue ramps preserve local light. Limit warm accents to the skyline
# and landmarks, and keep enough intermediate values to read mist and water.
RAMPS = {
    'carnival': """
    11172c 171f32 1d2a39 213544 294052 334e5a 445a64 546971 667679 80918c a2a599
    372838 493036 604043 775044 885b43 9b734e ce9255 eaa96b f5d792 fff2b2
    782038 a23338 cd5242 ef7354 875b59 b7826c d6a17f e2c4a1 eedbc0
    """,
    'belfry': """
    080d23 0f1531 131b3a 162048 1b2b56 213366 263b77 304989 35579e
    3c63b0 4871be 567ec3 6996d4 84b4e1 9acaf0 bbdffc e1f5ff
    222134 332938 4c3843 6b4b50 93644d af7a59 dca274 ffca7b ffeab7
    34396b 46558f 5268ad 667cc1 8595da 989ae5 baafff
    """,
    'highland': """
    142039 203247 274458 34617b 5285ae 76acdf 98caff b6ddff d2e7fa e0ecff fff7e6
    162f30 235044 2e6955 4d7962 678d68 7ba583 89ae8e 97c69d
    344e32 526b35 66843e 80a039 9db43e c7cf51 e0e56c faf69a ffdd61
    534040 725444 996b41 b28b53 e3b172 f5ca8a ffe5b7 b7bba1 afccd3
    3570cd 458be9 65abff 425270 636f8b 8292a9 a9afba
    """,
    'basalt': """
    10112d 191945 262152 31286a 4a3484 6a4ba2 a072c6
    16346a 1f498a 2460a1 2869ad 3075b9 3582ce 4595db 63ace2 84c7ee 9bdaf8 bbdfff d6e8fa f5f9ff
    168189 2aabba 35dcdb 77ffee 245741 407432 739f27 a3c836 dfea52 fffe92
    63223e a92852 df457a f778b2 ffb3e1 ffcbf2 d94426 ff7613 ffa21e ffd13e
    """,
    'harvest': """
    100f22 161931 172542 172e50 193a66 1e5282 306995 4286ac 74b6c8 b9e9e7 fff4c7
    30172a 49202a 5c2730 7d332a 9b3921 c54a21 f47023 fea231 ffca41 ffe467
    634038 835446 af7853 d29a65 eec88b ffe2ab
    30321f 53522a 666e2b 8b943b acc147 cdd451 e77519 ffd249
    393141 64525b 806568 ad8c7f d0b9a2 cd3023 d56230 fd8735
    """,
    'wash': """
    121927 1b2937 293743 3c4b56 536676 718491 8396a0 99acaf b4c5c8 c9d3d2 d1dcdc
    4d474c 635952 837468 958b7f a5988e bbae9c d3c8b5 e4d8c3 f6e6c9 fdebcc fff2da
    792327 9e3128 c4412b d95235 f17545 ff994b f4b575 e7a47c ebc29d f8d7a9
    """,
    'grove': """
    040f20 07152b 0a2134 0a2c42 083b4b 074753 095257 076061 087171 12857d 1e9990
    37b699 57d3ac 83eecc a4ffdb dcffee e4ffad b7f573
    0e395d 104d83 1268a3 1987ca 42bbf7 6fd6ff a5e7ff
    122733 1d3736 2d4c3d 436c49 648b4b 91a764 62425b 815178
    """,
    'dunes': """
    360e22 591725 741d1c 88251a 9e341c ad4120 b74a22 cb592b d8662e df7431 ea873b
    ee9a43 f5ad50 ffc366 ffd480 ffde90 ffe99d fff8bb fffff1
    693335 8b4838 b35d4c c57256 d48963 e4966e edac77 f4bb83 f9cd95 f5c2a5 f6d6b1
    b93728 d73122 f94d20 fc7131
    """,
    'silhouette': """
    0b101b 131a25 212732 303642 42454d 515661 656971 747881 858990 95999f
    a4a8ae b2b6bb c2c6c8 d0d3d4 dddfe1 e7e9ec f2f6f6 ffffff
    """,
    'press': """
    080913 0f0b17 190f1b 21101d 2b1422 371a25 4d242a 64292e 7d383a 9b4840
    8a1723 b70c24 e8182c f33036 ff6152
    945b52 b77c63 d69e78 e9c595 fcd8b0 fce4c4 fff1d5
    """
}


def underpainting(path, ramp):
    with Image.open(path) as source:
        # The common flight viewport uses roughly 180 x 390 dots. Allow a
        # few rows around it for the camera without flattening the horizon.
        height = 424
        width = 2 * round(source.width * height / source.height / 2)
        native = source.convert('RGB').resize((width, height), Image.Resampling.LANCZOS)
    native = native.filter(ImageFilter.UnsharpMask(radius=1.15, percent=122, threshold=6))
    swatches = Image.new('P', (1, 1))
    swatches.putpalette(bytes.fromhex(ramp))
    return native.quantize(palette=swatches, dither=Image.Dither.NONE).convert('RGBA')


def birds(c, points, tint):
    for x, y, span in points:
        c.line(tint, (x-span, y-1), (x-1, y), (x, y+1), (x+1, y-1), (x+span, y-2))


def glint(c, x, y, mid, hot):
    c.line(mid, (x-1, y), (x+1, y))
    c.line(mid, (x, y-2), (x, y+2))
    c.dot(hot, (x, y))


def carnival(c):
    # Bulbs on a sagging cable from the tent to the wheel.
    for dx in range(103):
        t = dx / 102
        x, y = 52 + dx, 64 + round(51*t*(1-t)+8*t)
        c.dot('#171f32', (x, y))
        if dx % 8 == 3:
            c.dot('#604043', (x, y+1))
            c.rect('#ce9255', x-1, y+2, x+1, y+3)
            c.dot('#fff2b2', (x, y+2), (x, y+3))
    for x, y in [(77, 34), (104, 13), (159, 54), (116, 54), (34, 311)]:
        glint(c, x, y, '#a2a599', '#fff2b2')
    for x, y in [(151, 106), (155, 92), (163, 79), (177, 72), (26, 50), (180, 298)]:
        glint(c, x, y, '#eaa96b', '#fff2b2')


def belfry(c):
    # Rose-window tracery picked out in the light coming through the glass.
    for i in range(12):
        a = i * math.tau / 12
        x, y = 97+round(24*math.cos(a)), 74+round(23*math.sin(a))
        c.dot('#e1f5ff', (x, y), (x, y+1))
        c.dot('#84b4e1', (x-1, y))
    glint(c, 97, 74, '#bbdffc', '#e1f5ff')
    for x, y in [(22, 167), (25, 169), (177, 199), (169, 281), (148, 87)]:
        glint(c, x, y, '#dca274', '#ffeab7')
    # Two rows of dark arches dotted with votive lights.
    for x, y in [(46, 126), (52, 126), (82, 126), (88, 126), (114, 125), (143, 181), (147, 179)]:
        c.dot('#93644d', (x, y), (x, y+1))
        c.dot('#ffca7b', (x, y-1))


def highland(c):
    birds(c, [(96, 42, 4), (111, 38, 3), (101, 33, 2)], '#425270')
    # Stepped light on the ancient ring, with breaks between stone blocks.
    for a0, a1 in [(172, 189), (195, 221), (225, 242), (248, 267), (275, 292), (302, 324)]:
        for deg in range(a0, a1):
            a = math.radians(deg)
            c.dot('#fff7e6', (54+round(27*math.cos(a)), 63+round(30*math.sin(a))))
    for x, y in [(151, 156), (157, 158), (187, 208), (156, 285), (159, 349), (144, 355)]:
        c.line('#d2e7fa', (x, y), (x+3, y))
        c.dot('#98caff', (x+4, y+2))
    for x, y in [(34, 131), (43, 139), (182, 389), (68, 358), (99, 395), (58, 407)]:
        c.dot('#fff7e6', (x, y), (x+1, y-1), (x+3, y-2), (x+6, y+2), (x+10, y-1))


def basalt(c):
    # Bring back hard square faces lost in the mist.
    for x, y, s in [(43, 128, 4), (160, 132, 5), (68, 246, 3), (54, 293, 6),
                    (178, 299, 4), (163, 381, 3)]:
        c.rect('#1f498a', x-s, y, x+s-1, y+s)
        c.rect('#2460a1', x, y, x+s-1, y+s)
        c.rect('#4595db', x-s, y-2, x+s-1, y)
        c.line('#63ace2', (x-s, y-2), (x, y-2))
    for x, y, length in [(107, 84, 30), (109, 82, 36), (24, 143, 28), (27, 153, 18)]:
        c.line('#35dcdb', (x, y), (x, y+length))
        c.dot('#77ffee', (x, y+length+3), (x-1, y+length+4))
    for x, y in [(177, 364), (186, 357), (202, 349)]:
        c.rect('#ff7613', x, y, x+4, y+2)
        c.line('#ffd13e', (x, y), (x+2, y))


def harvest(c):
    # A little moored skiff at the jetty. Keep the river centre open.
    c.rows(130, 177, [
        '.......kkk....', '......khhwk...', '.....khoowk...', '....khoookk...',
        '...khokkhok...', '..khoowwokk...', '.khokkoook....', 'khoowwook.....',
        'khowoook......', 'khoookk.......', '.kkkk.........'
    ], key=dict(k='#30172a', o='#835446', w='#eec88b', h='#d29a65'))
    c.line('#49202a', (140, 177), (148, 174))
    for x, y, n in [(124, 187, 5), (135, 189, 4), (146, 191, 3), (50, 104, 8),
                    (67, 102, 4), (47, 109, 4), (52, 107, 11)]:
        c.line('#4286ac', (x, y), (x+n, y))
        c.dot('#74b6c8', (x, y))
    for x, y in [(58, 159), (134, 228), (55, 279), (65, 333), (128, 374)]:
        c.line('#1e5282', (x, y), (x+9, y))
        c.line('#306995', (x+1, y-2), (x+4, y-2))


def wash(c):
    # A procession of birds and a tiny vermilion pavilion in the mist.
    birds(c, [(83, 62, 5), (102, 50, 3), (112, 55, 3), (93, 67, 3)], '#3c4b56')
    c.rows(169, 123, [
        '......k......', '.....aka.....', 'k...ksssk...k', '.kkkkkkkkkkk.',
        '...r...k.r...', '...rk..k.r...', '..kkkkkkkkk..', 'shhssshsssshs'
    ], key=dict(k='#536676', a='#635952', s='#718491', r='#9e3128', h='#99acaf'))
    for x, y in [(25, 199), (35, 216), (51, 196), (167, 325), (177, 338)]:
        c.dot('#9e3128', (x, y+2))
        c.dot('#d95235', (x, y+1), (x-1, y), (x+1, y-1))
    for x, y in [(71, 103), (37, 149), (127, 146), (148, 211), (62, 295)]:
        c.line('#c9d3d2', (x, y), (x+18, y))
        c.line('#b4c5c8', (x-6, y+2), (x+4, y+2))


def grove(c):
    for x, y in [(22, 112), (48, 88), (60, 107), (39, 173), (148, 114),
                 (164, 127), (155, 177), (162, 268), (51, 280), (33, 317)]:
        glint(c, x, y, '#37b699', '#e4ffad')
        c.dot('#b7f573', (x+3, y-3), (x-7, y+2))
    for x, y, size in [(64, 145, 10), (119, 187, 14), (46, 235, 6),
                       (130, 269, 11), (60, 332, 15), (87, 352, 8)]:
        c.line('#087171', (x-size, y), (x-3, y+2), (x+size, y+1))
        c.line('#12857d', (x-2, y-2), (x+4, y-2))
        c.dot('#37b699', (x+1, y-2), (x+2, y-2))


def dunes(c):
    # A wind-worn marker below the arcade, and warm horizontal sand bands.
    for x, y, h in [(155, 148, 18), (149, 149, 10), (41, 282, 26), (53, 281, 9)]:
        c.poly('#9e341c', (x-3, y), (x-1, y-h), (x+3, y-h+2), (x+4, y))
        c.line('#ee9a43', (x-3, y), (x, y-h))
        c.line('#df7431', (x-6, y), (x+10, y))
        c.line('#cb592b', (x-4, y+1), (x+16, y+1))
    for x, y, size in [(37, 66, 17), (120, 44, 18), (94, 72, 17), (19, 56, 13)]:
        c.line('#ffe99d', (x, y), (x+size, y))
        c.line('#ffde90', (x+5, y-2), (x+size+4, y-2))
    for x, y in [(13, 172), (22, 190), (138, 164), (153, 210), (38, 305), (110, 330)]:
        for i in range(7):
            u, v = x+i*4, y-i
            c.dot('#d8662e', (u, v), (u+2, v))
            c.dot('#cb592b', (u+1, v+2))


def silhouette(c):
    birds(c, [(63, 115, 5), (78, 108, 3), (93, 105, 3), (102, 93, 2)], '#515661')
    for x, y in [(55, 49), (73, 58), (100, 70)]:
        c.dot('#212732', (x, y-1), (x+1, y-2), (x+1, y-1))
    for x, y in [(43, 346), (98, 339), (22, 381), (132, 368)]:
        c.line('#656971', (x, y), (x+24, y))
        c.line('#515661', (x+4, y+3), (x+14, y+3))


def press(c):
    # Short two-colour printing streaks continue the cropped corner frames.
    for x, y, direction in [(9, 114, 1), (4, 101, 1), (14, 208, 1), (6, 249, 1),
                            (184, 147, -1), (178, 208, -1), (188, 214, -1), (166, 294, -1)]:
        c.line('#b70c24', (x, y), (x+direction*22, y-direction*17))
        c.line('#fcd8b0', (x, y+3), (x+direction*9, y+3-direction*7))
    for x in range(78, 173, 7):
        y = 95 + round((x-78)*0.23)
        c.rect('#9b4840', x, y, x+2, y+1)
        c.dot('#e9c595', (x, y))


DETAILS = {f.__name__: f for f in (carnival, belfry, highland, basalt, harvest, wash, grove,
                                    dunes, silhouette, press)}


def landscape(path):
    key = path.stem
    native = underpainting(path, RAMPS[key])
    doc = Drawing(*native.size, clip=key)
    doc.cel().image.paste(native)
    doc.add_layer('landmarks')
    DETAILS[key](doc.cel('landmarks'))
    return doc


def indexed(doc):
    img = doc.flatten()
    if img.getextrema()[3] != (255, 255):
        raise ValueError(f'{doc.clip}: the horizon has a hole')
    # Lossless reindexing. Never quantize a highlight added after the base.
    pixels = img.convert('RGB')
    colors = pixels.getcolors(64)
    if colors is None:
        raise ValueError(f'{doc.clip}: over the 64-colour budget')
    plate = pixels.quantize(colors=len(colors), dither=Image.Dither.NONE)
    if plate.convert('RGB').tobytes() != pixels.tobytes():
        raise ValueError(f'{doc.clip}: a paint layer was altered')
    out = BytesIO()
    plate.save(out, format='PNG', optimize=True)
    return out.getvalue()


def skies(base):
    for key in RAMPS:
        yield key, indexed(landscape(base / (key + '.jpg')))
