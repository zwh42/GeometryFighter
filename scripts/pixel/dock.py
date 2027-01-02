"""Gantry at dusk. The bottom edge always meets the heading on a 180-column grid."""
import math
import random
from wet_pixels import Drawing

# Ink, cold steel and backlit panel edges. Keep lamps in groups, with
# uninterrupted dark stripes behind the ship and outside the working area.
INK = '#080e21'
NAVY = '#101935'
DEEP = '#182849'
STEEL = '#254366'
EDGE = '#41668b'
GLOW = '#43cef3'
ICE = '#aefff8'
ORANGE = '#ff7847'
AMBER = '#ffbf59'
HOT = '#fff5ae'
BAY = '#0c162d'


def conduit(art, x1, x2, y, sag, tint=DEEP):
    for x in range(x1, x2 + 1):
        t = (x - x1) / (x2 - x1)
        h = round(y + 4 * t * (1 - t) * sag)
        art.dot(INK, (x, h))
        if x % 3:
            art.dot(tint, (x, h + 1))


def beam(art, x0, x1, y):
    art.rect(INK, x0, y, x1, y + 5)
    art.rect(EDGE, x0, y, x1, y)
    art.rect(STEEL, x0, y + 1, x1, y + 2)
    for x in range(x0 + 2, x1 - 2, 7):
        art.rect(DEEP, x, y + 1, x + 3, y + 1)
        art.dot(NAVY, (x + 4, y + 2))


def hazard(art, x, y, count):
    for i in range(count):
        t = x + i * 5
        art.line(AMBER, (t, y + 2), (t + 2, y), width=2)


def tower(art, x, y, w, floor, light, rng):
    art.rect(INK, x, y, x + w, floor)
    art.rect(DEEP, x + 1, y, x + w - 1, floor)
    art.rect(STEEL, x + w - 2, y + 1, x + w - 1, floor)
    art.rect(INK, x + 2, y - 4, x + w - 2, y)
    art.rect(INK, x + 4, y - 10, x + 4, y - 4)
    art.dot(ORANGE, (x + 4, y - 11))
    for yy in range(y + 3, floor - 1, 5):
        art.rect(NAVY, x, yy, x + w - 3, yy + 2)
        for k in range(x + 1, x + w - 3, 3):
            if rng.randrange(5) == 0:
                art.rect(light, k, yy + 1, k + 1, yy + 1)


def sunset(d):
    rng = random.Random(527)
    d.add_layer('horizon')
    sky, city = d.cel(), d.cel('horizon')
    bands = [(0, INK), (12, '#0e1935'), (34, '#152448'), (47, '#213262'),
             (59, '#3b437e'), (68, '#625197'), (74, '#995a9d'), (79, '#ca6589'),
             (84, '#ec786f'), (89, '#ff9b6b'), (94, '#ffc370')]
    for y, color in bands:
        sky.rect(color, 0, y, 179, 143)
        for j in range(14):
            x = rng.randrange(180)
            sky.rect(color, x, y-1, x + rng.randint(1, 5), y-1)
    for i in range(110):
        x, y = rng.randrange(180), rng.randrange(7, 75)
        sky.dot(rng.choice([STEEL, EDGE, '#7b9dde', '#f7f4db']), (x, y))
    for x, y in [(57, 45), (94, 36), (76, 63), (105, 68), (136, 20), (42, 60)]:
        sky.line(EDGE, (x - 2, y), (x + 2, y))
        sky.line('#7aafe0', (x, y - 2), (x, y + 2))
        sky.dot('#fff8de', (x, y))
    # A distant arc crossed by a narrow band of clouds.
    sky.ellipse('#6776b4', 105, 43, 143, 81)
    sky.ellipse('#384876', 106, 42, 144, 80)
    for y in range(43, 82):
        end = math.floor(math.sqrt(19**2-(y-62)**2))
        x0 = 124 - end
        x1 = 124 + end
        for x in range(x0, x1 + 1):
            q = (x-124) * 0.75 - (y-62)
            edge = math.hypot(x-124, y-62) > 18
            color = ('#fcac89' if edge else '#be7ea2') if q < -11 else '#80598e' if q < -5 else '#4d508b'
            if q > 4:
                color = '#3f4d84' if q < 14 else '#35477f'
            sky.dot(color, (x, y))
    for x in range(88, 161):
        dy = round((x - 124) * -0.37)
        if abs(x - 124) > 17:
            sky.dot('#7e7ead', (x, 59 + dy))
        sky.rect('#ad83b1', x, 66 + dy, x, 67 + dy)
        if 95 < x < 146:
            sky.dot('#ffcea4', (x, 66 + dy))
    # Thin, deliberately horizontal cloud clusters behind the docking clamps.
    for i in range(42):
        x, y = rng.randrange(2, 163), rng.randrange(70, 96)
        if 69 < x < 110:
            continue
        shade = rng.choice(['#bb6797', '#ee8578', '#ffc17c', '#855b98'])
        sky.rect(shade, x, y, x + rng.randrange(4, 29), y)
        if i % 3:
            sky.rect(shade, x + 2, y - 1, x + 6, y - 1)
    for back, top, color in [(True, 96, '#a15c80'), (False, 104, '#54416b')]:
        for x in range(0, 180, 3):
            y = top - rng.randrange(2, 14)
            city.rect(color, x, y, x + rng.randint(1, 7), 132)
            if rng.randrange(4) == 1:
                city.rect(color, x, y - 4, x, y)
                city.dot(AMBER, (x, y - 5))
        if back:
            city.rect('#c87582', 0, 96, 179, 98)
    for x, y, w in [(26, 82, 9), (38, 88, 15), (49, 78, 7), (59, 95, 9),
                    (121, 92, 8), (132, 82, 10), (147, 75, 9), (165, 95, 9)]:
        tower(city, x, y, w, 133, '#e59173', rng)
    city.rect('#232849', 0, 104, 179, 143)
    for i in range(80):
        x, y = rng.randrange(178), rng.randrange(105, 123)
        color = rng.choice([DEEP, '#414473', '#484566', '#a75e74'])
        city.rect(color, x, y, x + rng.randrange(1, 8), y)


