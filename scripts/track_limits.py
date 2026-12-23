"""Batas lintasan per titik dari model 3D: tembok/pagar sebenarnya dan tepi aspal.

Dipakai build_track_models.py setelah garis tengah selesai, dan bisa dijalankan sendiri untuk memeriksa
public/tracks/3d/{id}.json:  python scripts/track_limits.py 2 8      (cek)
                             python scripts/track_limits.py 2 --tulis   (perbaiki JSON)

Tembok: semua permukaan tegak (beton, pagar kawat, rel, ban) yang menyentuh rentang tinggi bodi mobil
(0,25-1,3 m di atas jalan SETEMPAT) dirasterkan 0,25 m, lalu dicari sepanjang garis normal tiap titik
(bukan "titik garis terdekat"): pembatas di antara dua ruas sejajar tetap menjadi tembok bagi keduanya.
Pohon, rumput, dan bekas ban (material transparan bertekstur hijau/tipis) bukan tembok.

Tepi aspal: raster warna dari atas (public/tracks/3d/{id}-top.npz, dibuat debug viewer lewat
scripts/track_topview.mjs) - abu-abu = aspal, kerb dan garis putih boleh dilalui, hijau/pasir/run-off
terang = di luar lintasan."""
import json
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from track_glb import Track  # noqa: E402
from track_glb_raster import sample_triangles  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RES = 0.25
STEP = 0.25


def normals(xz):
    t = np.roll(xz, -2, 0) - np.roll(xz, 2, 0)
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    # kanan = lane positif di game: (-tz, tx)
    return np.column_stack([-t[:, 1], t[:, 0]])


class Raster:
    def __init__(self, xz, reach, res=RES):
        self.res = res
        self.x0, self.z0 = xz.min(0) - reach - 2
        x1, z1 = xz.max(0) + reach + 2
        self.w = int((x1 - self.x0) / res) + 1
        self.h = int((z1 - self.z0) / res) + 1

    def cells(self, x, z):
        i = np.floor((x - self.x0) / self.res).astype(np.int64)
        j = np.floor((z - self.z0) / self.res).astype(np.int64)
        ok = (i >= 0) & (i < self.w) & (j >= 0) & (j < self.h)
        return i, j, ok

    def profile(self, grid, xz, normal, offs):
        """Nilai raster di sepanjang normal tiap titik: (n, len(offs))."""
        out = np.zeros((len(xz), len(offs)), grid.dtype)
        for s in range(0, len(xz), 512):
            p = xz[s:s + 512, None, :] + normal[s:s + 512, None, :] * offs[None, :, None]
            i, j, ok = self.cells(p[..., 0], p[..., 1])
            v = np.zeros(p.shape[:2], grid.dtype)
            v[ok] = grid[j[ok], i[ok]]
            out[s:s + 512] = v
        return out


def not_walls(track):
    """Material transparan yang bukan pembatas: pohon, rumput, semak, bekas ban, bayangan (tekstur hijau
    atau hampir kosong). Pagar kawat/rel tetap tembok."""
    skip = set()
    for index, material in enumerate(track.materials):
        if material.get('alphaMode') not in ('BLEND', 'MASK'):
            continue
        texture = material.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if texture is None:
            skip.add(index)
            continue
        entry = track.document['textures'][texture['index']]
        source = entry.get('source')
        if source is None:
            source = next(iter(entry.get('extensions', {}).values()), {}).get('source')
        if source is None:
            continue
        rgba = np.asarray(track.open_image(source).convert('RGBA').resize((64, 64)), np.float64) / 255
        solid = rgba[..., 3] > 0.5
        if solid.mean() < 0.02:
            skip.add(index)
            continue
        r, g, b = (rgba[..., k][solid] for k in range(3))
        green = np.mean((g > r * 1.08) & (g > b * 1.08))
        # pagar/rel: garis tipis kelabu, isi sedikit; pohon/rumput: dominan hijau
        if green > 0.35:
            skip.add(index)
    return skip


