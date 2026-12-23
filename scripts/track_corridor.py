"""Garis balap tepat di tengah koridor aspal di antara dua tepi lintasan (dari segitiga model).

Tepi = garis tepi (material garis putih) atau batas aspal (aspal -> rumput/kerikil/tembok/area dikecualikan).
Koridor = ruang aspal di antara dua tepi yang bersebelahan dengan lebar wajar. Viterbi memilih koridor yang
sama sepanjang lap (tengahnya tidak meloncat), lalu garis dihaluskan dengan target tengah koridor."""
import cv2
import numpy as np
from scipy.spatial import cKDTree

from track_glb_raster import sample_triangles

BARRIER_WORDS = ('wall', 'tyre', 'tire', 'barrier', 'armco', 'fence', 'rail')


def resample_loop(xz, spacing):
    seg = np.linalg.norm(np.diff(np.vstack([xz, xz[:1]]), axis=0), axis=1)
    cum = np.concatenate([[0], np.cumsum(seg)])
    s = np.linspace(0, cum[-1], max(int(round(cum[-1] / spacing)), 8), endpoint=False)
    closed = np.vstack([xz, xz[:1]])
    return np.column_stack([np.interp(s, cum, closed[:, 0]), np.interp(s, cum, closed[:, 1])])


def jerk_matrix(n):
    """Selisih ke-3 siklik [-1, 3, -3, 1]."""
    from scipy.sparse import coo_matrix
    i = np.arange(n)
    rows = np.repeat(i, 4)
    cols = ((i[:, None] + np.arange(4)) % n).reshape(-1)
    data = np.tile([-1.0, 3.0, -3.0, 1.0], n)
    return coo_matrix((data, (rows, cols)), shape=(n, n)).tocsr()


