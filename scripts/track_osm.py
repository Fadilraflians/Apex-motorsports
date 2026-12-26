"""Bentuk sirkuit asli dari OpenStreetMap sebagai acuan garis balap.

Model GLB punya aspal runoff yang luas sehingga garis hasil ukur otomatis bisa tersesat
(memotong tikungan, berputar di area runoff). Garis tengah sirkuit di OpenStreetMap
(highway=raceway) dirangkai menjadi satu putaran, lalu diselaraskan (putar, skala, geser)
ke aspal model. Setelah itu garis ditengahkan lagi pada pita aspal model.

Data mentah: scripts/osm/{id}.json, hasil Overpass API:
  [out:json];way["highway"="raceway"](selatan,barat,utara,timur);out geom tags;
"""
import json
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

OSM_DIR = Path(__file__).resolve().parent / 'osm'
EARTH = 6371008.8


def _key(p):
    return round(p['lat'], 7), round(p['lon'], 7)


def osm_loop(track_id, start_way, avoid=('pit', 'moto', 'kart')):
    """Rangkai way raceway berurutan dari start_way sampai kembali ke awal. Hasil: (lat, lon)."""
    data = json.loads((OSM_DIR / f'{track_id}.json').read_text(encoding='utf-8'))
    ways = {e['id']: e for e in data['elements'] if e.get('geometry')}
    by_start = {}
    for e in ways.values():
        by_start.setdefault(_key(e['geometry'][0]), []).append(e['id'])

    def allowed(way_id):
        name = ways[way_id]['tags'].get('name', '').lower()
        sport = ways[way_id]['tags'].get('sport', 'motor')
        return sport == 'motor' and not any(word in name for word in avoid)

    order, current = [], start_way
    first = ways[start_way]['geometry']
    if _key(first[0]) == _key(first[-1]):
        # way tertutup (mis. "GP loop" dari osm_from_api.py) sudah satu putaran penuh
        return np.array([(p['lat'], p['lon']) for p in first[:-1]]), [start_way]
    while True:
        order.append(current)
        nxt = [w for w in by_start.get(_key(ways[current]['geometry'][-1]), []) if allowed(w)]
        if not nxt:
            raise RuntimeError(f'way {current} tidak tersambung')
        if len(nxt) > 1:
            raise RuntimeError(f'way {current} bercabang ke {nxt}: tambahkan kata pada avoid')
        current = nxt[0]
        if current == start_way:
            break
        if current in order:
            raise RuntimeError('putaran tidak kembali ke way awal')
    points = []
    for way_id in order:
        geometry = ways[way_id]['geometry']
        points += [(p['lat'], p['lon']) for p in geometry[(1 if points else 0):]]
    if np.allclose(points[0], points[-1]):
        points = points[:-1]
    return np.array(points), order


def trace_loop(points, spacing=2.0):
    """Putaran halus (Catmull-Rom sentripetal) lewat titik-titik pandu yang ditelusuri di aspal model."""
    from track_course import resample
    p = np.asarray(points, float)
    out = []
    for i in range(len(p)):
        a, b, c, d = p[i - 1], p[i], p[(i + 1) % len(p)], p[(i + 2) % len(p)]
        t0, t1, t2 = (max(np.linalg.norm(v - u), 1e-6) ** 0.5 for u, v in ((a, b), (b, c), (c, d)))
        m1 = (c - b) + t1 * ((b - a) / t0 - (c - a) / (t0 + t1))
        m2 = (c - b) + t1 * ((d - c) / t2 - (d - b) / (t1 + t2))
        t = np.linspace(0, 1, 40, endpoint=False)[:, None]
        out.append(b + m1 * t + (3 * (c - b) - 2 * m1 - m2) * t ** 2 + (2 * (b - c) + m1 + m2) * t ** 3)
    return resample(np.vstack(out), spacing)


