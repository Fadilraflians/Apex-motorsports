"""Hilangkan patahan pada garis tengah public/tracks/3d/{id}.json tanpa mengubah bagian lain.

Patahan = arah garis berubah > 6 derajat antar langkah 2 m (sambungan dua cara penelusuran). Di sekitarnya garis
diganti kurva halus antara bagian yang baik; lebar jalan diinterpolasi, tinggi diambil ulang dari model
(refine_track_courses.py). Setelah itu jalankan clamp_walls.py untuk batas dinding.

Pakai: python scripts/fix_kinks.py [id ...]     (butuh numpy, scipy)"""
import json
import sys

import numpy as np
from scipy import ndimage
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree

import refine_track_courses as refine

LIMIT = 6.0    # derajat per 2 m
AROUND = 6     # titik (2 m) di kedua sisi patahan yang ikut dibentuk ulang


def bend_change(xz):
    step = np.roll(xz, -1, 0) - xz
    heading = np.arctan2(step[:, 1], step[:, 0])
    bend = (np.diff(np.r_[heading, heading[0]]) + np.pi) % (2 * np.pi) - np.pi
    return np.degrees(np.abs(bend - np.roll(bend, 1)))


def smooth(xz, bad, lam):
    n = len(xz)
    i = np.arange(n)
    jerk = coo_matrix((np.tile([-1.0, 3.0, -3.0, 1.0], n), (np.repeat(i, 4), ((i[:, None] + np.arange(4)) % n).ravel())), (n, n)).tocsr()
    # titik baik ditahan di tempatnya, titik patah hanya ditarik lemah
    w = np.where(bad, 0.004, 40.0)
    a = (diags(w) + lam * (jerk.T @ jerk)).tocsc()
    return np.column_stack([spsolve(a, w * xz[:, k]) for k in (0, 1)])


def fix(track_id):
    path = refine.ROOT / f'{track_id}.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    xz = np.column_stack([data['x'], data['z']])
    before = bend_change(xz)
    if before.max() <= LIMIT:
        print(f'{track_id}: tidak ada patahan (maks {before.max():.1f} derajat)')
        return
    bad = ndimage.binary_dilation(before > LIMIT, iterations=AROUND)
    if bad[0] or bad[-1]:
        raise SystemExit('patahan tepat di garis start: perbaiki manual')
    new, zone = xz.copy(), bad.copy()
    for _ in range(6):
        new = smooth(xz, zone, 30.0)
        new[~zone] = xz[~zone]
        left = bend_change(new) > LIMIT * 0.6
        if not left.any():
            break
        zone = ndimage.binary_dilation(zone | left, iterations=3)
    # jarak antar titik kembali 2 m; atribut diinterpolasi menurut jarak tempuh garis baru
    closed = np.vstack([new, new[:1]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))])
    n = int(round(s[-1] / 2.0))
    at = np.linspace(0, s[-1], n, endpoint=False)
    good = np.nonzero(~zone)[0]

    def carry(values):
        v = np.interp(np.arange(len(xz)), good, np.asarray(values, float)[good])
        return np.interp(at, s, np.r_[v, v[0]])

    out = np.column_stack([np.interp(at, s, closed[:, 0]), np.interp(at, s, closed[:, 1])])
    move = cKDTree(xz).query(out)[0].max()
    profile = np.array(data['heights'], float).reshape(len(xz), -1)
    data['x'], data['z'] = out[:, 0].tolist(), out[:, 1].tolist()
    data['heights'] = np.column_stack([carry(profile[:, k]) for k in range(profile.shape[1])]).ravel().tolist()
    data['y'] = carry(data['y']).tolist()
    for key in ('roadLeft', 'roadRight', 'wallLeft', 'wallRight'):
        data[key] = carry(data[key]).tolist()
    path.write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8', newline='')
    refine.straighten = lambda points, taper=15: (points, np.zeros(len(points)))
    refine.refine(track_id)
    after = bend_change(out)
    print(f'{track_id}: patahan maks {before.max():.1f} -> {after.max():.1f} derajat per 2 m, {zone.mean():.1%} garis dibentuk ulang, '
          f'geser maks {move:.2f} m, panjang {s[-1]:.0f} m')


if __name__ == '__main__':
    for track in [int(a) for a in sys.argv[1:]] or range(1, 11):
        fix(track)
