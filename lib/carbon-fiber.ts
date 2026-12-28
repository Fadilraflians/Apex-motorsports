/* Serat karbon sungguhan pada bagian karbon mobil, di garasi maupun saat balapan: anyaman twill 2x2 dengan benang yang
   berkilau menurut arah pandang, di bawah lapisan bening. Dihitung di shader dari letak titik di bodi, jadi tidak
   bergantung pada UV dan tetap tajam dari dekat. */

const CARBON = /carb|fib(er|re)/i;
/** Mobil yang bagian karbonnya bernama lain di modelnya. */
const NAMED: Record<string, string[]> = {
  'lamborghini_gt_vision.glb': ['Material002', 'Material034'],
  '2022_lamborghini_countach_lpi800.glb': ['black_trim'],
  '2019_bugatti_la_voiture_noire.glb': ['Bugatti_LaVoitureNoire_2019Base_Material'],
  '2022__mercedes-amg_one_livery_thx_1.2k.glb': ['chassis013', 'primary004'],
  'f1_2021_mclaren_mcl35m.glb': ['mcl35m_c_png', 'mcl35m_png'],
};

function isCarbon(material: any, file: string) {
  if (!material?.isMeshStandardMaterial || material.transparent || material.alphaTest > 0 || material.transmission > 0 || /seat|belt/i.test(material.name)) return false;
  // GLTFLoader bisa menghapus titik pada nama.
  return CARBON.test(material.name) || (NAMED[file]?.includes(material.name.replace(/\./g, '')) ?? false);
}

export const CARBON_VERTEX_PARS = 'varying vec3 vCarbon;\nvarying vec3 vCarbonFace;\n';
// Panjang sumbu matriks model mengubah satuan model menjadi satuan dunia, tanpa ikut berputar bersama mobil.
export const CARBON_VERTEX = `
  vCarbon = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
  vCarbonFace = normal;
`;
export const CARBON_FRAGMENT_PARS = `
varying vec3 vCarbon;
varying vec3 vCarbonFace;
float carbonTow(vec2 at, vec3 toEye) {
  vec2 cell = floor(at), f = fract(at) - 0.5;
  float warp = step(mod(cell.x + cell.y, 4.0), 1.5);
  float across = mix(f.x, f.y, warp) * 2.0;
  // Benang membulat; dua arah benang menangkap cahaya dari sisi yang berbeda.
  float round = 1.0 - across * across * 0.75;
  float lean = mix(toEye.x + toEye.z * 0.6, toEye.y + toEye.z * 0.35, warp);
  float sheen = mix(0.12, 0.42, warp) + 0.58 * abs(sin(lean * 2.6 + across * 0.5));
  return mix(0.006, 0.11, round * sheen);
}
vec3 carbonWeave(vec3 toEye) {
  vec3 face = abs(vCarbonFace);
  vec2 at = (face.y > face.x && face.y > face.z ? vCarbon.xz : face.x > face.z ? vCarbon.zy : vCarbon.xy) * CARBON_SCALE;
  // Anyaman searah 45 derajat terhadap bodi, seperti lembaran karbon yang dipasang pabrik.
  at = vec2(at.x + at.y, at.x - at.y) * 0.7071;
  // Dari jauh anyamannya membesar bertahap (paling banyak 2x) supaya tetap terbaca, lalu melebur jadi abu gelap.
  float width = max(fwidth(at.x), fwidth(at.y));
  float level = clamp(log2(max(width, 1e-4) / 0.3), 0.0, 1.0);
  float tone = mix(carbonTow(at, toEye), carbonTow(at * 0.5, toEye), level);
  tone = mix(tone, 0.032, smoothstep(0.7, 1.7, width));
  return vec3(tone, tone * 1.02, tone * 1.06);
}
`;
export const CARBON_FRAGMENT = `
#include <map_fragment>
#ifdef CARBON_MAPPED
{
  // Hanya bagian teksturnya yang hitam: logo, garis, dan warna tim di atas karbon tetap utuh.
  float hi = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b), lo = min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
  float bare = (1.0 - smoothstep(0.06, 0.2, hi)) * (1.0 - smoothstep(0.02, 0.08, hi - lo));
  diffuseColor.rgb = mix(diffuseColor.rgb, carbonWeave(normalize(vViewPosition)), bare);
}
#else
diffuseColor.rgb = carbonWeave(normalize(vViewPosition));
#endif
`;

/** Pasang anyaman pada shader bahan (dipakai garasi di sini dan balapan di lib/race/surface.ts). */
export function weaveCarbon(shader: any, mapped: boolean, scale = 230) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${CARBON_VERTEX_PARS}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${CARBON_VERTEX}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n#define CARBON_SCALE ${scale.toFixed(1)}\n${mapped ? '#define CARBON_MAPPED\n' : ''}${CARBON_FRAGMENT_PARS}`)
    .replace('#include <map_fragment>', CARBON_FRAGMENT);
}

/** Tandai dan lapisi bahan karbon sebuah model (sekali per bahan); file = nama berkas modelnya. */
export function finishCarbon(object: any, file: string) {
  object.traverse((mesh: any) => {
    if (!mesh.isMesh) return;
    for (const material of [mesh.material].flat()) {
      if (!material || material.userData.carbon !== undefined) continue;
      const mapped = !!material.map;
      material.userData.carbon = isCarbon(material, file) ? (mapped ? 'mapped' : 'plain') : '';
      if (!material.userData.carbon) continue;
      if (!mapped) {
        material.roughness = 0.24;
        material.metalness = 0.25;
      } else if (!material.roughnessMap) material.roughness = Math.min(material.roughness, 0.34);
      material.onBeforeCompile = (shader: any) => weaveCarbon(shader, mapped);
      material.customProgramCacheKey = () => `carbon-${mapped}`;
      material.needsUpdate = true;
    }
  });
}