def wall_raster(track, xz, height, reach=35.0, low=0.25, high=1.3, extra_skip=()):
    a, b, c, m = track.triangles()
    skip = not_walls(track) | set(extra_skip)
    nrm = np.cross(b - a, c - a)
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
    keep = (np.abs(nrm[:, 1]) < 0.5) & ~np.isin(m, list(skip))
    a, b, c = a[keep], b[keep], c[keep]
    del m, nrm
    line = cKDTree(xz)
    centroid = (a + b + c)[:, [0, 2]] / 3
    size = np.maximum.reduce([np.linalg.norm(q[:, [0, 2]] - centroid, axis=1) for q in (a, b, c)])
    near = line.query(centroid, distance_upper_bound=reach + 2 + size.max())[0] < reach + 2 + size
    # segitiga yang seluruhnya jauh di atas/bawah jalan setempat tidak perlu disampel
    _, k = line.query(centroid)
    lo = np.minimum.reduce([a[:, 1], b[:, 1], c[:, 1]])
    hi = np.maximum.reduce([a[:, 1], b[:, 1], c[:, 1]])
    near &= (lo < height[k] + high + 8) & (hi > height[k] + low - 8)
    a, b, c, h = a[near], b[near], c[near], height[k[near]]
    grid = Raster(xz, reach)
    walls = np.zeros((grid.h, grid.w), bool)
    # Potongan tiap segitiga dengan bidang datar setinggi bodi mobil -> segmen garis di XZ.
    for level in np.linspace(low + 0.15, high - 0.2, 3):
        y = h + level
        hits = []
        for p, q in ((a, b), (b, c), (c, a)):
            dy = q[:, 1] - p[:, 1]
            t = (y - p[:, 1]) / np.where(np.abs(dy) < 1e-9, np.nan, dy)
            valid = (t >= 0) & (t <= 1)
            point = p[:, [0, 2]] + (q - p)[:, [0, 2]] * np.nan_to_num(t)[:, None]
            hits.append((valid, point))
        valid = np.stack([v for v, _ in hits], 1)
        points = np.stack([pt for _, pt in hits], 1)
        two = valid.sum(1) >= 2
        order = np.argsort(~valid[two], axis=1, kind='stable')[:, :2]
        ends = np.take_along_axis(points[two], order[..., None], 1)
        p0, p1 = ends[:, 0], ends[:, 1]
        length = np.linalg.norm(p1 - p0, axis=1)
        count = np.clip(np.ceil(length / (RES * 0.5)), 1, 4000).astype(np.int64)
        for s in range(0, len(p0), 100_000):
            cnt = count[s:s + 100_000]
            owner = np.repeat(np.arange(len(cnt)), cnt + 1)
            start = np.repeat(np.cumsum(cnt + 1) - (cnt + 1), cnt + 1)
            u = (np.arange(len(owner)) - start) / np.repeat(cnt, cnt + 1)
            pts = p0[s:s + 100_000][owner] + (p1 - p0)[s:s + 100_000][owner] * u[:, None]
            i, j, ok = grid.cells(pts[:, 0], pts[:, 1])
            walls[j[ok], i[ok]] = True
    return grid, ndimage.binary_dilation(walls, iterations=1)


def first_hit(profile, offs):
    """Jarak sel pertama yang kena dari tengah ke luar; reach bila tidak ada."""
    hit = profile.astype(bool)
    any_hit = hit.any(1)
    first = np.argmax(hit, 1)
    return np.where(any_hit, offs[first], offs[-1])


def wall_limits(track, data, reach=35.0, extra_skip=()):
    xz = np.column_stack([data['x'], data['z']])
    height = np.asarray(data['y'], float)
    normal = normals(xz)
    grid, walls = wall_raster(track, xz, height, reach, extra_skip=extra_skip)
    offs = np.arange(0, reach + 1e-6, STEP)
    right = first_hit(grid.profile(walls, xz, normal, offs), offs)
    left = first_hit(grid.profile(walls, xz, -normal, offs), offs)
    return left, right, (grid, walls)


TILE = 80.0
TILE_RES = 0.2


def tile_list(data, reach=40.0):
    """Ubin persegi TILE m yang menutupi koridor lintasan (+reach), dengan tinggi potong di atas jalan setempat."""
    xz = np.column_stack([data['x'], data['z']])
    y = np.asarray(data['y'], float)
    lo = np.floor((xz.min(0) - reach) / TILE) * TILE
    hi = np.ceil((xz.max(0) + reach) / TILE) * TILE
    tree = cKDTree(xz)
    tiles = []
    px = int(round(TILE / TILE_RES))
    for x0 in np.arange(lo[0], hi[0], TILE):
        for z0 in np.arange(lo[1], hi[1], TILE):
            centre = (x0 + TILE / 2, z0 + TILE / 2)
            near = tree.query_ball_point(centre, TILE / 2 * 1.42 + reach)
            if not near:
                continue
            tiles.append(dict(x0=float(x0), z0=float(z0), x1=float(x0 + TILE), z1=float(z0 + TILE), w=px, h=px,
                              clip=float(y[near].max() + 2.5)))
    return tiles


