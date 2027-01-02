"""North-facing shells. A colourway is an atlas index, never a gameplay timer."""
from wet_pixels import Drawing

# Three independently drawn hulls per faction. The tip, centre and nozzle are
# registered across variants. Side-by-side tests use real displayed proportions.
FRIENDLY = [
    """
.....k.....
....kwk....
....khk....
...khahk...
...kwask...
...ksssk...
...kwwbk...
...kwgbk...
...kwgbk...
...kwwbk...
...kahsk...
...kashk...
..kkwwbkk..
..kawwbsk..
.kahwbbsak.
.kawkckbsk.
kahkkckksak
kakkhhhkkak
kk..kck..kk
....kyk....
.....k.....
""",
    """
.....k.....
....khk....
...kwhak...
...khask...
...kwgbk...
..kkwwbkk..
..kahhask..
...ksssk...
...kwwbk...
...kwgbk...
...kwgbk...
.k.kwwbk.k.
kakkwwbkkak
khakwgbksak
kahkssskask
kskwahasksk
kk.kccck.kk
...kbhbk...
....kwk....
....kyk....
.....k.....
""",
    """
.....k.....
.....k.....
....kwk....
....khk....
...kwask...
...kwhak...
...ksssk...
..kkwwbkk..
..kawwbsk..
...kwgbk...
...kwwbk...
..kkahakk..
.kakssskak.
khakwgbksak
kakwwgbbksk
kk.kaask.kk
..kakkksk..
..kkhbskk..
...kwwbk...
....kyk....
.....k.....
"""
]
HOSTILE = [
    """
.....k.....
....krk....
...krhrk...
..krhwwrk..
..krhhhrk..
.kkrsssrkk.
.krkkwkkak.
..ksryrsk..
..ksrhrsk..
..ksssssk..
...kgcbk...
..kkryrkk..
..krhhhrk..
.karkskrak.
karsskssrak
krskgggksrk
kskkrrrkkak
kk.khyhk.kk
...kswsk...
....krk....
.....k.....
""",
    """
.....k.....
....khk....
...krwrk...
..krhywrk..
.karhyhrak.
.krrsssrsk.
.kksgrgskk.
..kksyskk..
...krhrk...
...kgcbk...
..kkgbbkk..
.kakrsrkak.
.kaahhrask.
.krsssssrk.
.kksgcbskk.
..karyrsk..
..kskcksk..
..kkrrrkk..
...kwhsk...
....krk....
.....k.....
""",
    """
.....k.....
....krk....
...krhrk...
..krwyhrk..
.karyhyrak.
krrsssssrrk
kskkryrkksk
kk.kgwck.kk
...krbrk...
...ksrsk...
...kgcbk...
.k.khgsk.k.
kakkgbbkkak
khakrhrksrk
karhhyhhask
.ksrsssrsk.
.kkkgcbkkk.
..karrask..
..kkwyhkk..
....krk....
.....k.....
"""
]

# Fin, lit bevel, shell shadow, enamel, in order of stable flight atlas IDs.
LIVERIES = [
    ('d4f4ff', 'ffffff', '53647e', 'f9ffff'),
    ('ff7524', 'fff357', 'bc2952', 'fff9c2'),
    ('288dff', '42f4fc', '284590', 'd7f8ff'),
    ('08c5ff', '78ffff', '3935cc', 'efffff'),
    ('bf79ff', 'ffdc84', '6b39bf', 'ffe9ff'),
    ('e74835', 'ffcd61', '8b3434', 'fff0bd'),
    ('38639b', 'f6eed3', '243049', 'd3e0e6'),
    ('b2ff18', 'f3ff6a', '6740aa', 'f4ffc4'),
    ('ff4140', 'ffd557', '98303f', 'fff4d5'),
    ('4596ff', 'a2ffff', '373786', 'd8f4ff'),
    ('3cd5ff', 'fff898', '2777c5', 'fff8cf'),
    ('80ed3a', 'b6ffd5', '4562bb', 'e4ffb3'),
    ('ffb123', 'ffee81', 'ae451e', 'fff9dc'),
    ('fa352b', 'fff1c8', '253655', 'fffeee'),
    ('08e5a6', '8dffdf', '2085b8', 'ddffff'),
    ('ff892e', 'ffe582', 'b82a35', 'fff4da'),
    ('f4f2df', 'ffffff', '555570', 'd3d4e0'),
    ('ff1545', 'ff9ea7', 'a9004a', 'fffbe6')
]
PROFILES = [0, 1, 2, 2, 1, 0, 0, 2, 0, 1, 2, 1, 0, 2, 1, 0, 2, 1]


