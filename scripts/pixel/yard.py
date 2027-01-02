"""Pixel architecture laid against the live polygon, grid and interference shaders."""
from wet_pixels import Drawing
from dock import INK, STEEL, EDGE, GLOW, ICE, ORANGE, DEEP, AMBER, beam, hazard


def stanchion():
    doc = Drawing(26, 114, clip='stanchion', pivot=(13, 57))
    c = doc.cel()
    # This column also fits upside down against the opposite wall.
    c.rect(INK, 0, 0, 8, 113)
    c.rect(EDGE, 3, 0, 4, 113)
    c.rect(STEEL, 4, 0, 6, 113)
    for side in (0, 1):
        def y(t):
            return t if not side else 113-t
        c.poly(INK, (0, y(2)), (10, y(2)), (21, y(12)), (21, y(36)),
               (14, y(41)), (14, y(54)), (0, y(54)))
        c.poly(STEEL, (1, y(6)), (9, y(6)), (19, y(14)), (19, y(34)),
               (12, y(40)), (12, y(53)), (1, y(53)))
        c.line(EDGE, (1, y(6)), (9, y(6)), (19, y(14)))
        for j in range(11, 28, 4):
            c.line(DEEP, (3, y(j)), (10, y(j+6)), (17, y(j+6)), width=2)
        c.line(INK, (10, y(39)), (10, y(54)), width=3)
        c.line(AMBER, (10, y(40)), (10, y(47)))
        c.line(GLOW, (18, y(17)), (18, y(22)))
        c.dot(ICE, (18, y(17)), (18, y(24)))
    c.rect(INK, 1, 50, 17, 63)
    c.rect(EDGE, 2, 51, 15, 61)
    c.rect(DEEP, 2, 52, 15, 60)
    c.rect(INK, 3, 53, 13, 59)
    hazard(c, 4, 55, 2)
    c.line(ORANGE, (17, 53), (17, 59), width=2)
    return doc


def lock():
    doc = Drawing(156, 54, clip='lock', pivot=(78, 27))
    c = doc.cel()
    beam(c, 17, 138, 2)
    for s in [-1, 1]:
        def x(t):
            return 77+s*t
        c.poly(INK, (x(0), 6), (x(57), 6), (x(76), 22), (x(76), 51),
               (x(65), 51), (x(39), 31), (x(0), 31))
        c.poly(DEEP, (x(0), 7), (x(57), 7), (x(74), 23), (x(74), 49),
               (x(65), 49), (x(39), 29), (x(0), 29))
        c.line(EDGE, (x(2), 9), (x(55), 9), (x(73), 24))
        c.line(STEEL, (x(0), 12), (x(52), 12), (x(66), 26), (x(66), 46), width=4)
        c.line(GLOW, (x(16), 28), (x(38), 28), (x(60), 45), width=2)
        c.line(ICE, (x(19), 28), (x(23), 28))
        c.line(ICE, (x(29), 28), (x(33), 28))
        c.line(INK, (x(12), 22), (x(43), 22), (x(63), 37), width=3)
        for dx in range(18, 42, 5):
            c.line(AMBER, (x(dx), 23), (x(dx+2), 21), width=2)
        for dx in range(18, 48, 6):
            c.line(INK, (x(dx), 9), (x(dx+2), 17), width=3)
        c.line(ORANGE, (x(56), 19), (x(63), 25), width=3)
        c.line(INK, (x(69), 28), (x(69), 48), width=3)
        c.line(ORANGE, (x(69), 36), (x(69), 43))
    for r, color in [(18, INK), (16, EDGE), (15, STEEL), (12, INK), (10, DEEP), (9, INK)]:
        c.poly(color, (78-r//2, 21-r), (78+r//2, 21-r), (78+r, 21-r//2),
               (78+r, 21+r//2), (78+r//2, 21+r), (78-r//2, 21+r),
               (78-r, 21+r//2), (78-r, 21-r//2))
    for dx in range(-5, 6, 5):
        c.rect(GLOW, 77+dx, 16, 79+dx, 26)
        c.rect(ICE, 77+dx, 17, 77+dx, 21)
    return doc


def circuit():
    doc = Drawing(22, 122, clip='circuit', pivot=(11, 61))
    c = doc.cel()
    pink, cyan, blue = '#ff3995', '#2bd7dd', '#1667bc'
    for side in [-1, 1]:
        def y(t):
            return 61+t*side
        c.poly('#0e0d34', (0, y(60)), (6, y(55)), (6, y(31)), (14, y(25)),
               (14, y(14)), (20, y(8)), (20, y(0)), (0, y(0)))
        c.line(blue, (1, y(60)), (2, y(55)), (2, y(26)), (12, y(16)), (12, y(8)))
        c.line(cyan, (5, y(54)), (5, y(31)), (14, y(25)), (14, y(16)))
        c.line(pink, (7, y(38)), (7, y(36)), (19, y(27)))
        c.dot(ICE, (5, y(43)), (5, y(44)), (14, y(21)))
        c.line(pink, (1, y(18)), (8, y(12)), (8, y(8)))
        c.line('#a04bb8', (1, y(30)), (1, y(26)))
    c.poly(cyan, (4, 61), (12, 52), (21, 61), (12, 70))
    c.poly(INK, (6, 61), (12, 54), (19, 61), (12, 68))
    c.poly(blue, (8, 61), (12, 56), (17, 61), (12, 66))
    c.poly(INK, (9, 61), (12, 57), (16, 61), (12, 65))
    c.rect(pink, 11, 60, 13, 62)
    return doc


def spire():
    doc = Drawing(43, 118, clip='spire', pivot=(21, 118))
    c = doc.cel()
    cyan, acid, pink, red = '#00baab', '#bcf000', '#a122b4', '#f41957'
    plum, dark, steel = '#2c0d49', '#10092c', '#351c72'
    for x, y, w in [(37, 63, 6), (27, 38, 5), (2, 48, 10)]:
        c.rect(plum, x, y, x+w, 117)
        c.line(pink, (x+w, y), (x+w, y+11))
        for i in range(y+2, 108, 4):
            c.rect(steel, x, i, x+w-2, i+1)
    c.rect(dark, 8, 33, 28, 117)
    c.rect(steel, 9, 33, 11, 115)
    c.line(cyan, (10, 49), (10, 72))
    c.line(pink, (27, 52), (27, 67))
    # Aerial, broken television scan and banks of phosphor indicators.
    for i, height in [(12, 16), (17, 4), (23, 11)]:
        c.line(steel, (i, height), (i, 50), width=2)
        c.line(pink, (i, height), (i, height+8))
        c.rect(acid, i, height-2, i+1, height-1)
    for y in (29, 40, 71, 97):
        c.rect(dark, 4, y-2, 32, y+6)
        c.rect(steel, 5, y-1, 31, y+3)
        c.rect(plum, 6, y+1, 30, y+4)
        c.rect(cyan if y == 71 else red, 24, y-1, 31, y)
        c.line(pink, (7, y+4), (20, y+4))
    for y in range(52, 69, 3):
        c.rect(steel, 14, y, 23, y+1)
        c.line(acid, (14, y), (14+(y*3)%10, y))
    for y in (36, 45, 84, 91, 99):
        c.line(pink if y < 84 else cyan, (0, y), (36, y))
        c.dot(red, (38, y))
    c.line(acid, (19, 88), (23, 88))
    c.line(red, (6, 101), (6, 114))
    return doc