# Kelas permukaan dari warna asli (tanpa cahaya)
NONE, ASPHALT, WHITE, KERB, GRASS, OTHER = 0, 1, 2, 3, 4, 5


def classify(rgb):
    """rgb float 0..1 (h, w, 3) -> kelas. Pakai kroma absolut (maks-min): aspal gelap yang sedikit hangat
    (Marina Bay) tetap aspal, rumput (kroma >= ~0,1 di semua sirkuit) tidak."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    lum = rgb.mean(-1)
    chroma = mx - mn
    out = np.full(rgb.shape[:2], OTHER, np.uint8)
    out[(chroma < 0.065) & (lum < 0.64)] = ASPHALT
    out[(chroma < 0.09) & (lum >= 0.64)] = WHITE
    out[(r > g + 0.12) & (r > b + 0.12)] = KERB
    out[(g >= r * 0.95) & (g > b * 1.05) & (chroma >= 0.065) & (lum < 0.62)] = GRASS
    out[(r > 0.97) & (g < 0.03) & (b > 0.97)] = NONE
    return out


def surface_raster(data, folder, island=30.0):
    """Gabungkan ubin PNG (track_topview.mjs) menjadi raster kelas permukaan."""
    from PIL import Image
    xz = np.column_stack([data['x'], data['z']])
    grid = Raster(xz, 45.0, TILE_RES)
    classes = np.zeros((grid.h, grid.w), np.uint8)
    tiles = json.loads((Path(folder) / 'tiles.json').read_text())
    for k, t in enumerate(tiles):
        rgb = np.asarray(Image.open(Path(folder) / f'{k}.png').convert('RGB'), np.float32) / 255
        c = classify(rgb)
        i0 = int(round((t['x0'] - grid.x0) / grid.res))
        j0 = int(round((t['z0'] - grid.z0) / grid.res))
        ci0, cj0 = max(0, -i0), max(0, -j0)
        ci1, cj1 = min(c.shape[1], grid.w - i0), min(c.shape[0], grid.h - j0)
        if ci1 <= ci0 or cj1 <= cj0:
            continue
        classes[j0 + cj0:j0 + cj1, i0 + ci0:i0 + ci1] = c[cj0:cj1, ci0:ci1]
    # pulau kecil bukan-aspal yang dikelilingi aspal (atap kubus/properti di kotak grid, logo, noda) = aspal
    other = ~np.isin(classes, (ASPHALT, WHITE, KERB))
    label, count = ndimage.label(other)
    size = np.bincount(label.ravel())
    small = size < island / (TILE_RES * TILE_RES)
    small[0] = False
    classes[small[label]] = ASPHALT
    del label
    return grid, classes


def _bands(row, white, offs, white_runoff):
    """Interval pita yang bisa dilalui (m) pada satu profil melintang; cat putih lebar di ujung pita dipotong."""
    edges = np.flatnonzero(np.diff(np.r_[0, row.astype(np.int8), 0])).reshape(-1, 2)
    lim = int(white_runoff / TILE_RES)
    out = []
    for a, b in edges:
        w = 0
        while b - 1 - w > a and white[b - 1 - w]:
            w += 1
        if w > lim:
            b -= w - 2
        w = 0
        while a + w < b - 1 and white[a + w]:
            w += 1
        if w > lim:
            a += w - 2
        if (b - a) * TILE_RES >= 1.0:
            out.append((offs[a], offs[b - 1]))
    return out


def asphalt_limits(grid, classes, xz, prior_left, prior_right, reach=30.0, white_runoff=2.0, margin=2.0):
    """Tepi kiri/kanan pita aspal (+kerb, +garis putih) lintasan.

    Pita yang dipakai adalah yang paling tumpang-tindih dengan koridor acuan (data lama dari OSM); tepinya tidak
    boleh melewati koridor acuan lebih dari `margin` m (mulut pit lane / jalan samping yang menyatu).
    Hasil: left, right (m dari garis tengah; negatif = tepi itu sudah di seberang garis tengah) dan
    shift (m ke kanan agar garis tengah di tengah pita; 0 bila garis tengah sudah >1 m di dalam aspal)."""
    normal = normals(xz)
    offs = np.arange(-reach, reach + 1e-6, TILE_RES)
    prof = grid.profile(classes, xz, normal, offs)
    drive = np.isin(prof, (ASPHALT, WHITE, KERB))
    # celah sangat kecil (marka berwarna, sambungan ubin) tidak memutus pita
    drive = ndimage.binary_closing(drive, structure=np.ones((1, 3), bool)) | drive
    white = prof == WHITE
    n = len(xz)
    left = np.full(n, np.nan)
    right = np.full(n, np.nan)
    for k in range(n):
        lo_p, hi_p = -prior_left[k], prior_right[k]
        best, score = None, 0.0
        for a, b in _bands(drive[k], white[k], offs, white_runoff):
            ov = min(b, hi_p) - max(a, lo_p)
            if ov > score:
                best, score = (a, b), ov
        if best is None:
            continue
        a, b = best
        lo, hi = max(a, lo_p - margin), min(b, hi_p + margin)
        need = min(b - a, hi_p - lo_p)
        if hi - lo < need:
            # koridor acuan meleset dari aspal: pakai jendela selebar koridor itu, di dalam pita, sedekat mungkin
            if hi >= b - 1e-6:
                lo = max(a, hi - need)
            else:
                hi = min(b, lo + need)
        left[k], right[k] = -lo, hi
    idx = np.arange(n)
    ok = np.isfinite(left)
    left = np.interp(idx, idx[ok], left[ok], period=n)
    right = np.interp(idx, idx[ok], right[ok], period=n)
    # penyempitan sesaat (satu-dua titik, mis. marka berwarna melintang) tidak dipakai
    left = np.maximum(left, ndimage.median_filter(left, 5, mode='wrap'))
    right = np.maximum(right, ndimage.median_filter(right, 5, mode='wrap'))
    shift = np.where(np.minimum(left, right) < 1.0, (right - left) / 2, 0.0)
    return left, right, shift


def load(track_id):
    path = ROOT / 'public/tracks/3d' / f'{track_id}.json'
    return path, json.loads(path.read_text(encoding='utf-8'))


def runs(mask, min_len=2):
    idx = np.flatnonzero(mask)
    if not len(idx):
        return []
    parts = np.split(idx, np.flatnonzero(np.diff(idx) > 1) + 1)
    return [(int(p[0]), int(p[-1])) for p in parts if len(p) >= min_len]


def shift_centre(data, shift):
    """Geser garis tengah ke samping (m, + = kanan) dan sesuaikan tinggi tengah serta profil melintang."""
    lateral = np.asarray(data['lateral'], float)
    y = np.asarray(data['y'], float)
    rel = np.asarray(data['heights'], float).reshape(len(y), len(lateral)) / 100
    xz = np.column_stack([data['x'], data['z']])
    xz = xz + normals(xz) * shift[:, None]
    new_y = y.copy()
    new_rel = rel.copy()
    for k in np.flatnonzero(np.abs(shift) > 1e-3):
        absolute = y[k] + rel[k]
        new_y[k] = np.interp(shift[k], lateral, absolute)
        new_rel[k] = np.interp(lateral + shift[k], lateral, absolute) - new_y[k]
    data['x'] = np.round(xz[:, 0], 2).tolist()
    data['z'] = np.round(xz[:, 1], 2).tolist()
    data['y'] = np.round(new_y, 2).tolist()
    data['heights'] = np.round(new_rel * 100).astype(int).reshape(-1).tolist()


def smooth_limit(values, opening, low, high, lone=1):
    """Batas per titik: lubang diisi, objek dekat yang terpencil dan pendek (<= 2*lone titik, mis. kubus di
    kotak grid, tiang) diabaikan, tonjolan keluar yang pendek (mulut jalan samping, celah pembatas) dibuang,
    lalu dihaluskan tanpa pernah melebar melewati nilai (yang sudah dibersihkan)."""
    n = len(values)
    idx = np.arange(n)
    ok = np.isfinite(values)
    v = np.interp(idx, idx[ok], values[ok], period=n) if ok.any() else np.full(n, high)
    if lone:
        v = ndimage.grey_closing(v, size=2 * lone + 1, mode='wrap')
    v = ndimage.grey_opening(v, size=opening, mode='wrap')
    v = np.minimum(v, ndimage.gaussian_filter1d(ndimage.minimum_filter1d(v, 3, mode='wrap'), 1.5, mode='wrap'))
    return np.clip(v, low, high)


def fix(track_id, track, folder, write=False, lone=2):
    path, data = load(track_id)
    xz = np.column_stack([data['x'], data['z']])
    grid, classes = surface_raster(data, folder)
    pl, pr = np.asarray(data['roadLeft'], float), np.asarray(data['roadRight'], float)
    al, ar, shift = asphalt_limits(grid, classes, xz, pl, pr)
    moved = shift.copy()
    if np.any(moved != 0):
        # hanya bagian yang benar-benar di luar aspal yang digeser, dengan peralihan halus
        weight = ndimage.gaussian_filter1d((moved != 0).astype(float), 4, mode='wrap')
        moved = ndimage.gaussian_filter1d(moved, 4, mode='wrap') / np.maximum(weight, 1e-6) * np.minimum(1, weight * 2)
        shift_centre(data, moved)
        xz = np.column_stack([data['x'], data['z']])
        al, ar, shift = asphalt_limits(grid, classes, xz, pl + moved, pr - moved)
        print(f'  garis tengah digeser ke aspal: maks {np.abs(moved).max():.1f} m; masih dekat tepi {np.mean(shift != 0):.1%}', runs(shift != 0, 2)[:20])
    wl, wr, _ = wall_limits(track, data)
    wl = smooth_limit(wl, 9, 2.0, 35.0, lone=lone)
    wr = smooth_limit(wr, 9, 2.0, 35.0, lone=lone)
    rl = smooth_limit(al, 7, 1.5, 16.0, lone=0)
    rr = smooth_limit(ar, 7, 1.5, 16.0, lone=0)
    cut = ((rl > wl - 1.2 + 1.0) | (rr > wr - 1.2 + 1.0))
    print('  tembok memotong aspal >1 m (periksa):', runs(cut, 2)[:20])
    # badan mobil (setengah lebar ~1 m) tidak boleh masuk tembok: aspal dipakai sampai 1,2 m dari tembok
    rl = np.minimum(rl, np.maximum(wl - 1.2, 2.0))
    rr = np.minimum(rr, np.maximum(wr - 1.2, 2.0))
    old = {k: np.asarray(data[k]) for k in ('roadLeft', 'roadRight', 'wallLeft', 'wallRight')}
    for key, value in (('roadLeft', rl), ('roadRight', rr), ('wallLeft', wl), ('wallRight', wr)):
        data[key] = np.round(value, 1).tolist()
    print(f'  lebar aspal median {np.median(rl + rr):.1f} m (min {(rl + rr).min():.1f}); '
          f'perubahan tepi aspal rata2 {np.mean(np.abs(rl - old["roadLeft"]) + np.abs(rr - old["roadRight"])) / 2:.2f} m; '
          f'tembok lebih dekat dari data lama di {np.mean((wl < old["wallLeft"] - 0.4) | (wr < old["wallRight"] - 0.4)):.0%} titik')
    narrow = (rl + rr) < 7.0
    print('  ruas sempit (<7 m):', runs(narrow, 2)[:20])
    if write:
        path.write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8')
        print('  ditulis', path.name)
    return data


def report(track_id, track, folder=None):
    path, data = load(track_id)
    left, right, _ = wall_limits(track, data)
    wl, wr = np.asarray(data['wallLeft']), np.asarray(data['wallRight'])
    print(f'sirkuit {track_id}: {len(wl)} titik')
    if folder:
        grid, classes = surface_raster(data, folder)
        rl, rr = np.asarray(data['roadLeft'], float), np.asarray(data['roadRight'], float)
        al, ar, shift = asphalt_limits(grid, classes, np.column_stack([data['x'], data['z']]), rl, rr)
        print(f'  garis tengah <1 m dari tepi aspal: {np.mean(shift != 0):.1%} titik', runs(shift != 0, 2)[:30])
        for name, real, have in (('kiri', al, rl), ('kanan', ar, rr)):
            over = have > real + 0.7
            print(f'  tepi aspal {name}: data melebihi aspal >0,7 m di {np.mean(over):.1%} titik', runs(over, 3)[:30])
    for name, real, have in (('kiri', left, wl), ('kanan', right, wr)):
        through = have > real + 0.4
        print(f'  tembok {name}: data melewati tembok asli di {through.mean():.1%} titik; rentang', runs(through, 3)[:30])


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    folder = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--ubin=')), None)
    tiles_out = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--daftar-ubin=')), None)
    for track_id in map(int, args):
        if tiles_out:
            _, data = load(track_id)
            Path(tiles_out).mkdir(parents=True, exist_ok=True)
            (Path(tiles_out) / 'tiles.json').write_text(json.dumps(tile_list(data)))
            print(track_id, 'ubin', len(tile_list(data)))
            continue
        track = Track(ROOT / 'public/tracks/3d' / f'{track_id}.glb')
        if '--tulis' in sys.argv:
            print(f'sirkuit {track_id}: memperbaiki batas')
            lone = next((int(a.split('=', 1)[1]) for a in sys.argv if a.startswith('--objek-pendek=')), 2)
            fix(track_id, track, folder, write=True, lone=lone)
        report(track_id, track, folder)


if __name__ == '__main__':
    main()