def road_raster(track, xz, materials, exclude=(), res=0.5, pad=40.0):
    """Raster 0.5 m: 1 = aspal lintasan, 2 = kerb, 0 = lain, tembok/pagar, atau area dikecualikan."""
    names = [(m.get('name') or '') for m in track.materials]
    road_ks = [i for i, n in enumerate(names) if n in materials]
    kerb_ks = [i for i, n in enumerate(names) if any(w in n.lower() for w in ('kerb', 'curb'))]
    wall_ks = [i for i, n in enumerate(names) if any(w in n.lower() for w in BARRIER_WORDS)]
    a, b, c, m = track.triangles()
    lo = xz.min(0) - pad
    hi = xz.max(0) + pad
    W, H = np.ceil((hi - lo) / res).astype(int)
    img = np.zeros((H, W), np.uint8)

    def polys(ks):
        sel = np.isin(m, ks)
        tri = np.stack([a[sel], b[sel], c[sel]], 1)
        flat = tri[:, :, [0, 2]]
        inside = (flat.max(1) > lo).all(1) & (flat.min(1) < hi).all(1)
        return tri[inside], np.round((flat[inside] - lo) / res).astype(np.int32)

    _, pts = polys(road_ks)
    cv2.fillPoly(img, list(pts), 1)
    img = cv2.morphologyEx(img, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    # kerb = 2 (tepi lintasan yang sah, bukan bagian koridor)
    _, pts = polys(kerb_ks)
    if len(pts):
        cv2.fillPoly(img, list(pts), 2)
    # tembok/pagar ban berdiri di atas aspal: jejaknya memutus aspal
    tri, pts = polys(wall_ks)
    if len(tri):
        normal = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        steep = np.abs(normal[:, 1]) < 0.5 * np.maximum(np.linalg.norm(normal, axis=1), 1e-9)
        cv2.polylines(img, list(pts[steep]), True, 0, 1)
    for poly in exclude:
        p = np.round((np.asarray(poly, float) - lo) / res).astype(np.int32)
        cv2.fillPoly(img, [p], 0)
    return img, lo, res


class Stripes:
    """Titik sampel garis tepi + KD-tree (dibuat sekali)."""

    def __init__(self, track, materials):
        if isinstance(materials, str):
            materials = (materials,)
        names = [m.get('name') for m in track.materials]
        ks = [names.index(n) for n in materials if n in names]
        a, b, c, m = track.triangles()
        sel = np.isin(m, ks)
        points, _ = sample_triangles(a[sel], b[sel], c[sel], 0.4)
        self.points = points[:, [0, 2]]
        self.tree = cKDTree(self.points)

    def crossings(self, xz, road, reach=22.0, along_tol=1.2, gap=0.8):
        """Per titik: array (k, 2) [posisi lateral, jenis] urut; jenis 1 = garis tepi, 0 = batas aspal."""
        img, lo, res = road
        H, W = img.shape
        offs = np.arange(-reach, reach + 0.01, 0.25)
        tangent = np.roll(xz, -2, 0) - np.roll(xz, 2, 0)
        tangent /= np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-9)
        normal = np.column_stack([-tangent[:, 1], tangent[:, 0]])
        out = []

        def neighbours(chunk=128):
            # per blok: kueri semua titik sekaligus bisa kehabisan memori bila garis tepinya rapat/luas
            for s in range(0, len(xz), chunk):
                yield from self.tree.query_ball_point(xz[s:s + chunk], reach)

        for i, idx in enumerate(neighbours()):
            items = []
            if idx:
                q = self.points[idx] - xz[i]
                along = q @ tangent[i]
                lat = q @ normal[i]
                near = np.abs(along) < along_tol
                al, la = along[near], lat[near]
                if len(la):
                    o = np.argsort(la)
                    al, la = al[o], la[o]
                    for g in np.split(np.arange(len(la)), np.where(np.diff(la) > gap)[0] + 1):
                        if len(g) >= 3 and np.ptp(al[g]) > 0.3:
                            # arah garis di sekitar perpotongan: lat = a + b*along
                            b_, a_ = np.polyfit(al[g], la[g], 1)
                            if abs(b_) > 1.7:  # > ~60 derajat: garis melintang (kotak grid, garis start)
                                continue
                            items.append((a_, 1))
                        elif np.ptp(la[g]) < 0.9:
                            items.append((la[g].mean(), 1))
            p = xz[i] + normal[i] * offs[:, None]
            cc = ((p - lo) / res).astype(int)
            okc = (cc[:, 0] >= 0) & (cc[:, 0] < W) & (cc[:, 1] >= 0) & (cc[:, 1] < H)
            v = np.zeros(len(offs), np.int8)
            v[okc] = img[cc[okc, 1], cc[okc, 0]]
            ch = np.where(np.diff(v) != 0)[0]
            items += [((offs[k] + offs[k + 1]) / 2, int(v[k] == 2 or v[k + 1] == 2)) for k in ch]
            if not items:
                out.append(np.zeros((0, 2)))
                continue
            arr = np.array(sorted(items))
            groups = np.split(arr, np.where(np.diff(arr[:, 0]) > gap)[0] + 1)
            out.append(np.array([[g[:, 0].mean(), g[:, 1].max()] for g in groups]))
        return out, normal


def corridor_candidates(xz, cross, normal, road, min_w, max_w, road_frac):
    """Per titik: daftar (tengah, lebar, jumlah sisi tanpa garis tepi)."""
    img, lo, res = road
    H, W = img.shape
    cands = []
    for i, cs in enumerate(cross):
        row = []
        for (l, kl), (r, kr) in zip(cs[:-1], cs[1:]):
            w = r - l
            if not (min_w <= w <= max_w):
                continue
            t = np.linspace(l + 0.7, r - 0.7, 11)
            p = xz[i] + normal[i] * t[:, None]
            cc = np.clip(((p - lo) / res).astype(int), 0, [W - 1, H - 1])
            if (img[cc[:, 1], cc[:, 0]] == 1).mean() >= road_frac:
                row.append(((l + r) / 2, w, 2 - int(kl) - int(kr)))
        cands.append(row)
    return cands


