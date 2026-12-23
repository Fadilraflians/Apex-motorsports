"""Cari setir mobil (ruang kursi: dipusatkan, roda di y=0, sisi terpanjang 4, depan +z).

Setir = cincin tegak lurus sumbu x yang berpusat di garis kursi (x kursi), miring ke belakang, yang tepinya
terisi geometri sedangkan bagian dalam (selain jari-jari) dan ruang di depan/belakang tepinya kosong."""
import numpy as np
from scipy import ndimage

RES = 0.01


def surface_points(a, b, c, box, step=0.008):
    """Titik-titik di permukaan segitiga yang menyentuh kotak (rapat ~step)."""
    lo, hi = np.array(box[0]), np.array(box[1])
    tmin = np.minimum(np.minimum(a, b), c)
    tmax = np.maximum(np.maximum(a, b), c)
    sel = np.all(tmax >= lo, 1) & np.all(tmin <= hi, 1)
    a, b, c = a[sel].astype(np.float64), b[sel].astype(np.float64), c[sel].astype(np.float64)
    if not len(a):
        return np.zeros((0, 3))
    edge = np.maximum(np.maximum(np.linalg.norm(b - a, axis=1), np.linalg.norm(c - b, axis=1)), np.linalg.norm(a - c, axis=1))
    n = np.clip(np.ceil(edge / step).astype(int), 1, 60)
    out = [a, b, c]
    for k in np.unique(n):
        if k < 2:
            continue
        idx = np.flatnonzero(n == k)
        u, v = np.meshgrid(np.arange(k + 1), np.arange(k + 1))
        keep = (u + v) <= k
        u, v = u[keep] / k, v[keep] / k
        A, B, C = a[idx], b[idx], c[idx]
        pts = A[:, None] + (B - A)[:, None] * u[None, :, None] + (C - A)[:, None] * v[None, :, None]
        out.append(pts.reshape(-1, 3))
    P = np.concatenate(out)
    return P[np.all((P >= lo) & (P <= hi), 1)]


def depth_map(a, b, c, hip, res=RES):
    """Jarak (ke depan, +z) dari bidang di depan perut driver ke permukaan mobil pertama, per sel (x, y)."""
    sx, sy, sz = hip
    z0 = sz + 0.05
    box = ((sx - 0.3, sy - 0.05, z0), (sx + 0.3, sy + 0.8, z0 + 1.0))
    P = surface_points(a, b, c, box, step=0.006)
    nx, ny = int(round(0.6 / res)), int(round(0.85 / res))
    D = np.full((ny, nx), 1.0)
    i = ((P[:, 0] - box[0][0]) / res).astype(int)
    j = ((box[1][1] - P[:, 1]) / res).astype(int)
    ok = (i >= 0) & (i < nx) & (j >= 0) & (j < ny)
    np.minimum.at(D, (j[ok], i[ok]), P[ok, 2] - z0)
    x = box[0][0] + (np.arange(nx) + 0.5) * res
    y = box[1][1] - (np.arange(ny) + 0.5) * res
    return D, x, y, z0


def find_wheel(a, b, c, hip, expect=(0.0, 0.33, 0.2), size=(0.17, 0.45)):
    """Setir di depan driver pada kursi `hip` (ruang kursi).

    expect = perkiraan pusat setir relatif pinggul (dx, dy, dz); size = lebar setir min/maks.
    Hasil: centre (x, y, z), width, height, tilt (derajat, puncak setir condong ke depan), grip kiri/kanan, atau None."""
    D, xs, ys, z0 = depth_map(a, b, c, hip)
    res = xs[1] - xs[0]
    background = ndimage.median_filter(D, size=35, mode='nearest')
    near = (background - D > 0.05) & (D < 0.75)
    near = ndimage.binary_closing(near, iterations=1)
    label, count = ndimage.label(near)
    ex, ey = hip[0] + expect[0], hip[1] + expect[1]
    best = None
    for k in range(1, count + 1):
        jj, ii = np.nonzero(label == k)
        if len(jj) < 60:
            continue
        w = (ii.max() - ii.min() + 1) * res
        h = (jj.max() - jj.min() + 1) * res
        if not (size[0] <= w <= size[1] and 0.1 <= h <= 0.45):
            continue
        cx = (xs[ii.min()] + xs[ii.max()]) / 2
        cy = (ys[jj.min()] + ys[jj.max()]) / 2
        dist = np.hypot(cx - ex, cy - ey)
        if dist > 0.25:
            continue
        # cincin/yoke: bagian tengah bbox sebagian berlubang atau hub; bbox kira-kira persegi
        score = -dist - 0.3 * abs(np.log(w / h))
        if best is None or score > best[0]:
            best = (score, k, ii, jj, cx, cy, w, h)
    if best is None:
        return None
    _, k, ii, jj, cx, cy, w, h = best
    z = D[jj, ii] + z0
    Y = ys[jj]
    slope = np.polyfit(Y, z, 1)[0] if np.ptp(Y) > 0.05 else 0.0      # dz/dy
    tilt = float(np.degrees(np.arctan(slope)))
    mid = np.abs(Y - cy) < 0.04
    cz = float(np.median(z[np.abs(Y - cy) < 0.06])) if np.any(np.abs(Y - cy) < 0.06) else float(np.median(z))
    gx = ii[mid] if mid.any() else ii
    left = float(xs[gx.min()]) + 0.015
    right = float(xs[gx.max()]) - 0.015
    return {'centre': [round(float(cx), 3), round(float(cy), 3), round(cz, 3)], 'width': round(float(w), 3),
            'height': round(float(h), 3), 'tilt': round(tilt, 1), 'grip': [round(left, 3), round(right, 3)]}
