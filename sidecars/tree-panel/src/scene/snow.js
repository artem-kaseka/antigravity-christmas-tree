import * as THREE from "three";
import { GLSL_COMMON, mulberry32 } from "../utils.js";

export function createSnow(sharedUniforms) {
  const rand = mulberry32(12252026);
  const COUNT = 1520;

  const basePos = new Float32Array(COUNT * 3);
  const birth = new Float32Array(COUNT);
  const sizes = new Float32Array(COUNT);
  const warmMix = new Float32Array(COUNT);

  for (let i = 0; i < COUNT; i++) {
    const r = 1.2 + Math.sqrt(rand()) * 11.5;
    const a = rand() * Math.PI * 2;
    basePos[i * 3] = Math.cos(a) * r;
    basePos[i * 3 + 1] = 8.4 + rand() * 3.8; // spawn height
    basePos[i * 3 + 2] = Math.sin(a) * r;
    birth[i] = rand();
    sizes[i] = 2.8 + Math.pow(rand(), 1.8) * 2.8;
    warmMix[i] = rand();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(basePos, 3));
  geo.setAttribute("aBirth", new THREE.BufferAttribute(birth, 1));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aWarm", new THREE.BufferAttribute(warmMix, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uPhase: sharedUniforms.uPhase,
      uResolution: sharedUniforms.uResolution,
      uMirror: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aBirth;
      attribute float aSize;
      attribute float aWarm;
      uniform float uPhase;
      uniform vec2 uResolution;
      uniform float uMirror;
      varying float vAlpha;
      varying float vWarm;
      ${GLSL_COMMON}

      void main() {
        float age = fract(uPhase + aBirth);
        // Ease gently downward to y = 0.04
        float fall = 1.0 - pow(1.0 - age, 1.35);
        float y = mix(position.y, 0.04, fall);

        // Periodic curl-noise drift that calms as flakes settle
        float calm = smoothstep(0.04, 2.2, y);
        vec3 drift = curlNoisePeriodic(vec3(position.x * 0.25, y * 0.28 + aBirth * 6.0, position.z * 0.25), uPhase);
        vec3 p = vec3(position.x + drift.x * 0.56 * calm, y, position.z + drift.z * 0.56 * calm);

        // Smooth fade to 0 at both age = 0 and age = 1 for zero loop-seam popping
        float lifeFade = smoothstep(0.0, 0.14, age) * smoothstep(1.0, 0.84, age);
        float mFade = uMirror > 0.5 ? mirrorFade(max(0.0, y)) : 1.0;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        float resScale = uResolution.y / 1920.0;
        gl_PointSize = max(1.4, aSize * resScale * (21.0 / max(2.0, -mv.z)));
        vAlpha = lifeFade * mFade * (0.52 + 0.32 * calm);
        vWarm = aWarm;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vWarm;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r2 = dot(d, d);
        if (r2 > 0.25) discard;
        float falloff = exp(-r2 * 12.0);
        vec3 col = mix(vec3(0.86, 0.92, 1.0), vec3(1.0, 0.94, 0.82), vWarm);
        gl_FragColor = vec4(col * falloff * vAlpha * 1.48, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const snow = new THREE.Points(geo, mat);
  snow.name = "snow";
  snow.renderOrder = 5;
  snow.frustumCulled = false;
  return snow;
}
