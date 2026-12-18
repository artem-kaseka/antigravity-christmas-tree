<p align="center">
  <img src="assets/logo.svg" alt="Christmas Tree logo" width="72" height="72">
</p>

<h1 align="center">Antigravity Christmas Tree</h1>

<p align="center">
  A procedural, colored-ASCII glowing 3D Christmas tree sidecar panel for Google Antigravity.<br>
  Built with Three.js, custom GLSL shaders, and a synthesized looping Carol of the Bells soundtrack.
</p>

<p align="center">
  <img src="assets/preview.gif" alt="Christmas Tree sidecar panel running inside Antigravity" width="840">
</p>

## Install

Clone directly into your Antigravity plugins directory. The compiled sidecar bundle and audio file are included, so no `npm install` or build step is needed.

### macOS and Linux

```bash
git clone https://github.com/artem-kaseka/antigravity-christmas-tree.git ~/.gemini/config/plugins/christmas-tree
```

### Windows

```powershell
git clone https://github.com/artem-kaseka/antigravity-christmas-tree.git "$env:USERPROFILE\.gemini\config\plugins\christmas-tree"
```

After cloning, open **Plugins** in Antigravity to confirm **Christmas Tree** is enabled, then restart the desktop app if it does not show up yet. Once running, open the panel from the side pane or ask Antigravity to open the Christmas Tree panel.

## What is inside

- **Custom colored-ASCII shader pipeline:** Renders the 3D scene to a `HalfFloatType` target, runs a 5×5 bitmap glyph atlas in 6×6 cells using a 5-tap average and peak kernel, applies half-resolution `UnrealBloomPass` after the ASCII pass so the characters themselves emit glow, and finishes with subtle radial chromatic aberration and filmic roll-off.
- **Procedural 3D scene:** Eleven golden-angle phyllotaxis bough tiers with herringbone pine needles, a depth-only inner occlusion cone, a 5.5-turn glowing spiral garland with traveling light pulses, 42 ruby and warm-gold ornaments with solid inner spheres so crimson stays pure over green needles, two orthogonal faceted 5-pointed star toppers, six wrapped gifts with 4-loop bows, 1,520 cyclic snowflakes, and a mirrored floor reflection.
- **Native Antigravity fit:** Matches Antigravity's dark `#282b36` canvas with empty-pixel haze and grain clamped to zero, snaps the canvas to exact multiples of 6 px on resize, and adapts camera framing to narrow side panes.
- **Quiet controls and audio:** Compact speaker and play/pause icon buttons dim at rest and brighten on hover or focus. Clicking the speaker loops a seamless 12-second, 48 kHz stereo `carol-of-the-bells.wav` synthesized in pure Node.js using a cyclic ring buffer and hall reverb.
- **Accessible motion:** Respects `prefers-reduced-motion`, pauses automatically when the pane is hidden, and handles WebGL context loss and `HalfFloatType` fallback cleanly.

## Development

The source project lives in `sidecars/tree-panel/`.

```bash
cd sidecars/tree-panel
npm install
npm run dev       # local Vite dev server
npm run synth     # regenerate the 12-second Carol of the Bells WAV
npm run build     # rebuild dist/ served by server.mjs
```

### Deterministic MP4 capture

The project also includes a Playwright and `ffmpeg` capture script for rendering 12-second, 60 fps loops at `1080×1920` or `1080×1350` on a pure `#000000` background.

```bash
npm run record -- --stills-only   # fast 2s, 6s, and 10s QA PNGs
npm run record                    # 1080x1920 9:16 MP4
npm run record:4x5                # 1080x1350 4:5 MP4
```

## Project layout

```text
christmas-tree/
├── plugin.json                 # Antigravity plugin manifest
├── assets/
│   ├── logo.svg                # Plugin icon
│   └── preview.gif             # Animated UI preview
└── sidecars/
    └── tree-panel/
        ├── sidecar.json        # Sidecar panel registration
        ├── server.mjs          # Zero-dependency static server for dist/
        ├── dist/               # Prebuilt bundle and WAV for instant install
        ├── src/
        │   ├── main.js         # Renderer, composer, camera, audio loop
        │   ├── utils.js        # Seeded PRNG, curve helpers, shared GLSL
        │   ├── post/           # ASCII and finish shader passes
        │   └── scene/          # Tree, garland, ornaments, star, gifts, snow, floor
        └── scripts/
            ├── synthCarol.mjs  # Pure Node.js Carol of the Bells synthesizer
            └── record.mjs      # Deterministic 60 fps capture script
```

## License

MIT. See [LICENSE](LICENSE).
