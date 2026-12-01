"""Material aspal lintasan = material yang hadir di sepanjang garis balap panduan.

Pakai: python scripts/track_materials.py <id> [panduan.json]
Panduan default: public/tracks/3d/<id>.json (garis lama, cukup mengikuti sirkuit secara kasar).
Mencetak tiap material jalan: persentase titik garis yang dilaluinya (dalam radius 4 m).
"""
import json
import sys

import numpy as np
from scipy import ndimage

from track_course import RES, Surfaces, road_masks
from track_files import FILES
from track_glb import ROOT, Track
from track_glb_raster import Grid


def coverage(track_id, guide_path=None, radius=4.0, surfaces=None):
    track = Track(ROOT / 'Track' / FILES[track_id])
    surfaces = surfaces or Surfaces(track)
    low, high = surfaces.region()
    grid = Grid(low, high, RES)
    masks = road_masks(surfaces, grid)
    guide = json.loads(open(guide_path or ROOT / 'public' / 'tracks' / '3d' / f'{track_id}.json', encoding='utf-8').read())
    xz = np.column_stack([guide['x'], guide['z']])
    i, j, ok = grid.cell(xz[:, 0], xz[:, 1])
    mats, cells = masks['pairs']
    shape = (grid.h, grid.w)
    rows = []
    for k in np.unique(mats):
        mask = np.zeros(shape[0] * shape[1], bool)
        mask[cells[mats == k]] = True
        mask = mask.reshape(shape)
        near = ndimage.binary_dilation(mask, iterations=int(round(radius / RES)))
        hit = np.zeros(len(xz), bool)
        hit[ok] = near[j[ok], i[ok]]
        if hit.mean() < 0.03:
            continue
        rgb = surfaces.colours[int(k)][0]
        rows.append((hit.mean(), int(k), surfaces.materials[int(k)].get('name'), rgb, int(mask.sum()), hit))
    rows.sort(key=lambda r: -r[0])
    return rows, xz


if __name__ == '__main__':
    track_id = int(sys.argv[1])
    rows, xz = coverage(track_id, sys.argv[2] if len(sys.argv) > 2 else None)
    union = np.zeros(len(xz), bool)
    for share, k, name, rgb, cells, hit in rows[:25]:
        union |= hit
        kind = 'abu' if rgb.max() - rgb.min() < 0.1 else 'warna'
        print(f'{share:6.1%}  {name[:32]:32} rgb={np.round(rgb, 2)} {kind:5} sel={cells:7}  gabungan={union.mean():6.1%}')
