import * as THREE from "three";
import { GLSL_COMMON, mulberry32 } from "../utils.js";

const GIFT_SPECS = [
  { w: 1.24, h: 0.94, d: 1.12, r: 1.38, a: 0.35, rot: 0.28, box: [1.05, 0.12, 0.08], rib: [1.65, 1.26, 0.42] },
  { w: 1.04, h: 1.14, d: 1.02, r: 1.46, a: 1.38, rot: -0.42, box: [1.08, 0.62, 0.1], rib: [1.55, 0.18, 0.12] },
  { w: 1.32, h: 0.82, d: 1.16, r: 1.5, a: 2.42, rot: 0.55, box: [0.12, 0.66, 0.28], rib: [1.68, 1.32, 0.46] },
  { w: 1.12, h: 1.06, d: 1.04, r: 1.36, a: 3.48, rot: -0.18, box: [1.12, 0.13, 0.08], rib: [1.72, 1.34, 0.48] },
  { w: 0.98, h: 0.88, d: 0.96, r: 1.58, a: 4.52, rot: 0.62, box: [1.14, 0.68, 0.11], rib: [1.66, 1.34, 0.58] },
  { w: 1.18, h: 0.98, d: 1.08, r: 1.42, a: 5.56, rot: -0.35, box: [0.14, 0.72, 0.3], rib: [1.68, 1.32, 0.46] },
];

