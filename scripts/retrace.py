"""Perbaikan setempat data lintasan public/tracks/3d/{id}.json, ditelusuri dari foto atas model game.

POTONGAN: bagian yang garis tengahnya salah jalur. Titik (x, z, setengah lebar) diukur di antara dua garis tepi
          aspal bekas ban; garis lama di antara titik pertama dan terakhir diganti.
SEMPIT  : tepi jalan dimundurkan di kerb tinggi agar garis balap tidak menaikinya: (dari m, sampai m, sisi, m).
RATA    : cekungan pendek palsu pada lebar jalan (kotak cat di aspal terbaca sebagai tepi) dihilangkan.

Pakai: python scripts/retrace.py [id ...]     (butuh numpy, scipy; sekali saja per data baru)
       Setelah itu jalankan clamp_walls.py."""
import json
import sys

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

import refine_track_courses as refine
from fix_kinks import bend_change
from track_osm import trace_loop

POTONGAN = {
    8: [
        # T5: di luar garis putih tebal, bukan trotoar di dalamnya
        [(-464.8, 293, 5.8), (-465.4, 275, 6.5), (-465.4, 261.4, 5.7), (-458.6, 249.4, 6.4), (-446, 241.2, 7.8),
         (-430, 234.6, 7.8), (-416, 231.8, 6.7), (-395, 232.2, 6.3)],
        # T7: jalur di antara dua garis putih tebal, bukan jalur di sebelah kanannya
        [(292.2, 423.2, 7.5), (303.6, 430.2, 7.8), (316, 433.6, 6.1), (328.4, 428.4, 6.4), (343.8, 412, 4.3),
         (359.6, 390, 4.8), (377, 367, 5.8), (390.4, 344, 6.0)],
        # T11-T12: di antara dua garis putih tebal menuju Jembatan Anderson
        [(751.4, -55.2, 5.8), (734, -67.6, 5.4), (723.4, -77.4, 4.7), (721.2, -88, 5.2), (724, -96.6, 5.4),
         (728.2, -107, 5.4), (729.2, -118, 4.5), (726.4, -128, 4.6), (721.6, -140.6, 4.7), (716, -148.4, 4.4)],
        # T14 (setelah Jembatan Esplanade): di luar garis putih tebal, bukan trotoar di dalamnya
        [(160, 69.2, 6.6), (147, 68.4, 5.6), (134.4, 66.6, 6.0), (126.4, 60.6, 5.4), (121.8, 46.4, 5.9), (122, 32, 5.9),
         (122.6, 16, 5.8), (122.2, 8, 5.9), (118, -6, 6.4), (110.2, -17.8, 6.5), (100.4, -24.6, 6.6), (91, -28.6, 6.3)],
        # T18-T19: kanan kerb oranye, bukan run-off di kirinya
        [(-247.4, 43.6, 7.0), (-260, 41, 7.4), (-267.6, 30.4, 6.8), (-268.8, 20, 6.2), (-268.4, 9, 6.7),
         (-271, -6.6, 7.0), (-277.2, -19.6, 7.0), (-288, -30.4, 7.0), (-301, -36.8, 6.5), (-317.4, -38.6, 7.0)],
    ],
}
SEMPIT = {2: [(3584, 3624, 'Left', 1.4), (3700, 3740, 'Right', 1.4)]}
RATA = {1}


