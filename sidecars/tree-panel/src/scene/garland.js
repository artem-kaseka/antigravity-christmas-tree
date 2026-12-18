import * as THREE from "three";
import {
  GLSL_COMMON,
  TREE_Y_MAX,
  TREE_Y_MIN,
  coneRadius,
  garlandPoint,
  mulberry32,
} from "../utils.js";

function sampleArcLengthGarland(count) {
  const dense = 1600;
  const pts = [];
  const cum = [0];
  for (let i = 0; i <= dense; i++) {
    const p = garlandPoint(i / dense);
    pts.push(p);
    if (i > 0) cum.push(cum[i - 1] + p.distanceTo(pts[i - 1]));
  }
  const total = cum[dense];
  const out = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const target = (i / (count - 1)) * total;
    while (cursor < dense - 1 && cum[cursor + 1] < target) cursor++;
    const seg = cum[cursor + 1] - cum[cursor] || 1;
    const f = (target - cum[cursor]) / seg;
    const pos = pts[cursor].clone().lerp(pts[cursor + 1], f);
    out.push({ pos, u: target / total });
  }
  return out;
}

export function createGarland(sharedUniforms) {
  const rand = mulberry32(991173);
  const group = new THREE.Group();
  group.name = "garland";

  // 1. Glowing warm-gold cord
  const cordSamples = sampleArcLengthGarland(560);
  const cordPos = [];
  const cordU = [];
  for (const s of cordSamples) {
    cordPos.push(s.pos.x, s.pos.y, s.pos.z);
    cordU.push(s.u);
  }
  const cordGeo = new THREE.BufferGeometry();
  cordGeo.setAttribute("position", new THREE.Float32BufferAttribute(cordPos, 3));
  cordGeo.setAttribute("aU", new THREE.Float32BufferAttribute(cordU, 1));

  const cordMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aU;
      uniform float uPhase;
      uniform float uMirror;
      varying float vU;
      varying float vFade;
      ${GLSL_COMMON}
      void main() {
        vec3 p = treeSway(position, uPhase);
        p += curlNoisePeriodic(position * 0.85, uPhase) * 0.018;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        vU = aU;
        vFade = uMirror > 0.5 ? mirrorFade(max(0.0, position.y)) : 1.0;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPhase;
      varying float vU;
      varying float vFade;
      const float TAU = 6.283185307179586;
      void main() {
        float pulse = 0.65 + 0.35 * sin(vU * 3.0 * TAU - uPhase * 2.0 * TAU);
        vec3 col = vec3(1.15, 0.84, 0.32) * (1.25 * pulse);
        gl_FragColor = vec4(col * vFade, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const cord = new THREE.Line(cordGeo, cordMat);
  cord.renderOrder = 3;
  group.add(cord);

  // 2. ~192 bulbs (bright warm-white core + 5 golden halo points each)
  const BULB_COUNT = 192;
  const bulbSamples = sampleArcLengthGarland(BULB_COUNT);
  const ptPos = [];
  const ptCol = [];
  const ptSize = [];
  const ptU = [];
  const ptPhaseOff = [];

  // Dense luminous cord ribbon points so 5.5-turn helix reads smoothly in 6x6 ASCII
  const ribbonSamples = sampleArcLengthGarland(680);
  for (let i = 0; i < ribbonSamples.length; i++) {
    const { pos, u } = ribbonSamples[i];
    ptPos.push(pos.x, pos.y, pos.z);
    ptCol.push(1.25, 0.88, 0.3);
    ptSize.push(THREE.MathUtils.lerp(9.2, 6.8, u));
    ptU.push(u);
    ptPhaseOff.push((i * 0.13) % 1);
  }

  for (let i = 0; i < BULB_COUNT; i++) {
    const { pos, u } = bulbSamples[i];
    const pOff = (i * 0.37) % 1;

    // Bright warm-white HDR core
    ptPos.push(pos.x, pos.y, pos.z);
    ptCol.push(2.15, 1.78, 1.12);
    ptSize.push(THREE.MathUtils.lerp(13.5, 9.8, u));
    ptU.push(u);
    ptPhaseOff.push(pOff);

    // 5 golden halo points around each bulb
    for (let h = 0; h < 5; h++) {
      const ha = (h / 5) * Math.PI * 2 + rand() * 0.5;
      const hr = 0.055 + rand() * 0.055;
      ptPos.push(
        pos.x + Math.cos(ha) * hr,
        pos.y + (rand() - 0.5) * 0.075,
        pos.z + Math.sin(ha) * hr
      );
      ptCol.push(1.38, 0.92, 0.28);
      ptSize.push(THREE.MathUtils.lerp(9.4, 6.8, u));
      ptU.push(u);
      ptPhaseOff.push(pOff);
    }
  }

  // 3. ~110 soft inner fairy lights
  const FAIRY_COUNT = 110;
  for (let i = 0; i < FAIRY_COUNT; i++) {
    const u = rand();
    const y = THREE.MathUtils.lerp(TREE_Y_MIN + 0.25, TREE_Y_MAX - 0.25, Math.pow(u, 0.85));
    const r = coneRadius(y) * (0.64 + rand() * 0.34);
    const a = rand() * Math.PI * 2;
    ptPos.push(Math.cos(a) * r, y, Math.sin(a) * r);
    const warm = rand() > 0.22;
    if (warm) ptCol.push(1.15, 0.84, 0.38);
    else ptCol.push(1.25, 1.18, 0.96);
    ptSize.push(5.8 + rand() * 3.4);
    ptU.push(u);
    ptPhaseOff.push(rand());
  }

  const bulbGeo = new THREE.BufferGeometry();
  bulbGeo.setAttribute("position", new THREE.Float32BufferAttribute(ptPos, 3));
  bulbGeo.setAttribute("aColor", new THREE.Float32BufferAttribute(ptCol, 3));
  bulbGeo.setAttribute("aSize", new THREE.Float32BufferAttribute(ptSize, 1));
  bulbGeo.setAttribute("aU", new THREE.Float32BufferAttribute(ptU, 1));
  bulbGeo.setAttribute("aPhaseOff", new THREE.Float32BufferAttribute(ptPhaseOff, 1));

  const bulbMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uResolution: sharedUniforms.uResolution,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aU;
      attribute float aPhaseOff;
      uniform float uPhase;
      uniform vec2 uResolution;
      uniform float uMirror;
      varying vec3 vColor;
      varying float vFade;
      ${GLSL_COMMON}

      void main() {
        vec3 p = treeSway(position, uPhase);
        p += curlNoisePeriodic(position * 0.85, uPhase) * 0.018;

        // Traveling light pulses along helix using integer harmonics of phase
        float t = uPhase * TAU;
        float wave1 = 0.5 + 0.5 * sin(aU * 4.0 * TAU - t * 3.0);
        float wave2 = 0.5 + 0.5 * sin(aU * 7.0 * TAU - t * 5.0 + 1.4);
        float twinkle = 0.72 + 0.28 * sin(t * 4.0 + aPhaseOff * TAU);
        float energy = (0.58 + 0.55 * pow(wave1, 2.2) + 0.25 * wave2) * twinkle;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        float resScale = uResolution.y / 1920.0;
        gl_PointSize = max(1.8, aSize * resScale * (0.9 + 0.2 * wave1) * (21.0 / max(1.0, -mv.z)));
        vColor = aColor * energy;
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
        float falloff = exp(-r2 * 14.0);
        gl_FragColor = vec4(vColor * falloff * vFade, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const bulbs = new THREE.Points(bulbGeo, bulbMat);
  bulbs.renderOrder = 4;
  group.add(bulbs);

  return group;
}