def dock():
    d = Drawing(180, 144, pivot=(90, 144), clip='dock')
    sunset(d)
    d.add_layer('suspension')
    c = d.cel('suspension')
    # Slightly asymmetric chains beyond the two launch arms.
    for left, right, y, sag in [(-12, 65, 18, 23), (-8, 59, 24, 27), (29, 111, -4, 19),
                                (73, 173, -7, 27), (130, 184, 7, 34), (146, 192, 14, 41)]:
        conduit(c, left, right, y, sag)
    for x, y in [(59, 24), (65, 18), (130, 7), (146, 14)]:
        c.rect(INK, x, 0, x, y)
        c.rect(INK, x-1, y, x+1, y+3)
        c.dot(AMBER, (x, y+3))
    for start, end, y in [(0, 55, 24), (137, 179, 14), (0, 39, 52), (146, 179, 42)]:
        beam(c, start, end, y)
        c.rect(INK, start, y+7, end, y+7)
        for x in range(start+4, end, 6):
            c.rect(INK, x, y-5, x, y+7)
        c.rect(INK, start, y-4, end, y-4)
        c.rect(INK, start, y-6, end, y-6)
        x = end-5 if not start else start+5
        c.rect(STEEL, x-2, y+1, x+2, y+8)
        c.rect(ORANGE, x-2, y+7, x+2, y+8)
        c.rect(HOT, x-1, y+7, x+1, y+7)
    d.add_layer('gantry')
    c = d.cel('gantry')
    for side in (0, 1):
        # Mirror the force-bearing structure, vary the vents and window lights.
        def x(t):
            return 179 - t if side else t

        def box(tint, a, b, y, bottom):
            c.rect(tint, min(x(a), x(b)), y, max(x(a), x(b)), bottom)

        def line(tint, *pts, w=1):
            c.line(tint, *((x(a), b) for a, b in pts), width=w)

        box(INK, 0, 20, 0, 137)
        box(NAVY, 1, 13, 0, 124)
        for y in range(0, 126, 21):
            box(DEEP, 1, 11, y, y+15)
            box(STEEL, 1, 7, y, y+1)
            box(INK, 8, 9, y+2, y+14)
            box(STEEL, 4, 6, y+4, y+12)
            box(EDGE, 4, 4, y+4, y+12)
            line(INK, (2, y+8), (11, y+8), w=2)
            box(AMBER if y % 2 else GLOW, 2, 2, y+12, y+15)
        box(STEEL, 15, 18, 0, 120)
        box(EDGE, 17, 17, 0, 120)
        box('#f39970', 20, 20, 60, 118)
        for y in range(4, 119, 11):
            box(INK, 14, 19, y, y+2)
            box(STEEL, 12, 15, y, y+1)
        box(INK, 21, 25, 0, 107)
        box(DEEP, 22, 24, 8, 105)
        for y in range(16, 102, 15):
            line(INK, (22, y), (37, y-16), w=4)
            line(STEEL, (23, y), (37, y-14))
            box(INK, 25, 37, y, y+2)
            box(STEEL, 27, 35, y, y)
        box(INK, 35, 37, 0, 106)
        box(STEEL, 37, 37, 37, 103)
        for y in (41, 71):
            box(INK, 32, 40, y, y+6)
            box(DEEP, 33, 39, y, y+3)
            box(ORANGE, 38, 39, y+1, y+3)
        # Slotted hydraulic arms, angled toward the service platform.
        y = 92 if side else 96
        line(INK, (19, 123), (44, y-2), (60, y+5), w=11)
        line(EDGE, (19, 121), (44, y-4), (60, y+3), w=4)
        line(DEEP, (19, 125), (44, y), (60, y+7), w=4)
        line(AMBER, (26, 112), (37, y+4), w=3)
        line(INK, (31, 109), (36, 114), w=2)
        line(ORANGE, (48, y-4), (56, y))
        box(INK, 56, 63, y, y+11)
        box(EDGE, 57, 60, y+1, y+4)
        box(STEEL, 56, 60, y+6, y+8)
        box(AMBER, 62, 63, y+2, y+5)
        for color, radius in [(INK, 6), (STEEL, 4), (DEEP, 3), (AMBER, 2), (HOT, 1)]:
            c.ellipse(color, x(44)-radius, y-radius, x(44)+radius, y+radius)
        # Strip light on the service carriage.
        box(INK, 12, 25, 63, 89)
        box(STEEL, 13, 24, 64, 87)
        box(DEEP, 14, 23, 66, 86)
        box(INK, 15, 22, 68, 84)
        box(GLOW, 16, 20, 69, 83)
        box(ICE, 17, 19, 70, 82)
        for y in (73, 79):
            box(INK, 15, 22, y, y)
    # Flight deck. Keep a clean socket 47 pixels above the bottom edge.
    d.add_layer('platform')
    c = d.cel('platform')
    c.rect(INK, 0, 119, 179, 143)
    for x in [0, 121]:
        beam(c, x, x+58, 118)
        c.rect(NAVY, x, 124, x+58, 134)
        c.rect(STEEL, x, 128, x+58, 128)
        for u in range(x+4, x+57, 8):
            c.rect(DEEP, u, 124, u+4, 126)
            c.dot(AMBER, (u+1, 123))
    for w, h, y, color in [(51, 11, 126, INK), (48, 10, 125, DEEP), (46, 9, 124, STEEL),
                            (45, 9, 122, INK), (45, 9, 120, EDGE), (43, 8, 120, GLOW),
                            (40, 8, 119, DEEP), (35, 6, 119, STEEL), (29, 5, 119, DEEP),
                            (24, 4, 119, INK)]:
        c.ellipse(color, 90-w, y-h, 89+w, y+h)
    for x in (1, 146):
        hazard(c, x, 119, 6)
    for x in (48, 61, 85, 108, 121):
        h = 125 if x == 48 or x == 121 else 130 if x == 85 else 128
        c.rect(INK, x, h, x+9, h+5)
        c.rect(STEEL, x+1, h, x+8, h+2)
        c.rect(ICE, x+2, h+1, x+7, h+1)
    c.rect(BAY, 0, 139, 179, 143)
    return d