def viterbi(cands, sigma=0.7, none_cost=2.5, switch=1.5, bias=0.04, edge_pen=0.6, wide_pen=0.12, wide_from=12.5):
    """Pilih satu koridor per titik (atau 'tanpa'), tengah berubah halus. Siklik: dua putaran."""
    n = len(cands)
    prev_cost = prev = None
    back = []
    for i in list(range(n)) * 2:
        row = cands[i]
        cent = np.array([c for c, _, _ in row] + [np.nan])
        wid = np.array([w for _, w, _ in row] + [np.nan])
        pen = np.array([p for _, _, p in row], float)
        unary = np.concatenate([bias * np.abs(cent[:-1]) + edge_pen * pen + wide_pen * np.maximum(wid[:-1] - wide_from, 0), [none_cost]])
        if prev_cost is None:
            cost = unary.copy()
            bp = np.zeros(len(cent), int)
        else:
            trans = np.full((len(prev_cost), len(cent)), switch)
            trans[-1, -1] = 0.0
            if len(prev_cost) > 1 and len(cent) > 1:
                dc = (cent[None, :-1] - prev[0][:-1, None]) / sigma
                dw = (wid[None, :-1] - prev[1][:-1, None]) / 1.5
                trans[:-1, :-1] = dc ** 2 + 0.5 * dw ** 2
            tot = prev_cost[:, None] + trans
            bp = tot.argmin(0)
            cost = tot.min(0) + unary
        back.append(bp)
        prev_cost = cost
        prev = (cent, wid)
    state = int(prev_cost.argmin())
    chosen = np.empty(2 * n, int)
    for step in range(2 * n - 1, -1, -1):
        chosen[step] = state
        state = int(back[step][state])
    return chosen[n:]


def fit_corridor(track, xz, stripe_materials, road_materials, exclude=(), lam=4000.0, iters=10, min_w=7.0, max_w=19.0,
                 road_frac=0.8, keep=None, stripes=None, log=True, spacing=2.0):
    """Garis halus tepat di tengah koridor, konsisten sepanjang lap."""
    from scipy.sparse import diags
    from scipy.sparse.linalg import spsolve
    road = road_raster(track, xz, road_materials, exclude)
    stripes = stripes or Stripes(track, stripe_materials)
    for it in range(iters):
        n = len(xz)
        D = jerk_matrix(n)
        cross, normal = stripes.crossings(xz, road)
        cands = corridor_candidates(xz, cross, normal, road, min_w, max_w, road_frac)
        chosen = viterbi(cands)
        w = np.full(n, 0.03)
        shift = np.zeros(n)
        for i in range(n):
            if chosen[i] < len(cands[i]):
                shift[i] = cands[i][chosen[i]][0]
                w[i] = 1.0
        found = w >= 1.0
        if keep is not None:
            w[keep] = np.maximum(w[keep], 0.5)
        # Titik hanya bergeser menyamping: p = x + n*d. Minimalkan sum w (d - shift)^2 + lam |D p|^2
        # (titik tidak bisa menumpuk sepanjang garis, jadi tidak ada patahan/sudut).
        Bx = D @ diags(normal[:, 0])
        Bz = D @ diags(normal[:, 1])
        A = (diags(w) + lam * (Bx.T @ Bx + Bz.T @ Bz)).tocsc()
        rhs = w * shift - lam * (Bx.T @ (D @ xz[:, 0]) + Bz.T @ (D @ xz[:, 1]))
        d = np.clip(spsolve(A, rhs), -12, 12)
        new = xz + normal * d[:, None]
        move = np.abs(d)
        if log:
            print(f'   koridor iter {it}: ditemukan {found.mean():.0%}, |tengah| rata2 {np.abs(shift[found]).mean():.2f} m, '
                  f'maks {np.abs(shift[found]).max():.2f} m, gerak maks {move.max():.2f} m di titik {int(move.argmax())}', flush=True)
        xz = resample_loop(new, spacing)
    return xz


def corridor_report(track, xz, stripe_materials, road_materials, exclude=(), min_w=7.0, max_w=19.0, stripes=None):
    """Per titik: tengah koridor yang memuat titik itu relatif ke garis (NaN bila tidak di dalam koridor),
    lebar, dan jumlah sisi tanpa garis tepi."""
    stripes = stripes or Stripes(track, stripe_materials)
    road = road_raster(track, xz, road_materials, exclude)
    cross, normal = stripes.crossings(xz, road)
    off = np.full(len(xz), np.nan)
    width = np.full(len(xz), np.nan)
    pen = np.full(len(xz), -1)
    for i, cs in enumerate(cross):
        for (l, kl), (r, kr) in zip(cs[:-1], cs[1:]):
            if l < 0 < r and min_w <= r - l <= max_w:
                off[i] = (l + r) / 2
                width[i] = r - l
                pen[i] = 2 - int(kl) - int(kr)
    return off, width, pen
