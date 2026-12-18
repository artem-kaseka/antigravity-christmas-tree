import * as THREE from "three";
import { GLSL_COMMON, mergeBufferGeometries, mulberry32 } from "../utils.js";

const STAR_Y = 8.3;

function buildFacetedStar(rotY, outerR, innerR, depth) {
  const pts = [];
  const spikes = 5;
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0));
  }

  const frontApex = new THREE.Vector3(0, 0, depth);
  const backApex = new THREE.Vector3(0, 0, -depth);

  const positions = [];
  const radial = [];
  const ridgePositions = [];

  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const ra = i % 2 === 0 ? 1.0 : 0.45;
    const rb = (i + 1) % 2 === 0 ? 1.0 : 0.45;

    // Front facet
    positions.push(frontApex.x, frontApex.y, frontApex.z, a.x, a.y, a.z, b.x, b.y, b.z);
    radial.push(0.0, ra, rb);
    // Back facet
    positions.push(backApex.x, backApex.y, backApex.z, b.x, b.y, b.z, a.x, a.y, a.z);
    radial.push(0.0, rb, ra);

    // Perimeter and ridge lines
    ridgePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    ridgePositions.push(frontApex.x, frontApex.y, frontApex.z, a.x, a.y, a.z);
    ridgePositions.push(backApex.x, backApex.y, backApex.z, a.x, a.y, a.z);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("aRadial", new THREE.Float32BufferAttribute(radial, 1));
  geo.computeVertexNormals();
  geo.rotateY(rotY);

  const ridgeGeo = new THREE.BufferGeometry();
  ridgeGeo.setAttribute("position", new THREE.Float32BufferAttribute(ridgePositions, 3));
  ridgeGeo.rotateY(rotY);

  return { geo, ridgeGeo };
}

