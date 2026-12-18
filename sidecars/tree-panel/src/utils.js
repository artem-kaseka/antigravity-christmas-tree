import * as THREE from "three";

export const LOOP_DURATION = 12.0;
export const FPS = 60;
export const TOTAL_FRAMES = LOOP_DURATION * FPS;
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // ~137.507764 deg

export const TREE_Y_MIN = 1.36;
export const TREE_Y_MAX = 7.86;
export const TREE_BASE_RADIUS = 2.52;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function coneRadius(y) {
  const t = THREE.MathUtils.clamp((y - TREE_Y_MIN) / (TREE_Y_MAX - TREE_Y_MIN), 0, 1);
  // Crisp evergreen silhouette: gentle slight fullness near the lower skirt, clean taper to apex
  const taper = Math.pow(1 - t, 0.94);
  return TREE_BASE_RADIUS * taper + 0.04 * (1 - t);
}

export function garlandPoint(u) {
  // u in [0, 1], 5.5 turns from bottom to near apex
  const turns = 5.5;
  const y = THREE.MathUtils.lerp(TREE_Y_MIN + 0.14, TREE_Y_MAX - 0.18, u);
  const angle = u * turns * Math.PI * 2 + 0.45;
  const swag = Math.sin(u * turns * 3.0 * Math.PI * 2) * 0.065 * (1 - u * 0.65);
  const r = coneRadius(y) * 1.03 + 0.06 * (1 - u * 0.5);
  return new THREE.Vector3(Math.cos(angle) * r, y - Math.abs(swag), Math.sin(angle) * r);
}

export function mergeBufferGeometries(geometries) {
  const nonIndexed = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
  const attrNames = Object.keys(nonIndexed[0].attributes);
  const merged = new THREE.BufferGeometry();

  for (const name of attrNames) {
    const itemSize = nonIndexed[0].attributes[name].itemSize;
    let totalCount = 0;
    for (const g of nonIndexed) {
      totalCount += g.attributes[name].count;
    }
    const array = new Float32Array(totalCount * itemSize);
    let offset = 0;
    for (const g of nonIndexed) {
      array.set(g.attributes[name].array, offset);
      offset += g.attributes[name].array.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(array, itemSize));
  }

  for (let i = 0; i < geometries.length; i++) {
    if (nonIndexed[i] !== geometries[i]) nonIndexed[i].dispose();
  }
  return merged;
}

export const GLSL_COMMON = /* glsl */ `
const float TAU = 6.283185307179586;

float mirrorFade(float origY) {
  return 0.68 * exp(-origY * 0.24) * smoothstep(8.2, 0.0, origY);
}

vec3 treeSway(vec3 p, float phase) {
  float h = clamp(p.y / 8.2, 0.0, 1.0);
  float h2 = h * h;
  float t = phase * TAU;
  float sx = (sin(t) * 0.085 + sin(t * 2.0 + 1.1) * 0.025) * h2;
  float sz = (cos(t + 0.4) * 0.068 + sin(t * 2.0 + 2.3) * 0.02) * h2;
  float sy = -0.5 * (sx * sx + sz * sz) * 0.12;
  return p + vec3(sx, sy, sz);
}

// 3-octave analytically divergence-free periodic curl noise (curl of trigonometric vector potential)
vec3 curlOctave(vec3 p, float t, float freq, float phShift) {
  vec3 q = p * freq;
  float ax = q.x + t + phShift;
  float ay = q.y - t * 1.0 + phShift * 1.7;
  float az = q.z + t * 2.0 + phShift * 2.3;

  // Potential psi = (sin(ay)*cos(az), sin(az)*cos(ax), sin(ax)*cos(ay))
  // curl(psi) = (dpsi_z/dy - dpsi_y/dz, dpsi_x/dz - dpsi_z/dx, dpsi_y/dx - dpsi_x/dy)
  float dpsiZ_dy = -sin(ax) * sin(ay) * freq;
  float dpsiY_dz =  cos(az) * cos(ax) * freq;
  float dpsiX_dz = -sin(ay) * sin(az) * freq;
  float dpsiZ_dx =  cos(ax) * cos(ay) * freq;
  float dpsiY_dx = -sin(az) * sin(ax) * freq;
  float dpsiX_dy =  cos(ay) * cos(az) * freq;

  return vec3(dpsiZ_dy - dpsiY_dz, dpsiX_dz - dpsiZ_dx, dpsiY_dx - dpsiX_dy);
}

vec3 curlNoisePeriodic(vec3 p, float phase) {
  float t = phase * TAU;
  vec3 c = vec3(0.0);
  c += curlOctave(p, t, 0.55, 0.0) * 0.55;
  c += curlOctave(p, t, 1.15, 1.9) * 0.28;
  c += curlOctave(p, t, 2.30, 4.1) * 0.14;
  return c;
}
`;

export function createMirrorClone(root, sharedUniforms) {
  function cloneNode(src) {
    if (src.userData.noMirror) return null;

    let dst;
    if (src.isMesh || src.isPoints || src.isLine || src.isLineSegments) {
      const mat = src.material.clone();
      if (mat.uniforms) {
        if (mat.uniforms.uPhase) mat.uniforms.uPhase = sharedUniforms.uPhase;
        if (mat.uniforms.uResolution) mat.uniforms.uResolution = sharedUniforms.uResolution;
        mat.uniforms.uMirror = { value: 1.0 };
      }
      mat.needsUpdate = true;

      if (src.isMesh) dst = new THREE.Mesh(src.geometry, mat);
      else if (src.isPoints) dst = new THREE.Points(src.geometry, mat);
      else if (src.isLineSegments) dst = new THREE.LineSegments(src.geometry, mat);
      else dst = new THREE.Line(src.geometry, mat);
      dst.renderOrder = src.renderOrder;
      dst.frustumCulled = false;
    } else {
      dst = new THREE.Group();
      dst.name = src.name ? `${src.name}-mirror` : "";
    }

    dst.position.copy(src.position);
    dst.rotation.copy(src.rotation);
    dst.scale.copy(src.scale);

    for (const child of src.children) {
      const clonedChild = cloneNode(child);
      if (clonedChild) dst.add(clonedChild);
    }
    return dst;
  }

  const mirror = cloneNode(root);
  mirror.name = "mirror-reflection";
  mirror.scale.set(1, -1, 1);
  return mirror;
}
