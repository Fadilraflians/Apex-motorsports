"""Cari struktur yang melintang di atas lintasan (gantry start, jembatan, papan iklan).

Pakai: python scripts/track_start.py <id>
Mencetak tiap struktur: indeks garis, tinggi, lebar cakupan melintang, dan material,
untuk menentukan garis start (gantry lampu start) secara manual di build_track_models.py.
"""
import json
import sys
from collections import Counter

import numpy as np
from scipy.spatial import cKDTree

from track_files import FILES
from track_glb import ROOT, Track


def overhead(track_id):
    track = Track(ROOT / 'Track' / FILES[track_id])
    names = [m.get('name') for m in track.materials]
    a, b, c, m = track.triangles()
    centre = (a + b + c) / 3
    data = json.loads((ROOT / 'public' / 'tracks' / '3d' / f'{track_id}.json').read_text(encoding='utf-8'))
    x, z, y = (np.array(data[k]) for k in ('x', 'z', 'y'))
    tx = np.roll(x, -2) - np.roll(x, 2)
    tz = np.roll(z, -2) - np.roll(z, 2)
    length = np.hypot(tx, tz)
    tx, tz = tx / length, tz / length
    dist, index = cKDTree(np.column_stack([x, z])).query(centre[:, [0, 2]], distance_upper_bound=14)
    ok = np.isfinite(dist)
    i = index[ok]
    lateral = -(centre[ok, 0] - x[i]) * tz[i] + (centre[ok, 2] - z[i]) * tx[i]
    height = centre[ok, 1] - y[i]
    sel = (height > 4) & (height < 14)
    rows = []
    for k in np.unique(i[sel]):
        group = sel & (i == k)
        lat = lateral[group]
        rows.append((int(k), float(lat.min()), float(lat.max()), float(height[group].min()), int(group.sum()),
                     Counter(names[q] for q in m[ok][group]).most_common(3)))
    # gabungkan indeks bersebelahan
    merged = []
    for row in rows:
        if merged and row[0] - merged[-1][0][-1] <= 3:
            merged[-1][0].append(row[0])
            merged[-1][1].append(row)
        else:
            merged.append(([row[0]], [row]))
    for indices, group in merged:
        lo = min(r[1] for r in group)
        hi = max(r[2] for r in group)
        count = sum(r[4] for r in group)
        mats = Counter()
        for r in group:
            for name, n in r[5]:
                mats[name] += n
        if count < 30:
            continue
        span = 'MELINTANG' if lo < -(data['roadLeft'][indices[0]] - 1) and hi > data['roadRight'][indices[0]] - 1 else ''
        print(f'idx {indices[0]:5}-{indices[-1]:5} ({x[indices[0]]:7.1f},{z[indices[0]]:7.1f}) lat {lo:6.1f}..{hi:5.1f} '
              f'h>{min(r[3] for r in group):4.1f} tris {count:5} {span:9} {mats.most_common(3)}')


if __name__ == '__main__':
    overhead(int(sys.argv[1]))