def ink(index, hostile=False):
    fin, hot, shadow, enamel = LIVERIES[index]
    colors = dict(k='0d1229', w=enamel, g='adc8df', b='526082', c='303857',
                  a=fin, h=hot, s=shadow, y='ffca51', r='ff3648')
    if index == 0:
        colors.update(g='a9c9dd', b='58698e', y='fcffff')
    if index == 6:
        colors.update(k='101524', g='b0c8d2', c='475b6e', b='728794', y='1f2e4b')
    if hostile:
        colors.update(k='210e29', r='ff344e', h='ff8843', w='fff3c0',
                      y='ffe366', g=fin, b=shadow, s='9b1641', a='d42345')
    return {key: '#' + value for key, value in colors.items()}


def armory():
    # Index frames use the same pivot. Only the exhaust is time-based.
    fleet = []
    for clip, profiles in [('missile', FRIENDLY), ('rocket', HOSTILE)]:
        doc = Drawing(11, 21, count=len(LIVERIES), clip=clip, pivot=(5, 10), loop=False)
        for index, shape in enumerate(PROFILES):
            cell = doc.cel(i=index)
            cell.rows(0, 0, profiles[shape], key=ink(index, clip == 'rocket'))
        fleet.append(doc)
    tracer = Drawing(7, 15, count=len(LIVERIES), clip='tracer', pivot=(3, 3), loop=False)
    for index, shape in enumerate(PROFILES):
        cell = tracer.cel(i=index)
        cell.rows(0, 0, [
            ['...h...', '..hwh..', '.swwwa.', '.awwwa.', '.ahwha.', '.sahaa.', '..aha..',
             '..aha..', '..sas..', '...a...', '...a...', '.......', '...s...', '...s...'],
            ['...h...', '..hwh..', '..hwh..', '.ahwha.', '.ahwha.', '.aawaa.', '.sa.as.',
             '..s.s..', '..a.a..', '...h...', '...a...', '...s...', '.......', '...s...'],
            ['...h...', '..hwh..', '..hwh..', '.ahwha.', 'shwwwhs', '.awwwa.', '.sahaa.',
             '..aha..', '..sas..', '...h...', '...a...', '...s...', '...s...', '.......', '...s...']
        ][shape], key=ink(index))
    fleet.append(tracer)
    exhaust = Drawing(7, 12, count=4, clip='jet', pivot=(3, 0), ms=70)
    for i, tail in enumerate([
        ['.aoooa.', '.oywyo.', '.oywyo.', '..ywy..', '..oyo..', '..oyo..', '...o...', '...a...', '.......', '...a...'],
        ['.aoooa.', '.oywyo.', '.oywyo.', '.oywyo.', '..ywy..', '..oyo..', '..oyo..', '..aoa..', '...o...', '...a...', '.......', '...a...'],
        ['.aoooa.', '.oywyo.', '.oywyo.', '..ywy..', '..oyo..', '..aoa..', '...o...', '...a...', '...a...'],
        ['.aoooa.', '.oywyo.', '.oywyo.', '..oyo..', '..aoa..', '...a...', '.......', '...a...']
    ]):
        exhaust.cel(i=i).rows(0, 0, tail, key=dict(a='#e94832', o='#ff892e', y='#ffdd59', w='#ffffe4'))
    return [*fleet, exhaust]