def line_edges(xz, stripes, low=3.0, high=11.0, spacing=2.0):
    """Jarak ke garis putih tepi terdekat di kiri dan kanan tiap titik (kotak grid & garis start diabaikan)."""
    from scipy import ndimage
    tangent = np.roll(xz, -2, 0) - np.roll(xz, 2, 0)
    tangent /= np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-9)
    normal = np.column_stack([-tangent[:, 1], tangent[:, 0]])
    n = len(xz)
    edges = np.full((2, n), np.nan)
    bins = np.arange(low, high + 0.01, 0.1)
    for i, idx in enumerate(stripes.tree.query_ball_point(xz, high + 1.5)):
        if not idx:
            continue
        q = stripes.points[idx] - xz[i]
        along, lat = q @ tangent[i], q @ normal[i]
        near = np.abs(along) < 1.3
        for k, side in enumerate((-lat[near], lat[near])):
            side = np.sort(side[(side >= low) & (side <= high)])
            if len(side) < 3:
                continue
            # garis tepi = kelompok titik tipis (< 0,8 m) pertama; garis melintang membentang lebar
            groups = np.split(side, np.nonzero(np.diff(side) > 0.35)[0] + 1)
            for g in groups:
                if len(g) >= 3 and np.ptp(g) < 0.9:
                    edges[k, i] = g.mean()
                    break
    clean = []
    for e in edges:
        # median 30 m: tanda pendek (kotak grid, logo) hilang, garis tepi menerus tetap
        pad = np.concatenate([e[-7:], e, e[:7]])
        window = np.lib.stride_tricks.sliding_window_view(pad, 15)
        with np.errstate(all='ignore'):
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter('ignore')
                med = np.nanmedian(window, axis=1)
        ok = np.isfinite(e) & (np.abs(e - med) < 1.2)
        clean.append(np.where(ok, e, np.nan))
    return clean[0], clean[1], normal


def fit_lines(xz, stripes, lam=60.0, iters=6, spacing=2.0):
    """Garis tengah di antara dua garis putih tepi: sisi yang garisnya terputus (persimpangan, mulut pit)
    diganti sisi lain ditambah lebar lintasan di sekitarnya."""
    from scipy import ndimage
    from scipy.sparse import diags
    from scipy.sparse.linalg import spsolve
    from track_corridor import jerk_matrix, resample_loop
    for it in range(iters):
        left, right, normal = line_edges(xz, stripes)
        n = len(xz)
        k = np.arange(n)
        both = np.isfinite(left) & np.isfinite(right)
        width = np.interp(k, k[both], (left + right)[both], period=n)
        width = ndimage.gaussian_filter1d(ndimage.median_filter(width, 41, mode='wrap'), 8, mode='wrap')
        # lebar yang tiba-tiba membesar = garis di balik persimpangan: percayai sisi yang sesuai lebar sekitar
        shift = np.where(both, (right - left) / 2, np.where(np.isfinite(left), width / 2 - left, right - width / 2))
        odd = both & (np.abs(left + right - width) > 1.6)
        shift = np.where(odd, np.where(np.abs(left - width / 2) < np.abs(right - width / 2), width / 2 - left, right - width / 2), shift)
        w = np.where(both & ~odd, 1.0, np.where(np.isfinite(shift), 0.5, 0.0))
        shift = np.nan_to_num(shift)
        D = jerk_matrix(n)
        bx, bz = D @ diags(normal[:, 0]), D @ diags(normal[:, 1])
        a = (diags(w + 1e-3) + lam * (bx.T @ bx + bz.T @ bz)).tocsc()
        rhs = w * shift - lam * (bx.T @ (D @ xz[:, 0]) + bz.T @ (D @ xz[:, 1]))
        d = np.clip(spsolve(a, rhs), -5, 5)
        xz = resample_loop(xz + normal * d[:, None], spacing)
        print(f'   garis tepi iter {it}: dua sisi {both.mean():.0%}, satu sisi {(np.isfinite(left) ^ np.isfinite(right)).mean():.0%}, '
              f'simpangan rata2 {np.abs(shift[w > 0]).mean():.2f} m, gerak maks {np.abs(d).max():.2f} m', flush=True)
    return xz


def line_widths(xz, stripes, low=3.5, high=11.0):
    """Lebar kiri/kanan sampai garis putih tepi, celah diisi dari sekitarnya."""
    from scipy import ndimage
    left, right, _ = line_edges(xz, stripes)
    k = np.arange(len(xz))
    out = []
    for e in (left, right):
        ok = np.isfinite(e)
        v = ndimage.median_filter(np.interp(k, k[ok], e[ok], period=len(xz)), 9, mode='wrap')
        out.append(np.clip(ndimage.gaussian_filter1d(v, 2, mode='wrap'), low, high))
    return out[0], out[1], float((np.isfinite(left) & np.isfinite(right)).mean())


