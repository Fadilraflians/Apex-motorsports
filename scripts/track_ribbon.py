"""Cari material "pita" aspal: material yang sendirian membentuk putaran lintasan tertutup.

Pakai: python scripts/track_ribbon.py <id> [id ...]
Untuk tiap material jalan (abu-abu), petanya ditutup celah kecilnya lalu diukur luas lubang
terbesar yang dikelilinginya (infield). Pita lintasan = material dengan infield terbesar.
"""
import sys

import numpy as np
from scipy import ndimage

from track_course import RES, Surfaces, road_masks
from track_files import FILES
from track_glb import ROOT, Track
from track_glb_raster import Grid


def ribbons(track_id, top=6):
    track = Track(ROOT / 'Track' / FILES[track_id])
    surfaces = Surfaces(track)
    low, high = surfaces.region()
    grid = Grid(low, high, RES)
    masks = road_masks(surfaces, grid)
    mats, cells = masks['pairs']
    shape = (grid.h, grid.w)
    rows = []
    for k in np.unique(mats):
        k = int(k)
        rgb = surfaces.colours[k][0]
        if rgb.max() - rgb.min() > 0.12:
            continue
        mine = cells[mats == k]
        if len(mine) * RES * RES < 8000:
            continue
        mask = np.zeros(shape[0] * shape[1], bool)
        mask[mine] = True
        mask = ndimage.binary_closing(mask.reshape(shape), structure=np.ones((3, 3)), iterations=3)
        holes = ndimage.binary_fill_holes(mask) & ~mask
        labels, n = ndimage.label(holes)
        hole = ndimage.sum(holes, labels, range(1, n + 1)).max() * RES * RES if n else 0.0
        # pita: luas aspal kecil dibanding infield yang dikelilinginya
        area = mask.sum() * RES * RES
        rows.append((hole, area, surfaces.materials[k].get('name'), np.round(rgb, 2)))
    rows.sort(key=lambda r: -r[0])
    for hole, area, name, rgb in rows[:top]:
        print(f'  {name[:34]:34} infield {hole / 1e4:8.1f} ha  aspal {area / 1e4:6.1f} ha  rgb={rgb}')
    return rows


if __name__ == '__main__':
    for track_id in [int(v) for v in sys.argv[1:]]:
        print(f'== {track_id} {FILES[track_id]}', flush=True)
        ribbons(track_id)
