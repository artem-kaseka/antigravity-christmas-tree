import * as THREE from "three";

export function createFinishShader(bgColor = new THREE.Vector3(0, 0, 0)) {
  return {
    uniforms: {
      tDiffuse: { value: null },
      uFrame: { value: 0.0 },
      uBgColor: { value: bgColor },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uFrame;
      uniform vec3 uBgColor;
      varying vec2 vUv;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      void main() {
        vec2 centered = vUv - 0.5;
        float dist = length(centered);
        // Subtle radial chromatic aberration (0.0012), near zero at center
        vec2 ca = centered * (0.0012 * pow(dist * 1.414, 1.65));

        float r = texture2D(tDiffuse, clamp(vUv + ca, 0.0, 1.0)).r;
        float g = texture2D(tDiffuse, vUv).g;
        float b = texture2D(tDiffuse, clamp(vUv - ca, 0.0, 1.0)).b;
        vec3 col = vec3(r, g, b);

        // Soft filmic roll-off
        col = col / (1.0 + col * 0.22);

        // Gentle edge vignette
        float vig = smoothstep(1.08, 0.34, dist);
        col *= mix(0.76, 1.0, vig);

        // Deterministic frame-seeded film grain (0.019)
        float frameSeed = mod(uFrame, 720.0);
        float grain = hash12(gl_FragCoord.xy + vec2(frameSeed * 17.3, frameSeed * 31.7)) - 0.5;
        float bgLum = length(uBgColor);

        if (bgLum > 0.01) {
          // Gate faint bloom haze and grain to zero on empty background pixels so edges match app UI cleanly
          float maxRaw = max(col.r, max(col.g, col.b));
          float signal = smoothstep(0.018, 0.085, maxRaw);
          col *= signal;
          col = max(vec3(0.0), col + grain * 0.012 * signal);
          float maxCh = max(col.r, max(col.g, col.b));
          float cover = smoothstep(0.0, 0.52, maxCh);
          gl_FragColor = vec4(uBgColor * (1.0 - cover * 0.94) + col, 1.0);
        } else {
          col = max(vec3(0.0), col + grain * 0.019 * (0.35 + 0.65 * clamp(dot(col, vec3(0.333)) * 2.5, 0.0, 1.0)));
          gl_FragColor = vec4(col, 1.0);
        }
      }
    `,
  };
}
