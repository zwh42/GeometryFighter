"""Socketed lighting masks, muzzle kicks, impact shards and a ten-cel detonation."""
from math import cos, sin, hypot
from wet_pixels import Drawing

# Each lobe faces a heat source inside the shell. As gas expands the umbra
# turns violet, the last orange facets break apart, then the opening clears.
FIRE = ['#160f28', '#33203e', '#55314b', '#853544', '#c44036', '#ff6126',
        '#ffa129', '#ffda46', '#fff698', '#ffffec']
ARC = ['#296ac2', '#25cdfb', '#b3ffff', '#ffffff']
# Silhouette key poses: (hot centre, horizontal spread, vertical spread,
# lift, puff scale, heat). Positive lift is up in sheet coordinates.
POSE = [
    (3, 0, 0, 0, 0.0, 10),
    (7, 4, 3, 0, 0.63, 10),
    (10, 7, 6, 0, 0.86, 9),
    (10, 9, 8, 1, 1.00, 8),
    (8, 11, 9, 1, 1.05, 7),
    (5, 12, 10, 2, 0.96, 5),
    (0, 13, 11, 2, 0.81, 4),
    (0, 14, 12, 3, 0.63, 3),
    (0, 15, 12, 4, 0.44, 2),
    (0, 15, 12, 5, 0.22, 1),
]
# Unequal ejection speeds keep the negative spaces open in the falling ash.
LOBES = [
    (-0.88, -0.48, 6, 0), (0.66, 0.66, 7, 0), (-0.20, 0.94, 5, 1),
    (0.45, -0.81, 7, 0), (-0.79, 0.52, 7, 0), (0.98, -0.09, 6, 1),
    (-0.22, -0.98, 6, 1), (-0.99, 0.04, 4, 1), (0.12, 0.72, 5, 2),
]
# Directions are in radians, clockwise in the top-left-origin source sheet.
EJECTA = [(0.09, 1), (0.61, 0.71), (0.89, 0.84), (1.76, 0.94), (2.33, 0.92),
          (2.64, 0.67), (3.3, 0.88), (3.84, 1), (4.23, 0.71), (4.55, 0.96),
          (5.27, 1), (5.79, 0.72), (6.03, 0.91)]


def burst(c, center, length, points, shade, width=1):
    for angle, speed in points:
        reach = length * speed
        dx, dy = cos(angle), sin(angle)
        c.poly(shade, (center, center),
               (round(center + dx * reach * 0.36 + dy * width), round(center + dy * reach * 0.36 - dx * width)),
               (round(center + dx * reach), round(center + dy * reach)),
               (round(center + dx * reach * 0.36 - dy * width), round(center + dy * reach * 0.36 + dx * width)))


def furnace():
    doc = Drawing(41, 41, count=len(POSE), ms=48, clip='blast', pivot=(20, 20))
    for name in ['smoke', 'heart', 'cinders']:
        doc.add_layer(name)
    for i, (core, sx, sy, lift, scale, heat) in enumerate(POSE):
        sparks = doc.cel(i=i)
        cloud = doc.cel('smoke', i)
        hot = doc.cel('heart', i)
        ash = doc.cel('cinders', i)
        if i < 4:
            burst(sparks, 20, (13, 20, 19, 17)[i], EJECTA, FIRE[5], 2)
            burst(sparks, 20, (11, 19, 18, 16)[i], EJECTA, FIRE[8], 1)
        # Continuous body first. Each rim below gets its own hotter inner
        # face and a small unlit notch just behind the lip.
        if 0 < i < 6:
            cloud.ellipse(FIRE[max(2, heat - 4)], 20 - sx, 20 - sy - lift, 20 + sx, 20 + sy - lift)
        for j, (ux, uy, radius, extra) in enumerate(LOBES):
            r = round(radius * scale)
            if not r or i >= 8 and j % 3 == 0:
                continue
            x = 20 + round(ux * sx)
            y = 20 + round(uy * sy) - lift
            color = min(9, heat + extra - (j % 2))
            dx, dy = -round(ux * r * 0.46), -round(uy * r * 0.46)
            for dx0, dy0, size, key in [
                (0, 0, r, color - 5), (0, -1, r-1, color - 3), (dx, dy, r-1, color - 2),
                (dx, dy, r-2, color - 1), (2*dx, 2*dy, r-3, color),
            ]:
                if size < 1:
                    continue
                cx, cy = x + dx0, y + dy0
                cloud.ellipse(FIRE[max(0, key)], cx-size, cy-size, cx+size, cy+size)
            if 3 <= i <= 7 and j % 2 == 0:
                cloud.ellipse(FIRE[max(1, color-4)], x-2, y-2, x+1, y+1)
                cloud.line(FIRE[min(8, color+1)], (x+dx, y+dy), (x+2*dx, y+2*dy))
        if core:
            cx, cy = 20, 20 - lift
            hot.ellipse(FIRE[min(8, heat)], cx-core, cy-core, cx+core, cy+core)
            inner = max(1, core-(4 if i >= 3 else 2))
            hot.ellipse(FIRE[min(9, heat+1)], cx-inner, cy-inner, cx+inner, cy+inner)
            if i == 0:
                hot.rect(FIRE[9], 7, 20, 33, 20)
                hot.rect(FIRE[9], 20, 10, 20, 31)
            if 1 <= i <= 4:
                burst(hot, 20, (0, 14, 14, 12, 10)[i], EJECTA[1::2], FIRE[min(9, heat+1)], 2)
            # The vents open on different frames. Strong asymmetry here
            # keeps the fireball from becoming a circular warning marker.
            if i in (2, 3):
                hot.poly(FIRE[6], (8, 19), (10, 15), (15, 14), (12, 17), (17, 19), (12, 18), (9, 21))
                hot.poly(FIRE[7], (20, 8), (25, 10), (24, 15), (23, 12), (19, 14))
                hot.poly(FIRE[6], (26, 21), (31, 17), (28, 22), (30, 24), (25, 27), (27, 23))
                hot.poly(FIRE[7], (13, 25), (19, 28), (18, 31), (16, 28))
                hot.poly(FIRE[9], (9, 23), (19, 18), (25, 14), (22, 21), (26, 24), (21, 23),
                         (17, 28), (17, 22))
            if i in (3, 4):
                hot.poly(FIRE[5], (8, 22), (6, 18), (12, 12), (16, 13), (12, 14), (8, 18))
                hot.poly(FIRE[8], (13, 17), (9, 22), (11, 21), (16, 25), (15, 22), (18, 21))
                hot.poly(FIRE[6], (23, 25), (28, 24), (26, 29), (22, 31), (24, 28))
                hot.line(FIRE[8], (30, 13), (33, 17), (31, 19))
            if i >= 4:
                hot.poly(FIRE[6 if i == 4 else 3], (12, 15), (17, 12), (19, 16), (27, 13), (24, 19),
                         (26, 22), (21, 21), (17, 24), (18, 19), (14, 17))
                hot.poly(FIRE[9 if i == 4 else 7], (11, 20), (15, 22), (17, 21), (21, 23),
                         (28, 17), (26, 23), (23, 24), (20, 27), (17, 24), (15, 24))
                hot.poly(FIRE[8 if i == 4 else 6], (18, 14), (22, 11), (26, 10), (22, 14), (23, 18))
                hot.line(FIRE[8], (9, 20), (9, 17), (12, 15))
                hot.line(FIRE[6], (12, 27), (15, 30), (18, 30))
        for j, (angle, speed) in enumerate(EJECTA):
            # The shrapnel coasts out, while the hot fragments near the
            # middle rise and cool. No random walk between adjacent cels.
            r = (5, 12, 16, 18, 19, 20, 21, 22, 23, 24)[i] * speed
            x = 20 + round(cos(angle) * r)
            y = 20 + round(sin(angle) * r) + max(0, i-6)
            if 0 < x < 40 and 0 < y < 40 and i < 6+j % 4:
                ash.dot(FIRE[5], (x, y+1))
                ash.dot(FIRE[9 if i < 5 else 7], (x, y))
            if i >= 5 and j % 3 != 1 and i < 8+j % 3:
                x = 20 + round((r-10) * cos(angle))
                y = 20 + round((r-10) * sin(angle)) - lift
                ash.dot(FIRE[6 if i < 8 else 4], (x, y))
                if i < 8:
                    ash.dot(FIRE[8], (x, y-1))
    return doc


