import * as THREE from "three";

// 16 hand-crafted 5x5 monospace bitmap glyphs ordered by density:
// ' ' . , : - ; ~ / + = x o * % # @
const GLYPHS = [
  // ' '
  [
    ".....",
    ".....",
    ".....",
    ".....",
    ".....",
  ],
  // '.'
  [
    ".....",
    ".....",
    ".....",
    "..#..",
    ".....",
  ],
  // ','
  [
    ".....",
    ".....",
    ".....",
    "..#..",
    ".#...",
  ],
  // ':'
  [
    ".....",
    "..#..",
    ".....",
    "..#..",
    ".....",
  ],
  // '-'
  [
    ".....",
    ".....",
    ".###.",
    ".....",
    ".....",
  ],
  // ';'
  [
    ".....",
    "..#..",
    ".....",
    "..#..",
    ".#...",
  ],
  // '~'
  [
    ".....",
    ".#...",
    "#.#.#",
    "...#.",
    ".....",
  ],
  // '/'
  [
    "...#.",
    "...#.",
    "..#..",
    ".#...",
    ".#...",
  ],
  // '+'
  [
    ".....",
    "..#..",
    ".###.",
    "..#..",
    ".....",
  ],
  // '='
  [
    ".....",
    ".###.",
    ".....",
    ".###.",
    ".....",
  ],
  // 'x'
  [
    "#...#",
    ".#.#.",
    "..#..",
    ".#.#.",
    "#...#",
  ],
  // 'o'
  [
    ".....",
    ".###.",
    "#...#",
    "#...#",
    ".###.",
  ],
  // '*'
  [
    "..#..",
    "#.#.#",
    ".###.",
    "#.#.#",
    "..#..",
  ],
  // '%'
  [
    "##..#",
    "##.#.",
    "..#..",
    ".#.##",
    "#..##",
  ],
  // '#'
  [
    ".#.#.",
    "#####",
    ".#.#.",
    "#####",
    ".#.#.",
  ],
  // '@'
  [
    ".###.",
    "#...#",
    "#.###",
    "#.##.",
    ".###.",
  ],
];

const GLYPH_COUNT = GLYPHS.length;
const CELL = 6; // 5x5 glyph + 1px dark gutter on right and bottom
const ATLAS_W = GLYPH_COUNT * CELL;
const ATLAS_H = CELL;

function buildGlyphAtlas() {
  const data = new Uint8Array(ATLAS_W * ATLAS_H * 4);
  for (let g = 0; g < GLYPH_COUNT; g++) {
    const rows = GLYPHS[g];
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        if (rows[y][x] === "#") {
          const px = g * CELL + x;
          const py = y;
          const idx = (py * ATLAS_W + px) * 4;
          data[idx] = 255;
          data[idx + 1] = 255;
          data[idx + 2] = 255;
          data[idx + 3] = 255;
        }
      }
    }
  }
  const tex = new THREE.DataTexture(data, ATLAS_W, ATLAS_H, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createAsciiShader(width, height, cellSize = 6) {
  const atlas = buildGlyphAtlas();
  return {
    uniforms: {
      tDiffuse: { value: null },
      tAtlas: { value: atlas },
      uResolution: { value: new THREE.Vector2(width, height) },
      uCellSize: { value: cellSize },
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
      uniform sampler2D tAtlas;
      uniform vec2 uResolution;
      uniform float uCellSize;
      varying vec2 vUv;

      void main() {
        vec2 px = floor(vUv * uResolution);
        vec2 local = mod(px, uCellSize);
        float localX = local.x;
        // Flip Y so row 0 of bitmap atlas sits at the top of each cell
        float localY = (uCellSize - 1.0) - local.y;

        // 1px dark gutter on right and bottom of each 6x6 cell
        if (localX >= 5.0 || localY >= 5.0) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }

        vec2 cellIdx = floor(px / uCellSize);
        vec2 cellCenter = (cellIdx + 0.5) * uCellSize / uResolution;
        vec2 off = (uCellSize * 0.28) / uResolution;

        // 5-tap sub-cell kernel blending average and peak (0.45)
        vec3 c0 = texture2D(tDiffuse, cellCenter).rgb;
        vec3 c1 = texture2D(tDiffuse, clamp(cellCenter + vec2(-off.x, -off.y), 0.0, 1.0)).rgb;
        vec3 c2 = texture2D(tDiffuse, clamp(cellCenter + vec2( off.x, -off.y), 0.0, 1.0)).rgb;
        vec3 c3 = texture2D(tDiffuse, clamp(cellCenter + vec2(-off.x,  off.y), 0.0, 1.0)).rgb;
        vec3 c4 = texture2D(tDiffuse, clamp(cellCenter + vec2( off.x,  off.y), 0.0, 1.0)).rgb;

        vec3 avgCol = (c0 + c1 + c2 + c3 + c4) * 0.2;
        vec3 maxCol = max(c0, max(max(c1, c2), max(c3, c4)));
        vec3 col = mix(avgCol, maxCol, 0.45);

        float rec709 = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float maxCh = max(col.r, max(col.g, col.b));
        float lum = max(rec709, maxCh * 0.72);

        if (lum < 0.014) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }

        // Map luminance onto glyph index 1..15
        float normLum = clamp(pow(lum / 1.08, 0.78), 0.0, 1.0);
        float glyphIdx = clamp(floor(normLum * 14.999) + 1.0, 1.0, 15.0);

        // Sample exact texel center from 96x6 NearestFilter atlas
        vec2 atlasUv = vec2(
          (glyphIdx * 6.0 + localX + 0.5) / 96.0,
          (localY + 0.5) / 6.0
        );
        float mask = texture2D(tAtlas, atlasUv).r;

        // Preserve vivid source color, gentle warm-white lift only on extreme HDR cores
        float hdr = max(0.0, maxCh - 1.32);
        float whiteMix = clamp(hdr * 0.3, 0.0, 0.72);
        vec3 vivid = mix(col, vec3(1.0, 0.96, 0.87) * maxCh, whiteMix);

        gl_FragColor = vec4(vivid * mask, 1.0);
      }
    `,
  };
}