def osm_course(track, surfaces, spec, exclude=(), spacing=2.0):
    """Garis balap dari OSM: rangkai, selaraskan ke model, lalu tepat di tengah koridor aspal.

    spec['osm'] = {'start_way': id way pertama, 'transform': (sudut derajat, skala, geser x, geser z),
                   'kerbs': material kerb (tepi lintasan), 'avoid': kata nama way yang dilewati (opsional),
                   'detours': [[waypoint, ...], ...] bagian yang mengikuti aspal model, bukan OSM (opsional)}
    Transformasi disimpan di spec agar hasil build selalu sama (lihat fit_transform)."""
    from track_corridor import Stripes
    from track_course import RES, road_masks, material_mask, resample
    from track_glb_raster import Grid
    cfg = spec['osm']
    if cfg.get('trace'):
        # bentuk model berbeda dari peta asli: garis pandu = titik-titik yang ditelusuri di model (spec['wps'])
        xz = trace_loop(spec['wps'], spacing)
    else:
        latlon, _ = osm_loop(spec['id'], cfg['start_way'], cfg.get('avoid', ('pit', 'moto', 'kart')))
        xz = resample(apply_transform(to_metres(latlon), cfg['transform']), spacing)
    stripes = Stripes(track, cfg['kerbs'])
    road_mats = tuple(spec['materials']) + tuple(spec.get('paint', ()))
    for waypoints in cfg.get('detours', ()):
        xz = resample(detour(surfaces, xz, waypoints, road_mats, exclude), spacing)
    if cfg.get('trace'):
        xz = fit_lines(xz, stripes, spacing=spacing)
    else:
        xz = fit_near_osm(track, xz, road_mats, stripes, exclude=exclude, max_dev=cfg.get('max_dev', 6.0),
                          lam=cfg.get('lam', 3000.0), iters=cfg.get('iters', 8), spacing=spacing)
    low, high = surfaces.region()
    grid = Grid(low, high, RES)
    masks = road_masks(surfaces, grid)
    names = [m.get('name') for m in track.materials]
    road = material_mask(masks, masks['road'].shape, [names.index(n) for n in road_mats if n in names])
    if cfg.get('between_walls'):
        opts = dict(cfg['between_walls'])
        drivable = street_rasters(track, surfaces, xz, grid, road_mats, opts.pop('extra', ('Merged_materials',)),
                                  opts.get('reach', 18.0) + 4)
        xz = centre_between_walls(xz, grid, drivable, spacing=spacing, **opts)
    return xz, grid, road, masks, stripes