# The dark outer key is outside the hot edge and does not suggest a larger
# hitbox. All four cores share the collision centre, even as the rim spins.
INCOMING = {
    'orb': [
        '....kkkkk....',
        '..kkwwwwwkk..',
        '.kwwaaaaawwk.',
        '.kwaaaaaarok.',
        'kwaahwarrraok',
        'kwaawrrrsraok',
        'kwarrrrrssaok',
        'kwarrrrsssyok',
        'klarrrrssyyok',
        '.klyrrrsyyok.',
        '.klooooooook.',
        '..kkoooookk..',
        '....kkkkk....',
    ],
    'diamond': [
        '......k......',
        '.....kwk.....',
        '....kwwlk....',
        '...kwraalk...',
        '..kwrarralk..',
        '.kwrarsrraok.',
        'kwwarsysraook',
        '.klrarsrraok.',
        '..koarrrrok..',
        '...koyyyok...',
        '....koook....',
        '.....kok.....',
        '......k......',
    ],
    'dart': [
        '......k......',
        '.....kwk.....',
        '.....kwk.....',
        '....kwwlk....',
        '....kwaok....',
        '...kwrarok...',
        '...kwrrrok...',
        '..kwrraarok..',
        '..kwrsssrok..',
        '.kwraoooarok.',
        '.krookkkorok.',
        'klokk...kkook',
        'kk.........kk',
    ],
    'hex': [
        '...kkkkkkk...',
        '..kwwwwwwwk..',
        '..kwaaaaaok..',
        '.kwraarrryok.',
        '.kwrawarssok.',
        'kwrarrrrssaok',
        'kwrarrrsssaok',
        'klarrrrssyaok',
        '.koarrrssaok.',
        '.koyyaayyook.',
        '..koooooook..',
        '..kkkkkkkkk..',
        '.............',
    ],
}


def shells():
    colors = dict(k='#2a081e', w='#ffffed', l='#ffe799', o='#ff9a3c', y='#ff741e',
                  h='#ffb578', r='#fa1e28', a='#ff4435', s='#ba052e')
    for shape, pattern in INCOMING.items():
        doc = Drawing(13, 13, clip=shape, pivot=(6, 6))
        cel = doc.cel()
        cel.rows(0, 0, pattern, key=colors)
        # A white centre is legible even when the paper shader turns the
        # vector pass into dark ink. Retain the original damage silhouette.
        cel.rect(colors['w'], 5, 5, 7, 7)
        yield doc


# Energy fire has no red sectors. Keep a short stem on each shot, so white
# centres still read against the millpond, paper and pale sky. The y pivot
# marks the damage centre and the rest of the strip trails behind it.
SALVOS = {
    'pellet': (2, [
        '..l..', '.lwl.', '.lwl.', '.awa.', '.aya.', '..a..', '..s..',
    ]),
    'pulse': (2, [
        '..lll..', '.lwwwl.', 'lawwwal', 'aaawaaa', '.sa.as.',
        '..a.a..', '...a...', '...s...', '.......', '...s...',
    ]),
    'ripple': (2, [
        '...w...', '..lwl..', '.lwawl.', 'aa...aa', '...a...', '..lwl..', '.alala.',
        '.s...s.', '...a...', '...s...', '.......', '...s...',
    ]),
    'capsule': (6, [
        '....kkkkk....',
        '..kklllllkk..',
        '.klwwaaaawlk.',
        '.klwasksaalk.',
        'klwaskyksaaak',
        'klaskyyyksask',
        'klakywwwykask',
        'kaaskyyyksask',
        'kaasskyksassk',
        '.kassksksssk.',
        '.kaaaasssask.',
        '..kkasasakk..',
        '....kkkkk....',
    ]),
    'fragment': (2, [
        '..w..', '.lwl.', 'lwwwl', '.awa.', '.asa.', '.a.a.', '..a..', '..s..', '.....', '..s..',
    ]),
    'rebound': (3, [
        '...l...', '..lwl..', '.lwawl.', 'lwasawl', '.lwawl.', '..lwl..', '.a.l.a.',
        '.a.a.a.', '.s.a.s.', '...a...', '...a...', '...s...', '.......', '...s...',
    ]),
    'overdrive': (3, [
        '....y....', '..alwla..', '.alwwwla.', '.alwwwla.', 'aalwwwlaa',
        's.aywya.s', 's.aywya.s', '..al.la..', '..aa.aa..', '..as.sa..',
        '..s...s..', '..s...s..', '....a....', '....s....',
    ]),
}


