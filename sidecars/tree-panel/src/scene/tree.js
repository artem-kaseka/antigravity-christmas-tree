import * as THREE from "three";
import {
  GLSL_COMMON,
  GOLDEN_ANGLE,
  TREE_Y_MAX,
  TREE_Y_MIN,
  coneRadius,
  mulberry32,
} from "../utils.js";

export function createTree(sharedUniforms) {
  const rand = mulberry32(20261225);
  const group = new THREE.Group();
  group.name = "tree";

  // 1. Depth-only inner occlusion cone (0.58x cone radius, swaying in lockstep)
  const coneSegY = 24;
  const coneSegR = 32;
  const conePos = [];
  const coneIdx = [];
  for (let iy = 0; iy <= coneSegY; iy++) {
    const v = iy / coneSegY;
    const y = THREE.MathUtils.lerp(TREE_Y_MIN + 0.05, TREE_Y_MAX - 0.12, v);
    const r = Math.max(0.03, coneRadius(y) * 0.58);
    for (let ir = 0; ir <= coneSegR; ir++) {
      const a = (ir / coneSegR) * Math.PI * 2;
      conePos.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
  }
  for (let iy = 0; iy < coneSegY; iy++) {
    for (let ir = 0; ir < coneSegR; ir++) {
      const a = iy * (coneSegR + 1) + ir;
      const b = a + coneSegR + 1;
      const c = b + 1;
      const d = a + 1;
      coneIdx.push(a, d, b, b, d, c);
    }
  }
  const occluderGeo = new THREE.BufferGeometry();
  occluderGeo.setAttribute("position", new THREE.Float32BufferAttribute(conePos, 3));
  occluderGeo.setIndex(coneIdx);

  const occluderMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uPhase;
      ${GLSL_COMMON}
      void main() {
        vec3 p = treeSway(position, uPhase);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      void main() {
        gl_FragColor = vec4(0.0);
      }
    `,
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
  });

  const occluder = new THREE.Mesh(occluderGeo, occluderMat);
  occluder.renderOrder = 0;
  group.add(occluder);

  // 2. Pine needle points + woody spines
  const needlePositions = [];
  const needleColors = [];
  const needleSizes = [];
  const needleCurlAmp = [];
  const spinePositions = [];
  const spineColors = [];

  const cDeep = new THREE.Color().setRGB(0.04, 0.24, 0.1, THREE.LinearSRGBColorSpace);
  const cMid = new THREE.Color().setRGB(0.07, 0.62, 0.24, THREE.LinearSRGBColorSpace);
  const cBright = new THREE.Color().setRGB(0.16, 0.96, 0.36, THREE.LinearSRGBColorSpace);
  const cTipWarm = new THREE.Color().setRGB(0.42, 1.05, 0.42, THREE.LinearSRGBColorSpace);
  const tmpColor = new THREE.Color();

  const TIERS = 11;

  for (let tier = 0; tier < TIERS; tier++) {
    const tv = tier / (TIERS - 1);
    const tierY = THREE.MathUtils.lerp(TREE_Y_MIN, TREE_Y_MAX - 0.16, tv);
    const tierR = coneRadius(tierY);
    const boughsInTier = Math.max(5, Math.round(THREE.MathUtils.lerp(13, 5, tv)));
    const tierAngleOffset = tier * GOLDEN_ANGLE * 2.0;

    for (let b = 0; b < boughsInTier; b++) {
      const angle =
        tierAngleOffset +
        (b / boughsInTier) * Math.PI * 2 +
        (rand() - 0.5) * 0.24;
      const boughLen = tierR * (0.9 + rand() * 0.2);
      const yJitter = (rand() - 0.5) * 0.18 * (1 - tv * 0.5);
      const startY = tierY + yJitter;

      const dirX = Math.cos(angle);
      const dirZ = Math.sin(angle);
      const sideX = -dirZ;
      const sideZ = dirX;

      const droop = (0.34 + rand() * 0.16) * (1 - tv * 0.62);
      const upturn = 0.22 * (1 - tv * 0.35);

      const segs = 14;
      let prevX = 0;
      let prevY = startY + 0.12;
      let prevZ = 0;

      for (let s = 1; s <= segs; s++) {
        const u = s / segs;
        const r = boughLen * u;
        // Sweep downward then gently upturn at tip
        const arch = -droop * Math.sin(u * Math.PI * 0.82) + upturn * Math.pow(u, 2.4);
        const cx = dirX * r;
        const cy = startY + arch;
        const cz = dirZ * r;

        if (s > 1) {
          spinePositions.push(prevX, prevY, prevZ, cx, cy, cz);
          const spIntensity = THREE.MathUtils.lerp(0.14, 0.05, u);
          spineColors.push(
            0.38 * spIntensity, 0.22 * spIntensity, 0.1 * spIntensity,
            0.32 * spIntensity, 0.19 * spIntensity, 0.09 * spIntensity
          );
        }
        prevX = cx;
        prevY = cy;
        prevZ = cz;

        // Herringbone lateral needle twigs
        const twigSpread = (0.28 + 0.32 * Math.sin(u * Math.PI * 0.9)) * (1 - tv * 0.55);
        const twigsHere = Math.max(4, Math.round(THREE.MathUtils.lerp(11, 5, tv) * (0.65 + u * 0.65)));

        for (let k = 0; k < twigsHere; k++) {
          const side = k % 2 === 0 ? 1 : -1;
          const v = 0.15 + rand() * 0.85;
          const lateral = side * twigSpread * v * (0.75 + rand() * 0.5);
          const forward = twigSpread * v * 0.52 * (0.6 + rand() * 0.5);
          const vert = (rand() - 0.42) * 0.16 * (1 - tv * 0.4) + v * 0.04;

          const px = cx + sideX * lateral + dirX * forward;
          const py = Math.max(0.2, cy + vert);
          const pz = cz + sideZ * lateral + dirZ * forward;

          needlePositions.push(px, py, pz);

          // Radial exposure: dark interior, bright lush scalloped outer tips
          const radial = THREE.MathUtils.clamp(u * 0.78 + v * 0.32 + tv * 0.08, 0, 1);
          let intensity;
          if (radial < 0.48) {
            tmpColor.copy(cDeep).lerp(cMid, radial / 0.48);
            intensity = THREE.MathUtils.lerp(0.18, 0.42, radial / 0.48);
          } else if (radial < 0.82) {
            const m = (radial - 0.48) / 0.34;
            tmpColor.copy(cMid).lerp(cBright, m);
            intensity = THREE.MathUtils.lerp(0.42, 0.88, m);
          } else {
            const m = (radial - 0.82) / 0.18;
            tmpColor.copy(cBright).lerp(cTipWarm, m);
            intensity = THREE.MathUtils.lerp(0.88, 1.28, m);
          }

          // Subtle bough-tip scallop lift and inner-tier shadow
          const jitter = 0.84 + rand() * 0.32;
          needleColors.push(
            tmpColor.r * intensity * jitter,
            tmpColor.g * intensity * jitter,
            tmpColor.b * intensity * jitter
          );
          needleSizes.push(THREE.MathUtils.lerp(5.2, 8.2, radial) * (0.85 + rand() * 0.45));
          needleCurlAmp.push(0.015 + u * 0.045 * (1 - tv * 0.4));
        }
      }
    }
  }

  // 3. Outer scalloped phyllotaxis fill (defines the crisp evergreen contour)
  const FILL_COUNT = 4600;
  for (let i = 0; i < FILL_COUNT; i++) {
    const u = i / FILL_COUNT;
    const y = THREE.MathUtils.lerp(TREE_Y_MIN - 0.04, TREE_Y_MAX - 0.06, Math.pow(u, 0.78));
    const baseR = coneRadius(y);
    const angle = i * GOLDEN_ANGLE;
    const scallop = 0.88 + 0.16 * Math.sin(angle * 7.0 + u * 28.0);
    const radialFrac = 0.72 + Math.pow(rand(), 0.7) * 0.32;
    const r = baseR * scallop * radialFrac;

    const px = Math.cos(angle) * r;
    const py = y + (rand() - 0.5) * 0.14;
    const pz = Math.sin(angle) * r;

    needlePositions.push(px, py, pz);
    const bright = THREE.MathUtils.clamp((radialFrac - 0.68) / 0.36, 0, 1);
    tmpColor.copy(cMid).lerp(cTipWarm, bright);
    const intensity = THREE.MathUtils.lerp(0.28, 1.08, bright) * (0.82 + rand() * 0.34);
    needleColors.push(tmpColor.r * intensity, tmpColor.g * intensity, tmpColor.b * intensity);
    needleSizes.push(5.6 + bright * 3.4);
    needleCurlAmp.push(0.02 + bright * 0.038);
  }

  // 4. Upright crown leader tuft (y = 7.55 .. 8.26)
  const CROWN_COUNT = 220;
  for (let i = 0; i < CROWN_COUNT; i++) {
    const u = rand();
    const y = THREE.MathUtils.lerp(7.52, 8.22, u);
    const maxR = THREE.MathUtils.lerp(0.32, 0.04, u);
    const r = Math.sqrt(rand()) * maxR;
    const a = rand() * Math.PI * 2;
    needlePositions.push(Math.cos(a) * r, y, Math.sin(a) * r);
    tmpColor.copy(cMid).lerp(cBright, u);
    const intensity = THREE.MathUtils.lerp(0.45, 0.72, u);
    needleColors.push(tmpColor.r * intensity, tmpColor.g * intensity, tmpColor.b * intensity);
    needleSizes.push(4.0 + rand() * 1.8);
    needleCurlAmp.push(0.014);
  }

  const needleGeo = new THREE.BufferGeometry();
  needleGeo.setAttribute("position", new THREE.Float32BufferAttribute(needlePositions, 3));
  needleGeo.setAttribute("aColor", new THREE.Float32BufferAttribute(needleColors, 3));
  needleGeo.setAttribute("aSize", new THREE.Float32BufferAttribute(needleSizes, 1));
  needleGeo.setAttribute("aCurlAmp", new THREE.Float32BufferAttribute(needleCurlAmp, 1));

  const needleMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uResolution: sharedUniforms.uResolution,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aCurlAmp;
      uniform float uPhase;
      uniform vec2 uResolution;
      uniform float uMirror;
      varying vec3 vColor;
      varying float vFade;
      ${GLSL_COMMON}

      void main() {
        vec3 p = treeSway(position, uPhase);
        p += curlNoisePeriodic(position * 0.9, uPhase) * aCurlAmp;
        float fade = uMirror > 0.5 ? mirrorFade(max(0.0, position.y)) : 1.0;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        float resScale = uResolution.y / 1920.0;
        gl_PointSize = max(1.6, aSize * resScale * (21.0 / max(1.0, -mv.z)));
        vColor = aColor;
        vFade = fade;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vFade;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r2 = dot(d, d);
        if (r2 > 0.25) discard;
        float falloff = exp(-r2 * 9.0);
        gl_FragColor = vec4(vColor * falloff * vFade * 0.62, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const needles = new THREE.Points(needleGeo, needleMat);
  needles.renderOrder = 2;
  group.add(needles);

  // Woody spines
  const spineGeo = new THREE.BufferGeometry();
  spineGeo.setAttribute("position", new THREE.Float32BufferAttribute(spinePositions, 3));
  spineGeo.setAttribute("aColor", new THREE.Float32BufferAttribute(spineColors, 3));

  const spineMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      uniform float uPhase;
      uniform float uMirror;
      varying vec3 vColor;
      varying float vFade;
      ${GLSL_COMMON}
      void main() {
        vec3 p = treeSway(position, uPhase);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        vColor = aColor;
        vFade = uMirror > 0.5 ? mirrorFade(max(0.0, position.y)) : 1.0;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vFade;
      void main() {
        gl_FragColor = vec4(vColor * vFade, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const spines = new THREE.LineSegments(spineGeo, spineMat);
  spines.renderOrder = 2;
  group.add(spines);

  // 5. Warm cedar trunk (y = 0 .. 2.65)
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.34, 2.65, 16, 8);
  trunkGeo.translate(0, 1.325, 0);
  const trunkMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uPhase;
      uniform float uMirror;
      varying vec3 vNormalW;
      varying vec3 vPos;
      varying float vFade;
      ${GLSL_COMMON}
      void main() {
        vec3 p = treeSway(position, uPhase);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vPos = position;
        vFade = uMirror > 0.5 ? mirrorFade(max(0.0, position.y)) : 1.0;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vPos;
      varying float vFade;
      void main() {
        vec3 n = normalize(vNormalW);
        float light = 0.38 + 0.45 * max(0.0, n.y * 0.5 + 0.5);
        float bark = 0.85 + 0.15 * sin(atan(vPos.z, vPos.x) * 14.0 + vPos.y * 3.0);
        vec3 cedar = vec3(0.42, 0.21, 0.09) * light * bark;
        gl_FragColor = vec4(cedar * vFade, 1.0);
      }
    `,
    depthWrite: true,
    depthTest: true,
  });

  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.renderOrder = 1;
  group.add(trunk);

  return group;
}