def street_rasters(track, surfaces, xz, grid, road_mats, extra=(), reach=22.0):
    """Raster ruas yang bisa dilalui di sekitar garis, pada ketinggian jalan SETEMPAT (jembatan, jalan layang).

    Bisa dilalui = permukaan teratas setinggi jalan (+-0,6 m) berjenis aspal/marka/kerb, atau material extra
    (mis. aspal persimpangan yang warnanya tidak terbaca sebagai aspal). Tembok/pembatas beton (sisi tegak
    0,5-1,6 m di atas jalan setempat) memotongnya."""
    from scipy.spatial import cKDTree
    from track_course import Surfaces as S
    from track_glb_raster import sample_triangles
    names = [m.get('name') for m in track.materials]
    road_ids = [names.index(n) for n in road_mats if n in names]
    extra_ids = [names.index(n) for n in extra if n in names]
    p, kind, mat = surfaces.points, surfaces.kind, surfaces.material
    line = cKDTree(xz)
    # ketinggian jalan tiap titik garis: median permukaan material lintasan di dekatnya
    on_road = np.isin(mat, road_ids)
    d_road, k_road = line.query(p[on_road][:, [0, 2]], distance_upper_bound=6.0)
    ok = np.isfinite(d_road)
    height = np.full(len(xz), np.nan)
    ys = p[on_road][ok, 1]
    order = np.argsort(k_road[ok], kind='stable')
    ks, ys = k_road[ok][order], ys[order]
    starts = np.searchsorted(ks, np.arange(len(xz)))
    ends = np.searchsorted(ks, np.arange(len(xz)), side='right')
    for k in range(len(xz)):
        if ends[k] > starts[k]:
            height[k] = np.median(ys[starts[k]:ends[k]])
    good = np.isfinite(height)
    idx = np.arange(len(xz))
    height = np.interp(idx, idx[good], height[good], period=len(xz))
    # permukaan setinggi jalan setempat
    dist, near = line.query(p[:, [0, 2]], distance_upper_bound=reach)
    sel = np.flatnonzero(np.isfinite(dist))
    sel = sel[np.abs(p[sel, 1] - height[near[sel]]) < 0.6]
    sel = sel[np.argsort(p[sel, 1])]
    i, j, inside = grid.cell(p[sel, 0], p[sel, 2])
    good_surface = (kind[sel] >= S.ROAD) | np.isin(mat[sel], extra_ids)
    drivable = np.zeros((grid.h, grid.w), np.int8)
    drivable[j[inside], i[inside]] = np.where(good_surface[inside], 1, -1)
    drivable = drivable > 0
    # tembok/pembatas relatif ketinggian jalan setempat
    a, b, c, m = track.triangles()
    blend = np.array([mt.get('alphaMode') == 'BLEND' for mt in track.materials] + [False])
    nrm = np.cross(b - a, c - a)
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
    vertical = (np.abs(nrm[:, 1]) < 0.45) & ~blend[m]
    a, b, c = a[vertical], b[vertical], c[vertical]
    del m, nrm
    centroid = (a + b + c)[:, [0, 2]] / 3
    size = np.maximum.reduce([np.linalg.norm(q[:, [0, 2]] - centroid, axis=1) for q in (a, b, c)])
    keep = line.query(centroid, distance_upper_bound=reach + size.max())[0] < reach + size
    a, b, c = a[keep], b[keep], c[keep]
    points, owners = sample_triangles(a, b, c, grid.res * 0.5)
    lo_y = np.minimum.reduce([a[:, 1], b[:, 1], c[:, 1]])[owners]
    hi_y = np.maximum.reduce([a[:, 1], b[:, 1], c[:, 1]])[owners]
    _, wk = line.query(points[:, [0, 2]])
    h = height[wk]
    hit = (lo_y < h + 1.6) & (hi_y > h + 0.5)
    i, j, inside = grid.cell(points[hit, 0], points[hit, 2])
    walls = np.zeros((grid.h, grid.w), bool)
    walls[j[inside], i[inside]] = True
    from scipy import ndimage
    walls = ndimage.binary_dilation(walls, iterations=1)
    print(f'   raster jalan setempat: {drivable.sum() * grid.res ** 2 / 1e4:.1f} ha bisa dilalui, tembok {walls.sum()} sel', flush=True)
    return drivable & ~walls


