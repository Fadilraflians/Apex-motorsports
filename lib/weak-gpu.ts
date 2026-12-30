/** Laptop Windows dengan dua kartu grafis: browser sering memakai yang hemat daya (Intel UHD/Iris, Radeon bawaan) sehingga
 *  gambar balapan diperkecil. Mengembalikan true bila kartu bawaan itu yang sedang dipakai. */
export function onSavingGpu(): boolean {
  if (typeof document === 'undefined' || !/Windows/.test(navigator.userAgent)) return false;
  const gl = document.createElement('canvas').getContext('webgl', { powerPreference: 'high-performance' });
  if (!gl) return false;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return savingName(name);
}

/** Nama kartu grafis bawaan prosesor (atau tanpa kartu grafis sama sekali). */
export const savingName = (name: string) => /Intel.*(HD|Iris)|Radeon\(TM\) Graphics|Vega \d+ Graphics|SwiftShader|Basic Render/i.test(name);