def deck():
    """Below the refit controls. Distant grating disappears into a dark shaft."""
    d = Drawing(180, 118, clip='deck', pivot=(90, 0))
    c = d.cel()
    c.rect(BAY, 0, 0, 179, 117)
    for i in range(9):
        y = 14 + i * 10
        c.rect(INK, 0, y, 179, y+1)
        c.rect(DEEP if i < 5 else NAVY, 0, y+2, 179, y+2)
    for x in range(-45, 230, 18):
        target = 90 + (x-90)*3
        c.line(INK, (x, 11), (target, 116), width=2)
        if x in (63, 117):
            c.line(STEEL, (x+1, 11), (target+1, 116))
    d.add_layer('consoles')
    c = d.cel('consoles')
    beam(c, 0, 179, 9)
    for x in range(2, 173, 18):
        c.rect(DEEP, x, 6, x+11, 8)
        c.rect(STEEL, x, 5, x+11, 5)
        c.rect(GLOW, x+3, 6, x+8, 7)
    for x in (0, 123):
        for u in range(x + 2, x + 52, 9):
            c.rect(INK, u, 5, u+1, 31)
            c.rect(EDGE, u, 4, u+1, 4)
            c.line(STEEL, (u, 5), (u, 30))
        c.rect(STEEL, x, 6, x+56, 6)
        c.rect(DEEP, x, 12, x+56, 13)
    # Consoles are drawn by hand at native size so lettering reduces to bars.
    for x, y, warm in [(3, 12, False), (143, 16, True)]:
        face, light, shadow = (AMBER, HOT, '#933741') if warm else (GLOW, ICE, '#115077')
        c.rect(INK, x, y, x+33, y+27)
        c.rect(EDGE, x+1, y+1, x+32, y+13)
        c.rect(DEEP, x+1, y+2, x+32, y+15)
        c.rect(INK, x+2, y+2, x+31, y+14)
        c.rect(shadow, x+3, y+3, x+30, y+13)
        for i in range(4):
            c.rect(face if i else light, x+4, y+4+2*i, x+9+(i*5)%9, y+4+2*i)
        c.line(light, (x+18, y+9), (x+21, y+9), (x+24, y+5), (x+26, y+10), (x+29, y+7))
        c.rect(STEEL, x+1, y+16, x+32, y+20)
        for u in range(x+3, x+28, 4):
            c.rect(face if u % 3 else INK, u, y+17, u+2, y+18)
        c.rect(DEEP, x+2, y+21, x+31, y+23)
        for u in (x+2, x+24):
            c.rect(INK, u, y+23, u+7, y+32)
            c.rect(STEEL, u+1, y+23, u+5, y+31)
    d.add_layer('cargo')
    c = d.cel('cargo')
    for x, y in [(39, 22), (117, 29), (126, 26), (9, 38), (156, 48)]:
        c.rect(INK, x, y, x+17, y+16)
        c.rect(STEEL, x+1, y+1, x+16, y+15)
        c.rect(DEEP, x+3, y+3, x+14, y+13)
        c.line(EDGE, (x+1, y+1), (x+16, y+1), (x+16, y+7))
        c.line(NAVY, (x+3, y+4), (x+13, y+13), width=2)
        c.line(NAVY, (x+13, y+4), (x+3, y+13), width=2)
        c.rect(AMBER, x+7, y+1, x+10, y+5)
        c.rect(ORANGE, x+7, y+4, x+10, y+5)
    for x in (0, 136):
        beam(c, x, x+43, 58)
        hazard(c, x+7, 59, 6)
        for u in range(x+1, x+40, 9):
            c.rect(NAVY, u, 64, u+7, 117)
            c.rect(INK, u+1, 65, u+3, 117)
            c.rect(DEEP, u+2, 64, u+3, 82)
        beam(c, x, x+43, 86)
    conduit(c, -6, 54, 64, 18)
    conduit(c, 122, 188, 65, 23)
    c.rect(INK, 0, 100, 179, 117)
    for i in range(0, 180, 14):
        c.rect(NAVY, i, 100, i+7, 110)
    return d