def salvos():
    for name, (at, rows) in SALVOS.items():
        if name == 'pulse':
            ramp = ['d3fffa', '4cebdc', '15889e']
        elif name in ('capsule', 'fragment'):
            ramp = ['ffb5ed', 'f142c9', '8628a6']
        elif name == 'rebound':
            ramp = ['d4ff8d', '50ee6a', '15996b']
        elif name == 'overdrive':
            ramp = ['bffbff', '1accff', 'c943b7']
        else:
            ramp = ['ffecab', 'ff9a38', 'b65727']
        key = dict(w='#fffefa', k='#161431', y='#ffe45c', **dict(zip('las', ['#' + c for c in ramp])))
        width = len(rows[0])
        if any(len(row) != width for row in rows):
            raise ValueError(name)
        doc = Drawing(width, len(rows), clip=name, pivot=(width // 2, at))
        doc.cel().rows(0, 0, rows, key=key)
        yield doc


# An inner dark band separates the white hit centre from the silhouette even
# on very bright maps. The same two stamps mark the boss and its rounds.
DRIVE = {
    # A full-bleed dark texel in the same flight pass. The cockpit and all
    # emissive art are submitted after it, never affected by the exposure.
    'shade': ['k'],
    # Separate silhouettes even when the blast behind a round washes out
    # its color. Azure has a split rim, amber a four-pointed diamond.
    'azure': [
        '...kk...kk...',
        '..khhkkkhhk..',
        '.khwwhhhaahk.',
        'kkwhabbaaaakk',
        'khhabbbbbbaak',
        'khaabbwbbbaak',
        'khaabwwwbbaak',
        'khaabbwbbbaak',
        'khaabbbbbbaak',
        'kkhaaaaaaabkk',
        '.khhaaaabbhk.',
        '..khbbbbbkk..',
        '...kk...kk...',
    ],
    'amber': [
        '......k......',
        '.....kwk.....',
        '.....khk.....',
        '....kwhhk....',
        '...kwhahak...',
        '.kkhabwbbaak.',
        'kwhabwwwbbaak',
        '.khaabwbbakk.',
        '...khabbbk...',
        '....khaak....',
        '.....khk.....',
        '.....khk.....',
        '......k......',
    ],
    'crystal': [
        '....k....',
        '...kwk...',
        '..kwhak..',
        '.kwhhaak.',
        'kwhhaaabk',
        'kwhhaabbk',
        '.kwhabbk.',
        '..khbbk..',
        '...kbk...',
        '....k....',
    ],
    'port': [
        '....k....',
        '...kwk...',
        '...khk...',
        '..kwwwk..',
        '.kwhahwk.',
        '.khabahk.',
        'kwhbbbahk',
        'khwyyybak',
        'khbahabsk',
        'kakkhkkak',
        'kk.kwk.kk',
        '...kyk...',
        '....k....',
    ],
}


def drive():
    for name, rows in DRIVE.items():
        if name == 'shade':
            ramp = dict(k='#02061b')
        elif name in ('azure', 'port'):
            ramp = dict(k='#041629', w='#fcffff', h='#9cfaff', a='#00cfff', b='#1749c5',
                        s='#27314d', y='#ffae40')
        else:
            ramp = dict(k='#361533', w='#ffffed', h='#ffed8c', a='#ffae16', b='#c83b12')
        width = len(rows[0])
        if any(len(row) != width for row in rows):
            raise ValueError(name)
        doc = Drawing(width, len(rows), clip=name, pivot=(width // 2, len(rows) // 2))
        cel = doc.cel()
        cel.rows(0, 0, rows, key=ramp)
        if name in ('azure', 'amber'):
            cel.rect(ramp['w'], 5, 5, 7, 7)
        yield doc
