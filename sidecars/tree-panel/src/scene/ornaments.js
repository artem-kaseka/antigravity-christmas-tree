import * as THREE from "three";
import {
  GLSL_COMMON,
  GOLDEN_ANGLE,
  TREE_Y_MAX,
  TREE_Y_MIN,
  coneRadius,
  garlandPoint,
  mergeBufferGeometries,
  mulberry32,
} from "../utils.js";

function buildGarlandAvoidSamples() {
  const pts = [];
  for (let i = 0; i <= 260; i++) pts.push(garlandPoint(i / 260));
  return pts;
}

export function createOrnaments(sharedUniforms) {
  const rand = mulberry32(421225);
  const group = new THREE.Group();
  group.name = "ornaments";

  const avoid = buildGarlandAvoidSamples();
  const TARGET_COUNT = 42;
  const orbs = [];

  for (let attempt = 0; attempt < 400 && orbs.length < TARGET_COUNT; attempt++) {
    const frac = (orbs.length + 0.5) / TARGET_COUNT;
    const u = THREE.MathUtils.clamp(frac + (rand() - 0.5) * 0.08, 0.04, 0.92);
    // Distribute evenly by cone surface area (more near base)
    const y = THREE.MathUtils.lerp(TREE_Y_MIN + 0.22, TREE_Y_MAX - 0.65, 1 - Math.sqrt(1 - u));
    const t = (y - TREE_Y_MIN) / (TREE_Y_MAX - TREE_Y_MIN);
    const radius = THREE.MathUtils.lerp(0.28, 0.165, t);
    const angle = attempt * GOLDEN_ANGLE + 1.1;
    const r = coneRadius(y) * 0.96 + radius * 0.42;
    const center = new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);

    // Avoid garland strand
    let tooClose = false;
    const minGarlandDist = radius + 0.17;
    for (let i = 0; i < avoid.length; i++) {
      if (center.distanceToSquared(avoid[i]) < minGarlandDist * minGarlandDist) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    // Avoid other orbs
    for (const o of orbs) {
      const minD = radius + o.radius + 0.18;
      if (center.distanceToSquared(o.center) < minD * minD) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    // ~58% ruby crimson, ~42% burnished warm gold
    const isRuby = rand() < 0.58;
    orbs.push({ center, radius, isRuby, phaseOff: rand() });
  }

  // 1. Merged shaded inner sphere mesh (NormalBlending + depthWrite: true)
  // Keeps ruby crimson pure instead of turning yellow-orange over additive green pine
  const sphereGeos = [];
  const capGeos = [];
  const baseSphere = new THREE.SphereGeometry(1, 14, 10);
  const baseCap = new THREE.CylinderGeometry(0.18, 0.24, 0.16, 8);

  for (const o of orbs) {
    const sg = baseSphere.clone();
    sg.scale(o.radius * 0.94, o.radius * 0.94, o.radius * 0.94);
    sg.translate(o.center.x, o.center.y, o.center.z);

    const count = sg.attributes.position.count;
    const kinds = new Float32Array(count);
    const centers = new Float32Array(count * 3);
    kinds.fill(o.isRuby ? 1.0 : 0.0);
    for (let i = 0; i < count; i++) {
      centers[i * 3] = o.center.x;
      centers[i * 3 + 1] = o.center.y;
      centers[i * 3 + 2] = o.center.z;
    }
    sg.setAttribute("aIsRuby", new THREE.BufferAttribute(kinds, 1));
    sg.setAttribute("aCenter", new THREE.BufferAttribute(centers, 3));
    sphereGeos.push(sg);

    // Tiny gold top cap
    const cg = baseCap.clone();
    cg.scale(o.radius, o.radius, o.radius);
    cg.translate(o.center.x, o.center.y + o.radius * 0.98, o.center.z);
    const cCount = cg.attributes.position.count;
    const cCenters = new Float32Array(cCount * 3);
    for (let i = 0; i < cCount; i++) {
      cCenters[i * 3] = o.center.x;
      cCenters[i * 3 + 1] = o.center.y;
      cCenters[i * 3 + 2] = o.center.z;
    }
    cg.setAttribute("aCenter", new THREE.BufferAttribute(cCenters, 3));
    capGeos.push(cg);
  }
  baseSphere.dispose();
  baseCap.dispose();

  const mergedSpheres = mergeBufferGeometries(sphereGeos);
  sphereGeos.forEach((g) => g.dispose());

  const innerMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aIsRuby;
      attribute vec3 aCenter;
      uniform float uPhase;
      uniform float uMirror;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying float vIsRuby;
      varying float vFade;
      ${GLSL_COMMON}

      void main() {
        vec3 offset = position - aCenter;
        vec3 swayedCenter = treeSway(aCenter, uPhase);
        vec3 p = swayedCenter + offset;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vNormalV = normalize(normalMatrix * normalize(offset));
        vViewDir = normalize(-mv.xyz);
        vIsRuby = aIsRuby;
        vFade = uMirror > 0.5 ? mirrorFade(max(0.0, aCenter.y)) : 1.0;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying float vIsRuby;
      varying float vFade;
      void main() {
        vec3 n = normalize(vNormalV);
        vec3 v = normalize(vViewDir);
        float ndv = abs(dot(n, v));
        float rim = pow(1.0 - ndv, 2.0);
        vec3 lightDir = normalize(vec3(0.35, 0.72, 0.6));
        float diff = max(0.0, dot(n, lightDir));
        float spec = pow(max(0.0, dot(reflect(-lightDir, n), v)), 16.0);

        vec3 rubyCore = vec3(0.68, 0.03, 0.04);
        vec3 rubyRim = vec3(1.85, 0.12, 0.12);
        vec3 goldCore = vec3(0.62, 0.36, 0.03);
        vec3 goldRim = vec3(1.78, 1.15, 0.18);

        vec3 base = mix(goldCore, rubyCore, vIsRuby);
        vec3 edge = mix(goldRim, rubyRim, vIsRuby);
        vec3 col = base * (0.62 + 0.62 * diff) + edge * (rim * 0.92 + spec * 0.65);
        gl_FragColor = vec4(col * vFade, 1.0);
      }
    `,
    depthWrite: true,
    depthTest: true,
    blending: THREE.NormalBlending,
  });

  const innerMesh = new THREE.Mesh(mergedSpheres, innerMat);
  innerMesh.renderOrder = 1;
  group.add(innerMesh);

  // Gold caps
  const mergedCaps = mergeBufferGeometries(capGeos);
  capGeos.forEach((g) => g.dispose());
  const capMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aCenter;
      uniform float uPhase;
      uniform float uMirror;
      varying float vFade;
      ${GLSL_COMMON}
      void main() {
        vec3 p = treeSway(aCenter, uPhase) + (position - aCenter);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        vFade = uMirror > 0.5 ? mirrorFade(max(0.0, aCenter.y)) : 1.0;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vFade;
      void main() {
        gl_FragColor = vec4(vec3(1.25, 0.96, 0.42) * vFade, 1.0);
      }
    `,
    depthWrite: true,
    depthTest: true,
  });
  const capMesh = new THREE.Mesh(mergedCaps, capMat);
  capMesh.renderOrder = 2;
  group.add(capMesh);

  // 2. Additive Fibonacci-sphere point shell for glowing rim sparkle
  const shellPos = [];
  const shellCenter = [];
  const shellCol = [];
  const shellSize = [];
  const shellPhase = [];

  for (const o of orbs) {
    const ptsPerOrb = Math.round(THREE.MathUtils.lerp(42, 72, (o.radius - 0.16) / 0.12));
    for (let i = 0; i < ptsPerOrb; i++) {
      const yLocal = 1 - ((i + 0.5) / ptsPerOrb) * 2;
      const rLocal = Math.sqrt(Math.max(0, 1 - yLocal * yLocal));
      const theta = i * GOLDEN_ANGLE;
      const nx = Math.cos(theta) * rLocal;
      const ny = yLocal;
      const nz = Math.sin(theta) * rLocal;

      shellPos.push(
        o.center.x + nx * o.radius * 1.03,
        o.center.y + ny * o.radius * 1.03,
        o.center.z + nz * o.radius * 1.03
      );
      shellCenter.push(o.center.x, o.center.y, o.center.z);
      if (o.isRuby) shellCol.push(1.42, 0.09, 0.11);
      else shellCol.push(1.38, 0.92, 0.18);
      shellSize.push(4.8 + rand() * 2.2);
      shellPhase.push(o.phaseOff + (i % 7) * 0.11);
    }
  }

  const shellGeo = new THREE.BufferGeometry();
  shellGeo.setAttribute("position", new THREE.Float32BufferAttribute(shellPos, 3));
  shellGeo.setAttribute("aCenter", new THREE.Float32BufferAttribute(shellCenter, 3));
  shellGeo.setAttribute("aColor", new THREE.Float32BufferAttribute(shellCol, 3));
  shellGeo.setAttribute("aSize", new THREE.Float32BufferAttribute(shellSize, 1));
  shellGeo.setAttribute("aPhaseOff", new THREE.Float32BufferAttribute(shellPhase, 1));

  const shellMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uResolution: sharedUniforms.uResolution,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aCenter;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhaseOff;
      uniform float uPhase;
      uniform vec2 uResolution;
      uniform float uMirror;
      varying vec3 vColor;
      varying float vFade;
      ${GLSL_COMMON}

      void main() {
        vec3 offset = position - aCenter;
        vec3 p = treeSway(aCenter, uPhase) + offset;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        vec3 nV = normalize(normalMatrix * normalize(offset));
        vec3 vV = normalize(-mv.xyz);
        float rim = pow(1.0 - abs(dot(nV, vV)), 1.35);
        float shimmer = 0.82 + 0.28 * sin(uPhase * TAU * 3.0 + aPhaseOff * TAU);

        float resScale = uResolution.y / 1920.0;
        gl_PointSize = max(1.6, aSize * resScale * (0.75 + 0.55 * rim) * (21.0 / max(1.0, -mv.z)));
        vColor = aColor * (0.35 + 1.05 * rim) * shimmer;
        vFade = uMirror > 0.5 ? mirrorFade(max(0.0, aCenter.y)) : 1.0;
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
        gl_FragColor = vec4(vColor * falloff * vFade * 1.55, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const shell = new THREE.Points(shellGeo, shellMat);
  shell.renderOrder = 3;
  group.add(shell);

  return group;
}