def tender():
    """A small maintenance robot moving between the two deck consoles."""
    d = Drawing(19, 18, count=4, clip='tender', ms=160, pivot=(9, 17))
    for i in range(4):
        c = d.cel(i=i)
        c.ellipse(INK, 1, 14, 17, 17)
        c.rows(2, int(i == 1), [
            '.....o.........',
            '.....s.........',
            '...kkkkkkkk....',
            '..kwwwwaaakk...',
            '.kggaaaaashsk..',
            '.kgakkkkkkkhk..',
            '.kaakcccccksk..',
            '.kaskiciccksk..',
            '..kskkkkkkhk...',
            '...kkkkkkkk....',
            '..kssaaaassk...',
            '..kbekkkkbek...',
            '..kkshhsskkk...',
            '...kkkkkkkk....',
            '...kggkkggk....',
            '...kkkkkkkk....'
        ], key=dict(k=INK, w=HOT, s=STEEL, g=AMBER, a=ORANGE, h=EDGE, c='#174775', i=ICE, o='#ff4161', b=GLOW, e=DEEP))
        y = [8, 7, 5, 7][i]
        c.line(EDGE, (14, 11), (17, 10), (17, y), width=2)
        c.dot(ICE, (16, y-1), (18, y-1))
        if i == 2:
            c.rect(GLOW, 18, y+1, 18, y+2)
    return d