def impact():
    doc = Drawing(21, 21, count=5, ms=30, clip='contact', pivot=(10, 10))
    points = [(0.13, 0.93), (1.22, 0.55), (1.88, 0.8), (2.71, 1),
              (3.58, 0.76), (4.18, 1), (5.32, 1)]
    for i in range(5):
        c = doc.cel(i=i)
        if i < 3:
            burst(c, 10, [6, 10, 8][i], points, ARC[i], 1)
            r = [2, 3, 1][i]
            c.ellipse(ARC[3], 10-r, 10-r, 10+r, 10+r)
        for a, speed in points:
            r = (4+i*1.6)*speed
            x, y = 10+round(r*cos(a)), 10+round(r*sin(a))
            c.dot(ARC[2 if i < 4 else 1], (x, y))
            if 1 <= i < 4:
                c.dot(ARC[3], (x-round(cos(a)), y-round(sin(a))))
    return doc


def muzzle():
    doc = Drawing(13, 17, count=3, ms=29, clip='muzzle', pivot=(6, 12))
    for i in range(3):
        c = doc.cel(i=i)
        if i < 2:
            w = 3 if i == 0 else 5
            c.poly(FIRE[5], (6, 0), (8, 8), (6+w, 5), (8, 12), (6, 14), (4, 12), (6-w, 5), (4, 8))
            c.poly(FIRE[7], (6, 1), (7, 10), (11, 8), (7, 13), (5, 13), (1, 8), (5, 10))
            c.poly(FIRE[9], (6, 4), (8, 11), (6, 13), (4, 11))
            c.line(FIRE[8], (0, 12), (12, 12))
        else:
            c.line(FIRE[7], (1, 6), (4, 9))
            c.line(FIRE[7], (11, 6), (8, 9))
            c.line(FIRE[9], (6, 5), (6, 8))
            c.dot(FIRE[6], (2, 13), (10, 13), (6, 2))
            c.dot(FIRE[8], (5, 12), (6, 12), (7, 12))
    return doc


def lamp():
    # An integer attenuation mask, sampled nearest from the same page as
    # the sprites. Tint and radiance are supplied by the active light.
    doc = Drawing(39, 39, clip='lamp', pivot=(19, 19))
    c = doc.cel()
    for x in range(-19, 20):
        for y in range(-19, 20):
            d = (hypot(x, y) / 19)**2
            if d >= 1:
                continue
            # Quantised inverse-square shoulder and feathered outer edge.
            value = round(48 * (1-d)**2 / (1 + 3.5*d))
            if value:
                c.dot('#' + ('%02x' % round(value*255/48)) * 3, (19+x, 19+y))
    return doc


def pyro():
    return [lamp(), furnace(), impact(), muzzle()]
