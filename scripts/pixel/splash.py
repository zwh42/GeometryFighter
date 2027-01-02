"""Title illustration. The backlit fighter banks out of a broken solar disc."""
from math import sqrt
import random
from wet_pixels import Drawing

NIGHT = '#090f27'
INDIGO = '#202d58'
BLUE = '#374ea1'
SEA = '#267dd0'
AQUA = '#28dbea'
ICE = '#abfaff'
WHITE = '#fffcea'
SILVER = '#a9caed'
STEEL = '#6080b1'
RED = '#eb4044'
RUST = '#9c2742'
ORANGE = '#ff8b37'
GOLD = '#ffcf58'


def sparkle(c, x, y, r):
    c.line(AQUA, (x-r, y), (x+r, y))
    c.line(AQUA, (x, y-r-2), (x, y+r+2))
    c.rect(WHITE, x-1, y-1, x+1, y+1)


def splash():
    d = Drawing(154, 92, clip='sortie', pivot=(77, 92))
    d.add_layer('drive')
    d.add_layer('airframe')
    c = d.cel()
    rng = random.Random(77)
    for _ in range(85):
        x, y = rng.randrange(6, 146), rng.randrange(4, 85)
        c.dot(rng.choice([BLUE, STEEL, ICE]), (x, y))
    # The gaps widen below the horizon. Keep negative space for the
    # fins and turbine flare where they cross the sun.
    for y in range(2, 83):
        x = int(sqrt(40**2 - (42-y)**2))
        color = ('#fff295', '#ffd660', '#ffae46', '#ff7945',
                 '#fb565b', '#e64072', '#a6357b', '#6d2c7a', '#493377')[(y-2)//10]
        if y in (37, 45, 53, 54, 61, 62, 63, 69, 70, 71, 72, 78, 79, 80, 81):
            continue
        c.line(color, (77-x, y), (77+x, y))
    for x, y, n in ((34, 27, 15), (103, 25, 24), (87, 9, 17), (34, 46, 19), (104, 57, 31),
                    (24, 34, 28), (11, 39, 18), (128, 53, 12), (99, 68, 11), (45, 13, 33)):
        c.line('#ffb272', (x, y), (x+n, y))
        c.line('#ffce78', (x+3, y-2), (x+n//2, y-2))
    sparkle(c, 27, 17, 2)
    sparkle(c, 135, 42, 3)
    sparkle(c, 106, 76, 1)
    c = d.cel('drive')
    for x, y, length in [(47, 49, 38), (61, 61, 46), (77, 64, 40)]:
        c.poly(SEA, (x-3, y-5), (x+5, y+4), (x-length, y+length//2+3))
        c.poly(AQUA, (x-3, y-3), (x+3, y+3), (x-length+9, y+length//2-3))
        c.poly(WHITE, (x-4, y-2), (x+3, y+2), (x-20, y+10))
        for _ in range(9):
            dx = rng.randint(14, length)
            dy = dx//2 + rng.randrange(-7, 8)
            c.line(ICE if dx < 24 else SEA, (x-dx, y+dy), (x-dx+4, y+dy-2))
    c = d.cel('airframe')
    # Far stabilizer and swept wing.
    c.poly(NIGHT, (25, 22), (37, 23), (83, 36), (95, 45), (56, 54), (28, 28))
    c.poly(WHITE, (29, 24), (39, 25), (86, 39), (53, 45))
    c.poly(STEEL, (29, 25), (66, 42), (54, 48))
    c.poly(RED, (29, 24), (39, 25), (51, 39), (45, 37))
    c.line(INDIGO, (53, 31), (68, 42))
    c.poly(NIGHT, (36, 43), (39, 39), (54, 37), (78, 36), (67, 48), (43, 55), (37, 51))
    c.poly(SILVER, (39, 43), (55, 39), (71, 38), (46, 48))
    c.poly(BLUE, (42, 47), (70, 39), (64, 45), (45, 52))
    c.line(ICE, (38, 45), (43, 52), width=2)
    # Long central keel with a stepped ventral intake.
    c.poly(NIGHT, (44, 53), (56, 42), (69, 39), (96, 28), (142, 16),
           (138, 22), (112, 37), (95, 53), (84, 56), (76, 63), (55, 68), (49, 63))
    c.poly(INDIGO, (52, 55), (125, 25), (106, 37), (95, 50), (77, 58), (56, 66))
    c.poly(STEEL, (49, 52), (88, 34), (137, 18), (120, 31), (86, 48), (58, 62))
    c.poly(WHITE, (49, 50), (62, 42), (102, 28), (137, 18), (100, 35), (56, 56))
    c.poly(RED, (112, 26), (138, 18), (126, 26), (113, 31))
    c.line(ORANGE, (113, 25), (138, 18))
    c.poly(BLUE, (86, 47), (110, 36), (94, 50), (82, 53))
    c.line(ICE, (100, 44), (109, 37))
    c.line(ICE, (106, 36), (114, 33))
    # Segmented windshield catches the very light rim of the sun.
    c.poly(NIGHT, (64, 43), (75, 32), (88, 27), (98, 27), (105, 31),
           (101, 34), (74, 45), (68, 45))
    c.poly(SEA, (72, 40), (79, 32), (89, 29), (98, 29), (101, 32), (75, 43))
    c.poly(AQUA, (73, 40), (79, 32), (89, 29), (98, 29), (86, 33))
    c.line(WHITE, (76, 34), (89, 28), (97, 28), width=2)
    c.line(INDIGO, (84, 30), (89, 38), width=2)
    c.line(WHITE, (86, 30), (89, 34))
    c.line(WHITE, (68, 46), (89, 39))
    # Aft vertical fin, turbine collar and orange identification stripe.
    c.poly(NIGHT, (52, 48), (44, 23), (52, 23), (73, 42), (71, 48), (55, 54))
    c.poly(RED, (54, 46), (46, 25), (51, 25), (70, 42), (70, 46))
    c.poly(RUST, (53, 34), (69, 44), (56, 49))
    c.line(GOLD, (51, 25), (70, 42))
    c.poly(WHITE, (51, 37), (52, 40), (64, 38), (62, 36))
    c.poly(INDIGO, (47, 54), (56, 49), (72, 46), (63, 60), (56, 63))
    c.poly(SEA, (49, 54), (57, 50), (72, 46), (62, 53), (53, 57))
    c.line(ICE, (47, 53), (55, 64), width=2)
    c.line(WHITE, (48, 55), (52, 60), width=2)
    c.line(NIGHT, (56, 51), (62, 60), width=2)
    # Near wing. Its red tip crosses both the jet trail and the silhouette.
    c.poly(NIGHT, (60, 59), (66, 50), (81, 45), (107, 40), (100, 53),
           (79, 81), (67, 87), (62, 86), (67, 65))
    c.poly(BLUE, (64, 84), (71, 56), (104, 43), (78, 80), (67, 85))
    c.poly(SILVER, (69, 62), (78, 51), (104, 43), (84, 68), (66, 79))
    c.poly(WHITE, (67, 76), (89, 48), (104, 43), (83, 69), (69, 78))
    c.poly(RED, (67, 74), (87, 63), (78, 78), (64, 85))
    c.line(ORANGE, (65, 84), (78, 77))
    c.line(BLUE, (76, 71), (94, 46))
    c.line(INDIGO, (79, 66), (87, 62))
    c.poly(NIGHT, (59, 60), (67, 49), (83, 44), (100, 43), (84, 54),
           (72, 62), (65, 66))
    c.poly(WHITE, (62, 59), (68, 50), (85, 45), (96, 44), (74, 55))
    c.poly(STEEL, (65, 58), (95, 45), (80, 55), (68, 62))
    c.line(ICE, (62, 58), (66, 64), width=2)
    c.line(SEA, (72, 54), (85, 48), width=2)
    c.line(INDIGO, (70, 55), (74, 59), width=2)
    c.line(GOLD, (90, 51), (97, 46))
    c.dot(RED, (87, 49), (88, 49))
    sparkle(c, 136, 19, 5)
    return d
