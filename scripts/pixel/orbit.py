"""Distant planes for the first sectors. Transparent edges meet the live star field."""
import math
import random
from wet_pixels import Drawing

# Three values of rock, three of light and a nearly-black ground.
LUNAR = ['#080e19', '#0f1724', '#172233', '#273748', '#475c6b', '#69808c', '#acbbc0']


def moon():
    doc = Drawing(116, 92, clip='moon', pivot=(58, 46))
    c = doc.cel()
    rng = random.Random(143)
    cx, cy, r = 55, 46, 40
    for x in range(-r, r+1):
        for y in range(-r, r+1):
            rr = x*x+y*y
            if rr > r*r:
                continue
            z = math.sqrt(r*r-rr)
            light = -0.88*x - 0.54*y - z*0.22
            value = 1 + sum(light > v for v in (-24, 1, 9, 26, 38))
            if rr > (r-1)**2:
                value = 6 if light > 4 else 3
            if light > 3 and rng.randrange(32) == 4:
                value = max(1, value-1)
            c.dot(LUNAR[value], (cx+x, cy+y))
    # Foreshortened craters. Use the local light value for the raised rim.
    for x, y, rx, ry in [(41, 19, 6, 4), (26, 39, 6, 7), (26, 26, 2, 3),
                         (19, 51, 2, 4), (38, 48, 3, 3), (47, 31, 5, 5),
                         (29, 58, 3, 3), (53, 12, 4, 2), (72, 18, 5, 3),
                         (50, 60, 7, 7), (72, 54, 7, 9), (35, 64, 2, 2),
                         (79, 66, 3, 2), (58, 29, 2, 2), (64, 23, 3, 3)]:
        level = LUNAR.index('#%02x%02x%02x' % c.at(x, y)[:3])
        c.ellipse(LUNAR[min(level+1, 6)], x-rx, y-ry, x+rx, y+ry)
        c.ellipse(LUNAR[max(level-2, 0)], x-rx, y-ry, x+rx-1, y+ry-1)
        c.ellipse(LUNAR[max(level-1, 1)], x-rx+2, y-ry+2, x+rx-1, y+ry-1)
    # Tiny relay with two solar-cell arrays. It remains distant from the
    # white player and from incoming attack markers in both quality tiers.
    c.line(LUNAR[4], (71, 33), (111, 24))
    c.poly(LUNAR[5], (73, 31), (85, 28), (85, 32), (73, 35))
    c.poly(LUNAR[5], (99, 25), (110, 22), (110, 26), (99, 29))
    for x, y in [(74, 32), (78, 31), (82, 30), (100, 26), (104, 25), (108, 24)]:
        c.rect(LUNAR[2], x, y, x+2, y+2)
    c.rect(LUNAR[2], 88, 24, 95, 32)
    c.rect(LUNAR[5], 89, 24, 94, 29)
    c.rect(LUNAR[6], 89, 24, 90, 28)
    c.line(LUNAR[5], (92, 31), (95, 38))
    c.line(LUNAR[4], (90, 25), (89, 19))
    c.dot(LUNAR[6], (89, 19), (95, 38))
    return doc


