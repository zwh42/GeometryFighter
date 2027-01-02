"""Offline Wet Pixels authoring step. The Node builder reads only the checked-in plates."""
import argparse
from base64 import b64encode
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import zlib

from PIL import Image
from wet_pixels.export import export

from armory import armory, drive, salvos, shells
from dock import deck, dock, tender
from insignia import badges
from splash import splash
from landscape import skies
from orbit import horizons
from marks import lighthouse, doodle
from pyro import pyro
from yard import circuit, lock, spire, stanchion

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'art'
PLATES = ART / 'pixel' / 'plates.json'


def publish(path, data, check):
    if check:
        if not path.exists() or path.read_bytes() != data:
            raise ValueError(f'Rebake {path.relative_to(ROOT)}')
    else:
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(data)


def plates(folder, check):
    drawings = [*armory(), *shells(), *drive(), *salvos(), *pyro(), *badges(), dock(), deck(), tender(), splash(), *horizons(),
                circuit(), lock(), spire(), stanchion(), lighthouse(), doodle()]
    export(drawings, folder, godot=False)
    clips = json.loads((folder / 'actor.json').read_text('utf8'))['clips']
    result = {}
    for doc in drawings:
        clip = clips[doc.clip]
        frames = clip['frames']
        if tuple(clip['pivot']) != doc.pivot or clip['duration_ms'] != doc.duration:
            raise ValueError(f'Unregistered clip: {doc.clip}')
        # Store the native, north-facing cells in index order. Compression is
        # for the build input only. The game uses its existing single texture.
        cells = bytearray()
        with Image.open(folder / clip['sheets']['paint']) as page:
            for index, frame in enumerate(frames):
                x, y, w, h = frame['rect']
                frame_image = page.crop((x, y, x+w, y+h))
                if (frame_image.tobytes() != doc.flatten(index).tobytes() or
                        frame['at_ms'] != index * frame['ms'] or
                        frame['ms'] != doc.frames[index].ms):
                    raise ValueError(f'Invalid sheet: {doc.clip}[{index}]')
                rgba = frame_image.tobytes()
                for at in range(0, len(rgba), 4):
                    r, g, b, a = rgba[at:at+4]
                    if a not in (0, 255) or bool(a) != bool(r or g or b):
                        raise ValueError(f'{doc.clip}: reserve zero for transparent pixels')
                    cells.extend((r, g, b))
        result[doc.clip] = dict(w=doc.width, h=doc.height, pivot=clip['pivot'],
                                count=doc.count, ms=frames[0]['ms'] if doc.loop else 0,
                                rgb=b64encode(zlib.compress(cells, 9)).decode('ascii'))
    data = (json.dumps(result, indent=2) + '\n').encode('ascii')
    publish(PLATES, data, check)
    print(f'{len(result)} plates · {sum(d.count for d in drawings)} cells · {len(data)} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='validate without writing to art/')
    parser.add_argument('--proof', type=Path, help='keep an independent Wet Pixels sheet export in a new directory')
    args = parser.parse_args()
    with TemporaryDirectory() as tmp:
        plates(args.proof or Path(tmp) / 'sheets', args.check)
        total = 0
        for name, png in skies(ART / 'skies'):
            publish(ART / 'skies' / (name + '.png'), png, args.check)
            total += len(png)
        print(f'Indexed landscapes · {total} bytes')
