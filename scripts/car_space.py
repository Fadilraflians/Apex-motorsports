"""Muat mobil (public/cars) dalam ruang kursi: dipusatkan x/z, roda di y=0, sisi terpanjang 4, depan +z."""
import numpy as np

from track_glb import Track


def car_space(path):
    t = Track(path)
    a, b, c, m = t.triangles()
    lo = np.minimum(np.minimum(a.min(0), b.min(0)), c.min(0))
    hi = np.maximum(np.maximum(a.max(0), b.max(0)), c.max(0))
    scale = 4 / (hi - lo).max()
    shift = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])
    conv = lambda v: ((v - shift) * scale).astype(np.float32)
    names = [mat.get('name', '') for mat in t.materials]
    return conv(a), conv(b), conv(c), m, names, (hi - lo) * scale
