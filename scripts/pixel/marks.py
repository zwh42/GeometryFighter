"""Unlit fixed details stamped onto the two scrolling charts during the Node bake."""
import math
from wet_pixels import Drawing


def lighthouse():
    doc = Drawing(36, 46, clip='lighthouse', pivot=(17, 39))
    c = doc.cel()
    # Surf, granite, and the shadow of the lantern room.
    for color, box in [('#528f9b', (1, 33, 33, 43)), ('#80baae', (2, 31, 34, 41)),
                       ('#34656a', (3, 30, 31, 41)), ('#465966', (5, 29, 30, 40)),
                       ('#7a8072', (7, 28, 28, 38)), ('#486743', (9, 27, 26, 36))]:
        c.ellipse(color, *box)
    c.line('#273b48', (17, 35), (30, 39), width=3)
    c.line('#96b7ad', (0, 39), (4, 39))
    c.line('#96b7ad', (24, 44), (32, 44))
    c.rows(9, 1, [
        '........k........',
        '........k........',
        '.......kyk.......',
        '......krrrk......',
        '.....khorrrk.....',
        '....khorrrrrk....',
        '...khrrrroorrk...',
        '..kkkkkkkkkkkkk..',
        '....kkygggykk....',
        '....kyygggyyk....',
        '....kyygggyyk....',
        '....kkyyyyykk....',
        '..k.kkkkkkkkk.k..',
        '..kkkkkkkkkkkkk..',
        '...ksssssssssk...',
        '....kwwwwwssk....',
        '....kwkkwwssk....',
        '....kwkkwwssk....',
        '....kwwwwwssk....',
        '....khrrrrookk...',
        '...khhrrrroook...',
        '...khhrrrroook...',
        '...khhrrrroook...',
        '...kwwwwwwwssk...',
        '...kwwkkwwwssk...',
        '...kwwkkwwwssk...',
        '...kwwwwwwwssk...',
        '..khhrrrrrooook..',
        '..khhrrrrrooook..',
        '..khhrrrrrooook..',
        '..kwwwwkkkwwssk..',
        '..kwwwkkkkkwssk..',
        '..kwwwkkkkkwssk..',
        '.kkkkkkkkkkkkkkk.'
    ], key=dict(k='#1b3043', w='#d9d9bc', s='#8d9ba0', r='#c34532',
                h='#ed8043', o='#853739', y='#ffca60', g='#ffffbf'))
    c.line('#fdd078', (4, 10), (11, 10))
    c.line('#fdd078', (24, 10), (32, 10))
    return doc


def doodle():
    doc = Drawing(92, 77, clip='doodle', pivot=(46, 38))
    c = doc.cel()
    pencil, shadow, light = '#999f9d', '#bcc0bd', '#f6f4ed'
    path = []
    for x in range(60):
        path.append((x, 69-round(7*math.sin(x*0.089))))
    for i in range(90):
        t = i/90
        a = 1+t*7
        path.append((49 + round(15*math.sin(a) + t*19),
                     60 + round(13*math.cos(a)-t*29)))
    for i in range(0, len(path)-5, 8):
        c.line(shadow, *path[i:i+5])
    # The dotted flight path turns into the tip of a paper glider.
    c.poly(light, (55, 11), (87, 4), (77, 27), (70, 21), (66, 25), (66, 17))
    c.poly(shadow, (66, 17), (86, 5), (70, 20), (66, 24))
    c.line(pencil, (55, 11), (87, 4), (77, 27), (70, 21), (66, 25), (66, 17), (55, 11))
    c.line(pencil, (66, 17), (86, 5), (69, 20), (71, 22))
    c.line(shadow, (74, 21), (83, 9))
    c.line(shadow, (55, 15), (61, 19))
    c.line(shadow, (79, 26), (86, 12))
    return doc