def splice(data, patch):
    xz = np.column_stack([data['x'], data['z']])
    n = len(xz)
    patch = np.array(patch, float)
    tree = cKDTree(xz)
    a, b = tree.query(patch[0, :2])[1], tree.query(patch[-1, :2])[1]
    assert a < b
    # kurva lewat titik ukur, dengan titik lama di kedua ujung sebagai arah masuk/keluar
    entry, leave = xz[a - 12], xz[(b + 12) % n]
    curve = trace_loop(np.vstack([entry, patch[:, :2], leave]), 2.0)
    i0 = int(np.argmin(np.linalg.norm(curve - patch[0, :2], axis=1)))
    i1 = int(np.argmin(np.linalg.norm(curve - patch[-1, :2], axis=1)))
    middle = curve[i0:i1 + 1]
    new = np.vstack([xz[:a - 9], middle, xz[b + 10:]])
    zone = np.zeros(len(new), bool)
    zone[a - 14:a - 9 + len(middle) + 5] = True
    # di zona: tetap dekat titik ukur, tetapi mulus; di luar: tidak bergerak
    from scipy.sparse import coo_matrix, diags
    from scipy.sparse.linalg import spsolve
    m = len(new)
    i = np.arange(m)
    jerk = coo_matrix((np.tile([-1.0, 3.0, -3.0, 1.0], m), (np.repeat(i, 4), ((i[:, None] + np.arange(4)) % m).ravel())), (m, m)).tocsr()
    w = np.where(zone, 0.25, 60.0)
    system = (diags(w) + 40.0 * (jerk.T @ jerk)).tocsc()
    out = np.column_stack([spsolve(system, w * new[:, k]) for k in (0, 1)])
    out[~zone] = new[~zone]
    closed = np.vstack([out, out[:1]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))])
    count = int(round(s[-1] / 2.0))
    at = np.linspace(0, s[-1], count, endpoint=False)
    final = np.column_stack([np.interp(at, s, closed[:, k]) for k in (0, 1)])
    inside = np.interp(at, s, np.r_[zone, zone[0]].astype(float)) > 0.5

    # atribut lama dibawa ke garis baru lewat titik lama terdekat dan pergeseran melintangnya
    tangent = np.roll(xz, -2, 0) - np.roll(xz, 2, 0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    normal = np.column_stack([-tangent[:, 1], tangent[:, 0]])
    near = tree.query(final)[1]
    shift = ((final - xz[near]) * normal[near]).sum(1)
    lateral = np.array(data['lateral'], float)
    rows = np.array(data['y'], float)[:, None] + np.array(data['heights'], float).reshape(n, -1) / 100
    moved = np.array([np.interp(lateral + shift[k], lateral, rows[near[k]]) for k in range(count)])
    mid = int(np.argmin(np.abs(lateral)))
    data['heights'] = ((moved - moved[:, mid:mid + 1]) * 100).ravel().tolist()
    data['y'] = moved[:, mid].tolist()
    width = np.interp(np.arange(count), *_along(final, patch))
    edge = ndimage.uniform_filter1d(inside.astype(float), 9)
    for key, sign in (('Left', 1), ('Right', -1)):
        road = np.array(data['road' + key], float)[near] + sign * shift
        data['road' + key] = np.maximum(np.where(inside, road * (1 - edge) + width * edge, road), 3.0).tolist()
        data['wall' + key] = np.maximum(np.array(data['wall' + key], float)[near] + sign * shift, 3.2).tolist()
    data['x'], data['z'] = final[:, 0].tolist(), final[:, 1].tolist()
    gap = np.linalg.norm(final[cKDTree(final).query(patch[:, :2])[1]] - patch[:, :2], axis=1)
    print(f'   potongan {a * 2}-{b * 2} m: jarak ke titik ukur maks {gap.max():.2f} m, geser maks {np.abs(shift).max():.1f} m, '
          f'patahan maks {bend_change(final)[inside].max():.1f} derajat')


def _along(final, patch):
    k = cKDTree(final).query(patch[:, :2])[1]
    order = np.argsort(k)
    return k[order], patch[order, 2]


def fix(track_id):
    path = refine.ROOT / f'{track_id}.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    for patch in POTONGAN.get(track_id, ()):
        splice(data, patch)
    for start, end, side, amount in SEMPIT.get(track_id, ()):
        road = np.array(data['road' + side], float)
        k = np.arange(len(road)) * 2.0
        ramp = np.clip(np.minimum(k - start + 16, end + 16 - k) / 16, 0, 1)
        data['road' + side] = np.maximum(road - amount * ramp, 3.0).tolist()
    if track_id in RATA:
        line = ndimage.gaussian_filter1d(np.column_stack([data['x'], data['z']]), 4, axis=0, mode='wrap')
        step = np.gradient(line, axis=0)
        heading = np.unwrap(np.arctan2(step[:, 1], step[:, 0]))
        bend = ndimage.maximum_filter1d(np.abs(np.gradient(heading)) / 2.0, 21, mode='wrap')
        straight = ndimage.gaussian_filter1d((bend < 1 / 160).astype(float), 5, mode='wrap')
        for side in ('Left', 'Right'):
            road = np.array(data['road' + side], float)
            wall = np.array(data['wall' + side], float)
            filled = ndimage.gaussian_filter1d(ndimage.grey_closing(road, 25, mode='wrap'), 3, mode='wrap')
            filled = road + (np.maximum(filled, road) - road) * straight
            data['road' + side] = np.minimum(np.maximum(filled, 3.0), wall - 1.2).tolist()
    path.write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8', newline='')
    refine.straighten = lambda points, taper=15: (points, np.zeros(len(points)))
    refine.refine(track_id)


if __name__ == '__main__':
    for track in [int(a) for a in sys.argv[1:]] or sorted({*POTONGAN, *SEMPIT, *RATA}):
        fix(track)