export function createGifts(sharedUniforms) {
  const rand = mulberry32(314159);
  const group = new THREE.Group();
  group.name = "gifts";

  const sparkPos = [];
  const sparkCol = [];
  const sparkSize = [];

  for (const spec of GIFT_SPECS) {
    const cx = Math.cos(spec.a) * spec.r;
    const cz = Math.sin(spec.a) * spec.r;
    const holder = new THREE.Group();
    holder.position.set(cx, 0, cz);
    holder.rotation.y = spec.rot;

    // 1. Shaded NormalBlending wrapped-box mesh with procedural crossed ribbon bands
    const boxGeo = new THREE.BoxGeometry(spec.w, spec.h, spec.d);
    boxGeo.translate(0, spec.h * 0.5, 0);

    const boxMat = new THREE.ShaderMaterial({
      uniforms: {
        uBoxColor: { value: new THREE.Vector3(...spec.box) },
        uRibColor: { value: new THREE.Vector3(...spec.rib) },
        uSize: { value: new THREE.Vector3(spec.w, spec.h, spec.d) },
        uMirror: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        uniform float uMirror;
        varying vec3 vLocal;
        varying vec3 vNormalL;
        varying vec3 vNormalW;
        varying float vOrigY;
        void main() {
          vLocal = position;
          vNormalL = normal;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vOrigY = position.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uBoxColor;
        uniform vec3 uRibColor;
        uniform vec3 uSize;
        uniform float uMirror;
        varying vec3 vLocal;
        varying vec3 vNormalL;
        varying vec3 vNormalW;
        varying float vOrigY;
        ${GLSL_COMMON}

        void main() {
          vec3 nL = abs(vNormalL);
          float rw = 0.085;
          bool onX = abs(vLocal.x) < rw;
          bool onZ = abs(vLocal.z) < rw;
          bool isRibbon = (nL.y > 0.5 && (onX || onZ)) ||
                          (nL.x > 0.5 && onZ) ||
                          (nL.z > 0.5 && onX);

          // Lid seam line near top
          float lidY = uSize.y - 0.12;
          float lidSeam = smoothstep(0.025, 0.0, abs(vLocal.y - lidY)) * (1.0 - step(0.5, nL.y));

          // Directional + warm overhead tree glow
          vec3 nW = normalize(vNormalW);
          float topGlow = nL.y > 0.5 ? 1.38 : mix(0.68, 1.08, clamp(vLocal.y / uSize.y, 0.0, 1.0));
          float sideLight = 0.82 + 0.32 * max(0.0, dot(nW, normalize(vec3(0.45, 0.75, 0.5))));

          vec3 base = isRibbon ? uRibColor : uBoxColor;
          vec3 col = base * topGlow * sideLight;
          // Warm gold bounce from tree canopy onto top edges
          if (nL.y > 0.5) {
            col += vec3(0.42, 0.32, 0.12) * (isRibbon ? 0.55 : 0.35);
          }
          col += uRibColor * lidSeam * 0.25;

          float fade = uMirror > 0.5 ? mirrorFade(max(0.0, vOrigY)) : 1.0;
          gl_FragColor = vec4(col * fade, 1.0);
        }
      `,
      depthWrite: true,
      depthTest: true,
      blending: THREE.NormalBlending,
    });

    const boxMesh = new THREE.Mesh(boxGeo, boxMat);
    boxMesh.renderOrder = 1;
    holder.add(boxMesh);

    // 2. Faint warm-gold wireframe edges
    const edgeGeo = new THREE.EdgesGeometry(boxGeo);
    const edgeMat = new THREE.ShaderMaterial({
      uniforms: {
        uMirror: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        uniform float uMirror;
        varying float vFade;
        ${GLSL_COMMON}
        void main() {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          vFade = uMirror > 0.5 ? mirrorFade(max(0.0, position.y)) : 1.0;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vFade;
        void main() {
          gl_FragColor = vec4(vec3(1.15, 0.86, 0.36) * 0.38 * vFade, 1.0);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const edges = new THREE.LineSegments(edgeGeo, edgeMat);
    edges.renderOrder = 2;
    holder.add(edges);

    group.add(holder);

    // Transform helper for world-space sampled surface & bow points
    const mat4 = new THREE.Matrix4()
      .makeTranslation(cx, 0, cz)
      .multiply(new THREE.Matrix4().makeRotationY(spec.rot));
    const v = new THREE.Vector3();

    // 3. Sampled glowing surface points along ribbons & top edges
    for (let i = 0; i < 65; i++) {
      const f = rand();
      const face = i % 5;
      if (face === 0) v.set((f - 0.5) * spec.w, spec.h + 0.01, (rand() - 0.5) * 0.14);
      else if (face === 1) v.set((rand() - 0.5) * 0.14, spec.h + 0.01, (f - 0.5) * spec.d);
      else if (face === 2) v.set((rand() - 0.5) * 0.14, f * spec.h, (rand() > 0.5 ? 1 : -1) * (spec.d * 0.5 + 0.01));
      else if (face === 3) v.set((rand() > 0.5 ? 1 : -1) * (spec.w * 0.5 + 0.01), f * spec.h, (rand() - 0.5) * 0.14);
      else {
        const edgeSide = i % 4;
        if (edgeSide === 0) v.set((f - 0.5) * spec.w, spec.h + 0.01, spec.d * 0.5);
        else if (edgeSide === 1) v.set((f - 0.5) * spec.w, spec.h + 0.01, -spec.d * 0.5);
        else if (edgeSide === 2) v.set(spec.w * 0.5, spec.h + 0.01, (f - 0.5) * spec.d);
        else v.set(-spec.w * 0.5, spec.h + 0.01, (f - 0.5) * spec.d);
      }
      v.applyMatrix4(mat4);
      sparkPos.push(v.x, v.y, v.z);
      sparkCol.push(spec.rib[0] * 0.72, spec.rib[1] * 0.72, spec.rib[2] * 0.72);
      sparkSize.push(4.6 + rand() * 2.4);
    }

    // 4. 4-loop glowing ribbon bow on top of each box
    const bowR = Math.min(spec.w, spec.d) * 0.27;
    for (let loop = 0; loop < 4; loop++) {
      const la = (loop / 4) * Math.PI * 2 + Math.PI / 4;
      for (let s = 0; s < 11; s++) {
        const t = (s / 10) * Math.PI;
        const dist = Math.sin(t) * bowR;
        const lift = Math.sin(t) * Math.sin(t) * bowR * 0.88;
        v.set(Math.cos(la) * dist, spec.h + 0.03 + lift, Math.sin(la) * dist);
        v.applyMatrix4(mat4);
        sparkPos.push(v.x, v.y, v.z);
        sparkCol.push(spec.rib[0] * 0.85, spec.rib[1] * 0.82, spec.rib[2] * 0.72);
        sparkSize.push(4.8 + Math.sin(t) * 2.0);
      }
    }
    // Center bow knot
    v.set(0, spec.h + 0.07, 0).applyMatrix4(mat4);
    sparkPos.push(v.x, v.y, v.z);
    sparkCol.push(1.22, 0.96, 0.48);
    sparkSize.push(6.8);
  }

  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute("position", new THREE.Float32BufferAttribute(sparkPos, 3));
  sparkGeo.setAttribute("aColor", new THREE.Float32BufferAttribute(sparkCol, 3));
  sparkGeo.setAttribute("aSize", new THREE.Float32BufferAttribute(sparkSize, 1));

  const sparkMat = new THREE.ShaderMaterial({
    uniforms: {
      uResolution: sharedUniforms.uResolution,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      uniform vec2 uResolution;
      uniform float uMirror;
      varying vec3 vColor;
      varying float vFade;
      ${GLSL_COMMON}
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float resScale = uResolution.y / 1920.0;
        gl_PointSize = max(1.6, aSize * resScale * (21.0 / max(1.0, -mv.z)));
        vColor = aColor;
        vFade = uMirror > 0.5 ? mirrorFade(max(0.0, position.y)) : 1.0;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vFade;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r2 = dot(d, d);
        if (r2 > 0.25) discard;
        float falloff = exp(-r2 * 13.0);
        gl_FragColor = vec4(vColor * falloff * vFade * 0.44, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.renderOrder = 3;
  group.add(sparks);

  return group;
}
