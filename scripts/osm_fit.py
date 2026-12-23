"""Cari transformasi OSM -> model sekali, untuk ditulis ke TRACK_SPECS[id]['osm']['transform'].

Pakai: python scripts/osm_fit.py ID START_WAY [material,...|auto]
       auto = semua permukaan jenis jalan; setelah selaras dicetak material di bawah garis (aspal) dan di tepinya (kerb).
Garis OSM diselaraskan (ICP: putar, skala, geser) ke sel aspal material lintasan di model.
Juga mencetak daftar material yang mirip kerb (untuk 'kerbs') dan menggambar
scripts/.cache/osmfit{id}.png untuk diperiksa.
"""
import sys
import time

import numpy as np

from build_track_models import TRACK_SPECS
from track_cache import CACHE, draw_map
from track_course import RES, Surfaces, material_mask, resample, road_masks
from track_files import FILES
from track_glb import ROOT, Track
from track_glb_raster import Grid
from track_osm import _similarity, align, apply_transform, osm_loop, to_metres


def main():
    track_id, start_way = int(sys.argv[1]), int(sys.argv[2])
    spec = TRACK_SPECS[track_id]
    mats = sys.argv[3].split(',') if len(sys.argv) > 3 else list(spec['materials'])
    auto = mats == ['auto']
    t0 = time.time()
    track = Track(ROOT / 'Track' / FILES[track_id])
    surfaces = Surfaces(track)
    low, high = surfaces.region()
    grid = Grid(low, high, RES)
    masks = road_masks(surfaces, grid)
    names = [m.get('name') for m in track.materials]
    a, b, c, m = track.triangles()
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
    print(f'model dimuat ({time.time() - t0:.0f} dtk). Material kerb/putih (kind, luas m2):')
    for i, name in enumerate(names):
        if surfaces.kinds[i] in (Surfaces.KERB, Surfaces.WHITE):
            print(f'   {name!r:40} kind={surfaces.kinds[i]} luas={area[m == i].sum():.0f}')
    if auto:
        mats = [n for i, n in enumerate(names) if surfaces.kinds[i] == Surfaces.ROAD]
    road = material_mask(masks, masks['road'].shape, [names.index(n) for n in mats if n in names])
    j, i = np.nonzero(road)
    cells = np.column_stack([grid.x0 + (i + 0.5) * RES, grid.z0 + (j + 0.5) * RES])
    cells = cells[::max(1, len(cells) // 80000)]
    latlon, _ = osm_loop(track_id, start_way, spec.get('osm', {}).get('avoid', ('pit', 'moto', 'kart')))
    xy = resample(to_metres(latlon), 2.0)
    pts, err, info = align(xy, cells, trim=0.9)
    print('selaras: simpangan rata-rata', round(err, 2), 'm', info)
    if info['mirror']:
        raise SystemExit('model tercermin terhadap OSM: belum didukung')
    rot, k, t = _similarity(xy * np.array([1.0, -1.0]), pts)
    angle = float(np.degrees(np.arctan2(rot[1, 0], rot[0, 0])))
    transform = (round(angle, 4), round(float(k), 5), round(float(t[0]), 2), round(float(t[1]), 2))
    check = apply_transform(xy, transform)
    print('transform:', transform, ' cek ulang selisih', float(np.abs(check - pts).max()))
    from scipy.spatial import cKDTree
    dist = cKDTree(cells).query(check)[0]
    print(f'jarak titik OSM ke aspal: median {np.median(dist):.2f} m, p95 {np.percentile(dist, 95):.2f} m, maks {dist.max():.1f} m')
    draw_map(track_id, grid, masks, path=check, out=CACHE / f'osmfit{track_id}.png')
    if auto:
        report_materials(check, grid, masks, names, surfaces)


def report_materials(xz, grid, masks, names, surfaces):
    """Material yang paling sering tepat di bawah garis (aspal lintasan) dan 4-12 m ke samping (kerb/tepi)."""
    from collections import Counter
    tangent = np.roll(xz, -1, 0) - np.roll(xz, 1, 0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    normal = np.column_stack([-tangent[:, 1], tangent[:, 0]])
    mats, cells = masks['pairs']
    present = {}
    for m_, c_ in zip(mats, cells):
        present.setdefault(int(c_), []).append(int(m_))

    def count(offsets):
        tally = Counter()
        for d in offsets:
            p = xz + normal * d
            i = ((p[:, 0] - grid.x0) / grid.res).astype(int)
            j = ((p[:, 1] - grid.z0) / grid.res).astype(int)
            for cell in j * grid.w + i:
                tally.update(set(present.get(int(cell), ())))
        return tally
    under = count((-2, 0, 2))
    total = len(xz) * 3
    print('material di bawah garis (bagian titik):')
    for m_, n in under.most_common(12):
        print(f'   {names[m_]!r:34} kind={surfaces.kinds[m_]} {n / total:.0%}')
    side = count(np.r_[-12:-4:1.0, 4:12:1.0])
    print('material kerb/putih di tepi:')
    for m_, n in side.most_common(40):
        if surfaces.kinds[m_] in (Surfaces.KERB, Surfaces.WHITE):
            print(f'   {names[m_]!r:34} kind={surfaces.kinds[m_]} {n / (len(xz) * 16):.1%}')


if __name__ == '__main__':
    main()