def ridge():
    doc = Drawing(180, 80, clip='ridge', pivot=(90, 80))
    c = doc.cel()
    rng = random.Random(937)
    for level, n, y0 in [(3, 9, 27), (2, 7, 40), (1, 5, 58)]:
        left = -35
        for i in range(n):
            x = left+rng.randint(13, 24)
            y = y0 + rng.randint(-8, 14)
            end = x+rng.randint(10, 27)
            c.poly(LUNAR[level], (left-10, 79), (left-4, y+17), (x, y),
                   (x+7, y+4), (end, y+22), (end+7, 79))
            c.poly(LUNAR[level+1], (left-2, y+16), (x, y), (x-4, y+11),
                   (x-9, y+12), (left, y+25))
            c.line(LUNAR[level+2], (left+4, y+11), (x, y), (x+4, y+2))
            left = end - 4
    # A dish and mast on the near rim.
    for x, y, n in [(28, 14, 17), (48, 26, 9), (154, 35, 10)]:
        c.rect(LUNAR[0], x-2, y+n-1, x+2, 65)
        c.line(LUNAR[4], (x-2, y+n), (x-2, 62))
        c.poly(LUNAR[1], (x-n, y), (x+n, y+n//2), (x+n//2, y+n-1),
               (x-2, y+n), (x-n+2, y+n//2))
        c.line(LUNAR[5], (x-n, y), (x+n, y+n//2))
        c.line(LUNAR[3], (x-2, y+2), (x+3, y-5), (x+5, y+4))
        c.dot(LUNAR[6], (x+3, y-5))
    for x in range(180):
        y = 59 + round(math.sin(x/29)*8) + rng.randrange(2)
        c.line(LUNAR[0], (x, y), (x, 79))
        if rng.randrange(4) == 0:
            c.rect(LUNAR[2], x, y+5, x+rng.randrange(1, 6), y+5)
    return doc


def sunset():
    doc = Drawing(170, 88, clip='sunset', pivot=(85, 44))
    c = doc.cel()
    rng = random.Random(466)
    colors = ['#fff8ba', '#ffdb62', '#ff9943', '#fd534b',
              '#e7346c', '#b82287', '#871d8d', '#521378']
    for y in range(8, 76):
        half = int(math.sqrt(34**2 - (y-42)**2))
        if y in (41, 47, 53, 54, 60, 61, 66, 67, 68, 72, 73, 74, 75):
            continue
        ink = colors[min(7, (y-8)//9)]
        c.line(ink, (85-half, y), (85+half, y))
    for x, y, size in [(10, 24, 19), (34, 30, 25), (48, 50, 14), (86, 39, 23),
                       (115, 19, 22), (109, 58, 32), (150, 47, 14), (29, 64, 14)]:
        c.rect('#432264', x-size//3, y, x+size-1, y+1)
        for j in range(size//2):
            k = rng.randrange(size-3)
            top = y-rng.randint(1, 2+int(3*math.sin(k/size*math.pi)))
            c.rect('#6e377b', x+k, top, x+k+2, y)
            c.rect('#fa7c7c', x+k, top, x+k+2, top)
        c.line('#b64786', (x+size//2, y+4), (x+size+7, y+4))
    c.line('#4175c7', (12, 43), (38, 32))
    c.line('#7de7fd', (16, 41), (21, 39))
    c.dot('#e5ffff', (14, 42), (15, 42))
    return doc


def city():
    doc = Drawing(180, 100, clip='city', pivot=(90, 100))
    c = doc.cel()
    rng = random.Random(3321)
    # Distant violet roofs, then two layers of dark towers. Reuse the
    # riverside silhouette on the title screen below the launch controls.
    for layer, face, side, roof in [(0, '#352364', '#532e76', '#98437d'),
                                    (1, '#172451', '#382561', '#734573'),
                                    (2, '#0d122d', '#1f2b4f', '#394976')]:
        x = -6
        while x < 180:
            w = rng.randint(5+2*layer, 11+2*layer)
            h = rng.randint(13, 42) + int(abs(x-90)*0.18) - 8*layer
            y = min(61, 67 - h)
            c.rect(face, x, y, x+w, 68)
            c.rect(side, x+w-2, y+1, x+w, 67)
            c.rect(roof, x, y, x+w, y)
            c.rect(side, x+2, y-3, x+w-2, y-1)
            if rng.randrange(3) == 0:
                c.line(roof, (x+4, y-3), (x+4, y-13))
                c.dot('#ffa44c', (x+4, y-14))
            if layer:
                light = rng.choice(['#328ebb', '#f25481', '#e29757', '#7d5ed2'])
                for v in range(y+3, 65, 4):
                    for u in range(x+1, x+w-4, 3):
                        if rng.randrange(3) == 0:
                            c.rect(light, u, v, u+1, v+1)
                if w > 10 and rng.randrange(2) == 0:
                    c.line(light, (x+w-2, y+2), (x+w-2, y+11))
            x += w + rng.randrange(5)
    # Bright antennae on the sides, clear space around the stick.
    for x, y in ((30, 7), (155, 3)):
        c.line('#694492', (x, y), (x, 47), width=2)
        c.line('#e94e92', (x, y+1), (x, y+13))
        for dy, w in ((13, 3), (19, 5), (27, 4), (35, 7)):
            c.rect('#1a2046', x-w, y+dy, x+w, 67)
            c.rect('#704eac', x-w, y+dy, x+w, y+dy)
            c.rect('#42e5e2', x-w, y+dy+1, x+w-1, y+dy+1)
        c.dot('#ffa44c', (x, y))
        c.line('#3262a9', (x-3, y+39), (x-3, y+54))
    c.rect('#0c1228', 0, 66, 179, 99)
    c.rect('#3f6194', 0, 68, 179, 68)
    for y in range(69, 100):
        c.line(['#1e3164', '#13234b', '#111b38', '#0b132a'][(y-69)//8], (0, y), (179, y))
    for i in range(145):
        x, y = rng.randrange(180), rng.randrange(69, 98)
        ink = rng.choice(['#3262a9', '#223e74', '#1c3574', '#492973', '#225786'])
        c.line(ink, (x, y), (x+rng.randrange(1, 10), y))
    for x, tint in [(15, '#764777'), (29, '#2d89b4'), (56, '#6f449e'), (138, '#743a6b'), (155, '#2686b8')]:
        for y in range(70, 88, 3):
            a = x + rng.randint(-4, 4)
            c.line(tint, (a, y), (a+rng.randint(2, 7), y))
    return doc


def rings():
    doc = Drawing(166, 102, clip='rings', pivot=(83, 51))
    doc.add_layer('sphere')
    doc.add_layer('near')
    far, near = doc.cel(), doc.cel('near')
    c = doc.cel('sphere')
    # Ring plane is tilted towards the same light as the upper polar cap.
    inks = ['#37306d', '#6350a0', '#a36fbb', '#ed9e97', '#febc7d', '#ffe2a2']
    rng = random.Random(9701)
    for radius, tint in [(77, 2), (75, 1), (73, 4), (72, 2), (71, 3),
                         (69, 3), (68, 3), (67, 4), (66, 5), (65, 3),
                         (64, 2), (63, 2), (60, 1), (58, 2), (56, 0)]:
        for i in range(501):
            angle = math.pi*i/500
            u, v = radius * math.cos(angle), radius * math.sin(angle) * 0.20
            for facing, plane in [(1, near), (-1, far)]:
                x, y = round(u*0.94 + facing*v*0.34), round(facing*v*0.94 - u*0.34)
                level = max(0, tint - int(u > 28) - int(u > 4 or facing == -1))
                plane.dot(inks[level], (83+x, 51+y))
    radius = 41
    tones = ['#171638', '#292156', '#442c72', '#713577', '#aa466f', '#e25a64',
             '#f78456', '#ffb363', '#ffde8f', '#fff4be']
    for y in range(-radius, radius+1):
        for x in range(-radius, radius+1):
            q = radius**2-x*x-y*y
            if q < 0:
                continue
            z = math.sqrt(q)
            light = (-x*0.84 - y*0.65 + z*0.18)/radius
            line = int(y*0.96 + x*0.32 - z*0.21 + math.sin(x*0.13)*1.4)
            band = (1 if line % 15 in (2, 3, 4) else 0) - int(line % 12 < 2)
            index = int(4 + light*4) + (band if light >= -0.65 else 0)
            if q < 97:
                index = 9 if light > 0.42 else 6 if light > -0.10 else 2
            c.dot(tones[max(0, min(9, index))], (83+x, 51+y))
    # Sparse fragments stay below the brightness of live fire.
    for _ in range(85):
        x, y = rng.randrange(6, 159), rng.randrange(10, 93)
        if math.hypot(x-83, y-51) > 45 and abs((y-51)+(x-83)*0.36) < 27:
            near.dot(inks[rng.randrange(4)], (x, y))
    return doc


def nebula():
    doc = Drawing(180, 90, clip='nebula', pivot=(90, 90))
    c = doc.cel()
    rng = random.Random(918)
    colors = ['#0f1032', '#1c1642', '#2d1957', '#45266e', '#563287',
              '#74468f', '#465baa', '#343784', '#1c2054', '#14153a']
    # Stepped clouds along two diagonals of the same galactic band.
    for i in range(440):
        x, z = rng.randrange(180), rng.uniform(-32, 32)
        y = int(60 - 0.28*x + z) + 14
        k = min(9, max(0, int((z+32)/6)))
        ink = colors[k]
        size = rng.randrange(4, 14)
        c.ellipse(ink, x-size, y-size//2, x+size, y+size//2)
    for i in range(410):
        x, y = rng.randrange(180), rng.randrange(90)
        if abs(y-75+x*0.28) < 10:
            c.dot(rng.choice(['#fcd3a9', '#a769a6', '#ba82e2', '#588bd4']), (x, y))
        else:
            c.dot(rng.choice(['#997fe6', '#7361cf', '#3050a4']), (x, y))
    for x, y in [(20, 52), (33, 27), (60, 68), (118, 51), (153, 34), (127, 17)]:
        c.line('#f8c0c5', (x-2, y), (x+2, y))
        c.line('#a878e8', (x, y-2), (x, y+2))
        c.dot('#fffbbf', (x, y))
    return doc


def horizons():
    return [moon(), ridge(), sunset(), city(), rings(), nebula()]