export function createStar(sharedUniforms) {
  const rand = mulberry32(777888);
  const group = new THREE.Group();
  group.name = "star";

  // Two orthogonal 3D-faceted 5-pointed stars sharing vertical axis at apex
  const s1 = buildFacetedStar(0, 0.78, 0.33, 0.17);
  const s2 = buildFacetedStar(Math.PI / 2, 0.78, 0.33, 0.17);

  const facetGeo = mergeBufferGeometries([s1.geo, s2.geo]);
  const ridgeGeo = mergeBufferGeometries([s1.ridgeGeo, s2.ridgeGeo]);
  s1.geo.dispose();
  s2.geo.dispose();
  s1.ridgeGeo.dispose();
  s2.ridgeGeo.dispose();

  const facetMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aRadial;
      uniform float uPhase;
      uniform float uMirror;
      varying float vRadial;
      varying float vPulse;
      varying vec3 vNormalV;
      varying float vFade;
      ${GLSL_COMMON}

      void main() {
        float pulse = 0.5 + 0.5 * sin(uPhase * 2.0 * TAU);
        float sc = 0.96 + 0.09 * pulse;
        vec3 anchor = vec3(0.0, ${STAR_Y.toFixed(2)}, 0.0);
        vec3 p = treeSway(anchor, uPhase) + position * sc;

        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        vRadial = aRadial;
        vPulse = pulse;
        vNormalV = normalize(normalMatrix * normal);
        vFade = uMirror > 0.5 ? mirrorFade(${STAR_Y.toFixed(2)}) : 1.0;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vRadial;
      varying float vPulse;
      varying vec3 vNormalV;
      varying float vFade;

      void main() {
        float facet = 0.72 + 0.32 * abs(dot(normalize(vNormalV), normalize(vec3(0.25, 0.45, 0.85))));
        vec3 core = vec3(1.92, 1.72, 1.24);
        vec3 tip = vec3(1.16, 0.68, 0.14);
        vec3 col = mix(core, tip, smoothstep(0.0, 1.0, vRadial));
        col *= facet * (0.9 + 0.22 * vPulse);
        gl_FragColor = vec4(col * vFade, 1.0);
      }
    `,
    side: THREE.DoubleSide,
    depthWrite: true,
    depthTest: true,
  });

  const facetMesh = new THREE.Mesh(facetGeo, facetMat);
  facetMesh.renderOrder = 3;
  group.add(facetMesh);

  const ridgeMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uPhase;
      uniform float uMirror;
      varying float vPulse;
      varying float vFade;
      ${GLSL_COMMON}
      void main() {
        float pulse = 0.5 + 0.5 * sin(uPhase * 2.0 * TAU);
        float sc = 0.96 + 0.09 * pulse;
        vec3 anchor = vec3(0.0, ${STAR_Y.toFixed(2)}, 0.0);
        vec3 p = treeSway(anchor, uPhase) + position * sc;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        vPulse = pulse;
        vFade = uMirror > 0.5 ? mirrorFade(${STAR_Y.toFixed(2)}) : 1.0;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vPulse;
      varying float vFade;
      void main() {
        vec3 col = vec3(1.55, 1.18, 0.48) * (0.82 + 0.22 * vPulse);
        gl_FragColor = vec4(col * vFade, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const ridges = new THREE.LineSegments(ridgeGeo, ridgeMat);
  ridges.renderOrder = 4;
  group.add(ridges);

  // Bright core points + delicate halo rays
  const rayPos = [];
  const rayCol = [];
  const raySize = [];

  for (let i = 0; i < 64; i++) {
    const r = Math.pow(rand(), 1.8) * 0.42;
    const th = rand() * Math.PI * 2;
    const ph = Math.acos(2 * rand() - 1);
    rayPos.push(
      Math.sin(ph) * Math.cos(th) * r,
      Math.cos(ph) * r,
      Math.sin(ph) * Math.sin(th) * r
    );
    rayCol.push(2.1, 1.9, 1.38);
    raySize.push(8.5 + (1 - r / 0.42) * 10.0);
  }

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const len = i % 2 === 0 ? 1.18 : 0.78;
    for (let s = 1; s <= 6; s++) {
      const f = s / 6;
      rayPos.push(Math.cos(a) * len * f, Math.sin(a) * len * f, 0);
      const fade = (1 - f) * 0.55;
      rayCol.push(1.4 * fade, 1.1 * fade, 0.52 * fade);
      raySize.push(4.5 * (1 - f * 0.5));
    }
  }

  const rayGeo = new THREE.BufferGeometry();
  rayGeo.setAttribute("position", new THREE.Float32BufferAttribute(rayPos, 3));
  rayGeo.setAttribute("aColor", new THREE.Float32BufferAttribute(rayCol, 3));
  rayGeo.setAttribute("aSize", new THREE.Float32BufferAttribute(raySize, 1));

  const rayMat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uResolution: sharedUniforms.uResolution,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      uniform float uPhase;
      uniform vec2 uResolution;
      uniform float uMirror;
      varying vec3 vColor;
      varying float vFade;
      ${GLSL_COMMON}
      void main() {
        float pulse = 0.5 + 0.5 * sin(uPhase * 2.0 * TAU);
        float sc = 0.96 + 0.09 * pulse;
        vec3 anchor = vec3(0.0, ${STAR_Y.toFixed(2)}, 0.0);
        vec3 p = treeSway(anchor, uPhase) + position * sc;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float resScale = uResolution.y / 1920.0;
        gl_PointSize = max(1.8, aSize * resScale * (21.0 / max(1.0, -mv.z)));
        vColor = aColor * (0.85 + 0.28 * pulse);
        vFade = uMirror > 0.5 ? mirrorFade(${STAR_Y.toFixed(2)}) : 1.0;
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
        gl_FragColor = vec4(vColor * falloff * vFade * 0.48, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const rays = new THREE.Points(rayGeo, rayMat);
  rays.renderOrder = 4;
  group.add(rays);

  return group;
}