def centre_between_walls(xz, grid, drivable, spacing=2.0, reach=18.0, min_width=6.0, max_width=20.0, iters=4, keep=()):
    """Sirkuit jalan raya: garis di tengah ruas jalan di antara pembatas beton/tembok.

    Tiap titik: ruas bebas melintang (raster street_rasters). Bila garis ada di ruas sempit (< min_width,
    mis. trotoar di balik pembatas), pindah ke ruas lebar terdekat. Ruas sangat lebar (> max_width:
    run-off, persimpangan) tidak dipusatkan. keep = rentang (titik_a, titik_b) yang tidak diubah."""
    from scipy import ndimage
    from track_course import resample
    offs = np.arange(-reach, reach + 1e-6, 0.25)
    zero = int(np.argmin(np.abs(offs)))
    for it in range(iters):
        n = len(xz)
        frozen = np.zeros(n, bool)
        for a, b in keep:
            ia = int(np.argmin(np.linalg.norm(xz - np.asarray(a), axis=1)))
            ib = int(np.argmin(np.linalg.norm(xz - np.asarray(b), axis=1)))
            # busur yang lebih pendek (urutan garis OSM bisa berlawanan dengan arah balap)
            lo, hi = sorted((ia, ib))
            frozen[lo:hi + 1] = True
            if hi - lo > n / 2:
                frozen[:] = True
                frozen[lo + 1:hi] = False
        tangent = np.roll(xz, -2, 0) - np.roll(xz, 2, 0)
        tangent /= np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-9)
        normal = np.column_stack([-tangent[:, 1], tangent[:, 0]])
        pts = xz[:, None, :] + normal[:, None, :] * offs[None, :, None]
        i = np.floor((pts[..., 0] - grid.x0) / grid.res).astype(int)
        j = np.floor((pts[..., 1] - grid.z0) / grid.res).astype(int)
        ok = (i >= 0) & (i < grid.w) & (j >= 0) & (j < grid.h)
        free = np.zeros(pts.shape[:2], bool)
        free[ok] = drivable[j[ok], i[ok]]
        # celah kecil (marka putus, bekas ban) tidak memutus ruas
        free = ndimage.binary_closing(free, structure=np.ones((1, 5), bool)) | free
        shift = np.zeros(n)
        moved = 0
        for k in range(n):
            if frozen[k]:
                continue
            f = free[k]
            edges = np.flatnonzero(np.diff(np.r_[0, f.astype(int), 0]))
            runs = edges.reshape(-1, 2)  # [awal, akhir) indeks offs
            if not len(runs):
                continue
            width = (runs[:, 1] - runs[:, 0]) * 0.25
            mid = (offs[runs[:, 0]] + offs[runs[:, 1] - 1]) / 2
            open_end = (runs[:, 0] == 0) | (runs[:, 1] == len(offs))
            here = np.flatnonzero((runs[:, 0] <= zero) & (runs[:, 1] > zero))
            if len(here) and width[here[0]] >= min_width:
                r = here[0]
            else:
                wide = np.flatnonzero(width >= min_width)
                if not len(wide):
                    continue
                r = wide[np.argmin(np.abs(mid[wide]))]
                moved += 1
            if width[r] > max_width or open_end[r]:
                if len(here) and r == here[0]:
                    continue
                # ruas lebar/terbuka di seberang tembok: cukup masuk 5 m dari tepi terdekat
                lo, hi = offs[runs[r, 0]], offs[runs[r, 1] - 1]
                shift[k] = lo + 5.0 if abs(lo) < abs(hi) else hi - 5.0
                continue
            shift[k] = mid[r]
        shift = ndimage.median_filter(shift, 9, mode='wrap')
        shift = ndimage.gaussian_filter1d(shift, 5, mode='wrap')
        shift[frozen] = 0
        xz = resample(xz + normal * shift[:, None], spacing)
        print(f'   tengah di antara tembok iter {it}: geser rata2 {np.abs(shift).mean():.2f} m, maks {np.abs(shift).max():.1f} m, '
              f'{moved} titik pindah dari ruas sempit', flush=True)
    return xz


def detour(surfaces, xz, waypoints, materials, exclude=()):
    """Ganti bagian garis OSM antara waypoint pertama dan terakhir dengan rute di atas aspal model.

    Dipakai bila tata letak model berbeda dengan OSM (mis. model 2018, OSM sudah tata letak baru):
    waypoint = titik di tengah aspal model yang harus dilewati, berurutan; ujungnya di dekat garis OSM.
    {'points': [...], 'direct': True} = kurva halus langsung lewat waypoint (rapat), tanpa mencari rute
    (mis. dek jembatan yang materialnya bukan aspal lintasan)."""
    from scipy import ndimage
    from scipy.interpolate import CubicSpline
    from track_course import trace_route
    direct = isinstance(waypoints, dict) and waypoints.get('direct')
    if isinstance(waypoints, dict):
        waypoints = waypoints['points']
    n = len(xz)
    a = int(np.argmin(np.linalg.norm(xz - np.asarray(waypoints[0]), axis=1)))
    b = int(np.argmin(np.linalg.norm(xz - np.asarray(waypoints[-1]), axis=1)))
    forward = (b - a) % n
    if forward > n / 2:
        # urutan OSM berlawanan dengan urutan waypoint: balik waypoint
        waypoints = list(waypoints)[::-1]
        a, b = b, a
        forward = (b - a) % n
    via = np.array([xz[a]] + [np.asarray(w, float) for w in waypoints[1:-1]] + [xz[b]])
    if direct:
        chord = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(via, axis=0), axis=1))])
        route = CubicSpline(chord, via, axis=0, bc_type='natural')(np.arange(0, chord[-1], 1.0))
        route = np.vstack([route, via[-1:]])
    else:
        route, *_ = trace_route(surfaces, [tuple(v) for v in via], materials, exclude, closed=False)
        route = ndimage.gaussian_filter1d(route.astype(float), 4, axis=0, mode='nearest')
    route[0], route[-1] = xz[a], xz[b]
    keep = [xz[(b + k) % n] for k in range(1, n - forward)]
    print(f'   detour {tuple(waypoints[0])} -> {tuple(waypoints[-1])}: {forward * 2:.0f} m garis OSM diganti rute aspal', flush=True)
    return np.vstack([route, keep])


def fit_near_osm(track, anchor, road_mats, stripes, exclude=(), max_dev=6.0, lam=3000.0, iters=8, spacing=2.0,
                 min_w=7.0, max_w=19.0, road_frac=0.8):
    """Seperti track_corridor.fit_corridor, tetapi koridor hanya sah bila tengahnya <= max_dev dari garis OSM.

    Garis OSM meleset paling banyak beberapa meter; koridor yang lebih jauh adalah jalur pit, runoff,
    atau jalan servis di sebelah lintasan, jadi tidak boleh dipilih."""
    from scipy.sparse import diags
    from scipy.sparse.linalg import spsolve
    from track_corridor import corridor_candidates, jerk_matrix, resample_loop, road_raster, viterbi
    dense = resample_loop(anchor, 0.5)
    tree = cKDTree(dense)
    road = road_raster(track, anchor, road_mats, exclude)
    xz = anchor.copy()
    for it in range(iters):
        n = len(xz)
        cross, normal = stripes.crossings(xz, road)
        cands = corridor_candidates(xz, cross, normal, road, min_w, max_w, road_frac)
        cands = [[c for c in row if tree.query(xz[i] + normal[i] * c[0])[0] <= max_dev] for i, row in enumerate(cands)]
        chosen = viterbi(cands)
        w = np.full(n, 0.03)
        shift = np.zeros(n)
        # tanpa koridor: tarik pelan ke garis OSM (bukan dibiarkan melayang)
        dist, idx = tree.query(xz)
        towards = ((dense[idx] - xz) * normal).sum(1)
        for i in range(n):
            if chosen[i] < len(cands[i]):
                shift[i] = cands[i][chosen[i]][0]
                w[i] = 1.0
            else:
                shift[i] = towards[i]
                w[i] = 0.1
        found = w >= 1.0
        D = jerk_matrix(n)
        bx = D @ diags(normal[:, 0])
        bz = D @ diags(normal[:, 1])
        a = (diags(w) + lam * (bx.T @ bx + bz.T @ bz)).tocsc()
        rhs = w * shift - lam * (bx.T @ (D @ xz[:, 0]) + bz.T @ (D @ xz[:, 1]))
        d = np.clip(spsolve(a, rhs), -max_dev, max_dev)
        xz = resample_loop(xz + normal * d[:, None], spacing)
        dev = tree.query(xz)[0]
        print(f'   koridor iter {it}: ditemukan {found.mean():.0%}, |tengah| rata2 {np.abs(shift[found]).mean():.2f} m, '
              f'gerak maks {np.abs(d).max():.2f} m, simpangan dari OSM maks {dev.max():.1f} m', flush=True)
    return xz


def corridor_widths(track, xz, spec, stripes, exclude=(), low=3.5, high=12.0):
    """Lebar kiri/kanan = tepi koridor aspal di antara kerb/batas aspal (runoff tidak termasuk)."""
    from scipy import ndimage
    from track_corridor import corridor_report
    road_mats = tuple(spec['materials']) + tuple(spec.get('paint', ()))
    off, width, _ = corridor_report(track, xz, None, road_mats, exclude=exclude, stripes=stripes)
    n = len(xz)
    idx = np.arange(n)
    ok = np.isfinite(off)
    left = np.interp(idx, idx[ok], (width / 2 - off)[ok], period=n)
    right = np.interp(idx, idx[ok], (width / 2 + off)[ok], period=n)
    out = []
    for values in (left, right):
        values = ndimage.minimum_filter1d(values, 5, mode='wrap')
        out.append(np.clip(ndimage.gaussian_filter1d(values, 2, mode='wrap'), low, high))
    return out[0], out[1], float(ok.mean())


def apply_transform(xy, transform):
    """(timur, utara) -> (x, z) model: z = -utara, lalu putar, skala, geser."""
    angle, scale, tx, tz = transform
    c, s = np.cos(np.radians(angle)), np.sin(np.radians(angle))
    src = xy * np.array([1.0, -1.0])
    rot = np.array([[c, -s], [s, c]])
    return scale * src @ rot.T + np.array([tx, tz])


def fit_transform(track_id, start_way, target, avoid=('pit', 'moto', 'kart')):
    """Cari transformasi OSM -> model sekali (ICP ke garis/target kasar); hasilnya ditulis ke TRACK_SPECS."""
    from track_course import resample
    latlon, _ = osm_loop(track_id, start_way, avoid)
    xy = resample(to_metres(latlon), 2.0)
    pts, err, info = align(xy, target, trim=0.7)
    if info['mirror']:
        raise RuntimeError('model tercermin terhadap OSM: belum didukung')
    rot, k, t = _similarity(xy * np.array([1.0, -1.0]), pts)
    angle = float(np.degrees(np.arctan2(rot[1, 0], rot[0, 0])))
    return (round(angle, 4), round(float(k), 5), round(float(t[0]), 2), round(float(t[1]), 2)), err


def to_metres(latlon):
    """Proyeksi lokal (timur, utara) dalam meter."""
    lat0, lon0 = latlon.mean(0)
    east = np.radians(latlon[:, 1] - lon0) * EARTH * np.cos(np.radians(lat0))
    north = np.radians(latlon[:, 0] - lat0) * EARTH
    return np.column_stack([east, north])


def _similarity(src, dst, scale=True):
    """Transformasi src -> dst (putar + skala + geser) kuadrat terkecil (Umeyama)."""
    ms, md = src.mean(0), dst.mean(0)
    a, b = src - ms, dst - md
    u, s, vt = np.linalg.svd(b.T @ a / len(src))
    d = np.sign(np.linalg.det(u @ vt))
    fix = np.diag([1, d])
    rot = u @ fix @ vt
    k = (s * np.diag(fix)).sum() / (a ** 2).sum(1).mean() if scale else 1.0
    return rot, k, md - k * rot @ ms


def align(osm_xy, target, iters=60, trim=0.8, scale=True):
    """Selaraskan putaran OSM (meter) ke titik target (garis lama / sel aspal) dengan ICP.

    Model biasanya x = timur, z = selatan (sumbu -Z glTF = utara); pencerminan dicoba juga.
    Hasil: titik OSM dalam koordinat model (x, z) dan simpangan rata-rata ke target."""
    tree = cKDTree(target)
    best = None
    for flip in (np.array([1.0, -1.0]), np.array([1.0, 1.0])):
        src = osm_xy * flip
        for angle in np.radians(np.arange(0, 360, 30)):
            c, s = np.cos(angle), np.sin(angle)
            rot0 = np.array([[c, -s], [s, c]])
            pts = (src - src.mean(0)) @ rot0.T + target.mean(0)
            rot_total, k_total, t_total = rot0, 1.0, target.mean(0) - rot0 @ src.mean(0)
            for it in range(iters):
                dist, idx = tree.query(pts)
                keep = dist <= np.quantile(dist, trim if it > 5 else 1.0)
                rot, k, t = _similarity(pts[keep], target[idx[keep]], scale=scale and it > 10)
                pts = (k * (rot @ pts.T)).T + t
                rot_total, k_total, t_total = rot @ rot_total, k * k_total, k * rot @ t_total + t
            dist, _ = tree.query(pts)
            err = float(np.mean(np.minimum(dist, 30)))
            if best is None or err < best[0]:
                best = (err, pts, flip, k_total)
    err, pts, flip, k = best
    return pts, err, {'mirror': bool(flip[1] > 0), 'scale': round(float(k), 4)}
