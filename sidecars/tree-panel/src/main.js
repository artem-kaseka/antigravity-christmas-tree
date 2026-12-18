import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

import { createAsciiShader } from "./post/asciiPass.js";
import { createFinishShader } from "./post/finishPass.js";
import { createFloorSheen } from "./scene/floor.js";
import { createGarland } from "./scene/garland.js";
import { createGifts } from "./scene/gifts.js";
import { createOrnaments } from "./scene/ornaments.js";
import { createSnow } from "./scene/snow.js";
import { createStar } from "./scene/star.js";
import { createTree } from "./scene/tree.js";
import { FPS, LOOP_DURATION, TOTAL_FRAMES, createMirrorClone } from "./utils.js";

const params = new URLSearchParams(window.location.search);
const isRecord = params.get("record") === "1";
const is4x5 = params.get("aspect") === "4x5";
const useAppBg = !isRecord || params.get("bg") === "app";
const CELL_SIZE = 6;
const APP_BG = new THREE.Vector3(40 / 255, 43 / 255, 54 / 255); // #282b36 Antigravity canvas

const rootEl = document.documentElement;
if (isRecord) rootEl.dataset.record = "true";
if (useAppBg) rootEl.style.setProperty("--bg", "#282b36");
if (is4x5) rootEl.dataset.aspect = "4x5";

const stage = document.getElementById("stage");
const canvas = document.getElementById("webgl");
const soundBtn = document.getElementById("sound-btn");
const pauseBtn = document.getElementById("pause-btn");
const errBox = document.getElementById("err-box");

function showError(msg) {
  console.error("[ascii-tree]", msg);
  if (errBox) {
    errBox.textContent = String(msg);
    errBox.style.display = "block";
  }
}

window.addEventListener("error", (ev) => showError(ev.error?.stack || ev.message));
window.addEventListener("unhandledrejection", (ev) => showError(ev.reason?.stack || ev.reason));
canvas.addEventListener("webglcontextlost", (ev) => ev.preventDefault());

const CAMERA_CFG = is4x5
  ? { orbitRadius: 19.6, cameraY: 4.75, lookY: 3.55 }
  : { orbitRadius: 21.8, cameraY: 4.95, lookY: 3.25 };

const customW = Number(params.get("w") || 0);
const customH = Number(params.get("h") || 0);
const RECORD_W = customW >= CELL_SIZE * 16 ? Math.floor(customW / CELL_SIZE) * CELL_SIZE : 1080;
const RECORD_H = customH >= CELL_SIZE * 16 ? Math.floor(customH / CELL_SIZE) * CELL_SIZE : (is4x5 ? 1350 : 1920);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: isRecord,
  });
} catch {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    preserveDrawingBuffer: isRecord,
  });
}
renderer.setClearColor(0x000000, 1);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(38, RECORD_W / RECORD_H, 0.2, 80);
const lookTarget = new THREE.Vector3(0, CAMERA_CFG.lookY, 0);

const sharedUniforms = {
  uPhase: { value: 0.0 },
  uResolution: { value: new THREE.Vector2(RECORD_W, RECORD_H) },
};

// Build world group (mirrored across y = 0)
const world = new THREE.Group();
world.name = "world";
world.add(createTree(sharedUniforms));
world.add(createGarland(sharedUniforms));
world.add(createOrnaments(sharedUniforms));
world.add(createStar(sharedUniforms));
world.add(createGifts(sharedUniforms));
world.add(createSnow(sharedUniforms));
scene.add(world);

// Mirrored obsidian floor reflection (scale.y = -1)
const reflection = createMirrorClone(world, sharedUniforms);
scene.add(reflection);

// Subtle additive contact sheen at y = 0
scene.add(createFloorSheen());

// Post-processing: HalfFloatType RT -> Render -> ASCII -> Bloom -> Finish
let renderWidth = RECORD_W;
let renderHeight = RECORD_H;

const gl = renderer.getContext();
const supportsHalfFloat =
  renderer.capabilities.isWebGL2
    ? Boolean(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))
    : Boolean(gl.getExtension("OES_texture_half_float") && gl.getExtension("EXT_color_buffer_half_float"));

const renderTarget = new THREE.WebGLRenderTarget(renderWidth, renderHeight, {
  type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
  format: THREE.RGBAFormat,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthBuffer: true,
  stencilBuffer: false,
});

const composer = new EffectComposer(renderer, renderTarget);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const asciiPass = new ShaderPass(createAsciiShader(renderWidth, renderHeight, CELL_SIZE));
composer.addPass(asciiPass);

// Half-resolution bloom in interactive mode cuts fragment work by 4x with identical soft glow
const bloomDiv = isRecord && !useAppBg ? 1 : 2;
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(Math.max(1, Math.floor(renderWidth / bloomDiv)), Math.max(1, Math.floor(renderHeight / bloomDiv))),
  0.52,
  0.42,
  0.16
);
composer.addPass(bloomPass);

const bgVec = useAppBg ? APP_BG.clone() : new THREE.Vector3(0, 0, 0);
const finishPass = new ShaderPass(createFinishShader(bgVec));
composer.addPass(finishPass);

function snapToCell(px) {
  return Math.max(CELL_SIZE * 16, Math.floor(px / CELL_SIZE) * CELL_SIZE);
}

let activeOrbitRadius = CAMERA_CFG.orbitRadius;
let activeCameraY = CAMERA_CFG.cameraY;
let allocatedW = 0;
let allocatedH = 0;

function applyInteractiveFraming(aspect) {
  if (aspect < 0.54) {
    activeOrbitRadius = CAMERA_CFG.orbitRadius * Math.max(0.92, 0.435 / aspect);
    activeCameraY = 5.15;
    lookTarget.y = 4.2;
  } else if (aspect > 0.85) {
    activeOrbitRadius = Math.max(17.8, CAMERA_CFG.orbitRadius * 0.9);
    activeCameraY = 4.65;
    lookTarget.y = 3.55;
  } else {
    activeOrbitRadius = CAMERA_CFG.orbitRadius * 0.96;
    activeCameraY = CAMERA_CFG.cameraY;
    lookTarget.y = 3.7;
  }
}

function updateSize() {
  if (isRecord) {
    renderWidth = RECORD_W;
    renderHeight = RECORD_H;
    canvas.style.width = customW ? "100%" : `${RECORD_W}px`;
    canvas.style.height = customH ? "100%" : `${RECORD_H}px`;
    if (customW && customH) {
      applyInteractiveFraming(renderWidth / renderHeight);
    } else {
      activeOrbitRadius = CAMERA_CFG.orbitRadius;
      activeCameraY = CAMERA_CFG.cameraY;
      lookTarget.y = CAMERA_CFG.lookY;
    }
  } else {
    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const physW = snapToCell(rect.width * dpr);
    const physH = snapToCell(rect.height * dpr);
    renderWidth = physW;
    renderHeight = physH;
    canvas.style.width = `${physW / dpr}px`;
    canvas.style.height = `${physH / dpr}px`;
    applyInteractiveFraming(renderWidth / renderHeight);
  }

  if (renderWidth === allocatedW && renderHeight === allocatedH) return false;
  allocatedW = renderWidth;
  allocatedH = renderHeight;

  renderer.setSize(renderWidth, renderHeight, false);
  composer.setSize(renderWidth, renderHeight);
  bloomPass.setSize(
    Math.max(1, Math.floor(renderWidth / bloomDiv)),
    Math.max(1, Math.floor(renderHeight / bloomDiv))
  );

  sharedUniforms.uResolution.value.set(renderWidth, renderHeight);
  asciiPass.uniforms.uResolution.value.set(renderWidth, renderHeight);

  camera.aspect = renderWidth / renderHeight;
  camera.updateProjectionMatrix();
  return true;
}

function renderAt(phase, frameNumber) {
  const p = ((phase % 1) + 1) % 1;
  sharedUniforms.uPhase.value = p;
  finishPass.uniforms.uFrame.value = frameNumber;

  const phi = p * Math.PI * 2;
  camera.position.set(
    Math.sin(phi) * activeOrbitRadius,
    activeCameraY,
    Math.cos(phi) * activeOrbitRadius
  );
  camera.lookAt(lookTarget);

  composer.render();
}

// Seamless Web Audio loop for Carol of the Bells (optional in interactive mode)
let audioCtx = null;
let audioBuffer = null;
let audioSource = null;
let audioGain = null;
let soundEnabled = false;
let soundLoading = false;

async function startAudio(currentPhase) {
  if (soundLoading) return;
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
      audioGain = audioCtx.createGain();
      audioGain.gain.value = 0.0;
      audioGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === "suspended") {
      await audioCtx.resume();
    }
    if (!audioBuffer) {
      soundLoading = true;
      const wavUrl = new URL("carol-of-the-bells.wav", window.location.href).href;
      const resp = await fetch(wavUrl);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const arr = await resp.arrayBuffer();
      audioBuffer = await audioCtx.decodeAudioData(arr);
      soundLoading = false;
    }
    stopAudioNode();
    audioSource = audioCtx.createBufferSource();
    audioSource.buffer = audioBuffer;
    audioSource.loop = true;
    audioSource.connect(audioGain);

    const offset = ((currentPhase % 1) + 1) % 1 * LOOP_DURATION;
    audioSource.start(0, offset % audioBuffer.duration);

    const now = audioCtx.currentTime;
    audioGain.gain.cancelScheduledValues(now);
    audioGain.gain.setValueAtTime(audioGain.gain.value, now);
    audioGain.gain.linearRampToValueAtTime(0.65, now + 0.18);
  } catch (err) {
    soundLoading = false;
    soundEnabled = false;
    soundBtn.setAttribute("aria-pressed", "false");
    soundBtn.dataset.active = "false";
    console.error("Failed to start audio:", err);
  }
}

function stopAudioNode() {
  if (!audioSource) return;
  try {
    audioSource.stop();
    audioSource.disconnect();
  } catch {
    // Already stopped.
  }
  audioSource = null;
}

function stopAudio() {
  if (!audioCtx || !audioGain) {
    stopAudioNode();
    return;
  }
  const now = audioCtx.currentTime;
  audioGain.gain.cancelScheduledValues(now);
  audioGain.gain.setValueAtTime(audioGain.gain.value, now);
  audioGain.gain.linearRampToValueAtTime(0.0, now + 0.12);
  setTimeout(stopAudioNode, 140);
}

// State & lifecycle
updateSize();

if (isRecord) {
  window.__ASCII_TREE__ = {
    LOOP_DURATION,
    FPS,
    TOTAL_FRAMES,
    width: RECORD_W,
    height: RECORD_H,
    renderFrame(frameIndex, totalFrames = TOTAL_FRAMES) {
      const idx = ((frameIndex % totalFrames) + totalFrames) % totalFrames;
      renderAt(idx / totalFrames, idx);
    },
  };
  renderAt(0, 0);
} else {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let paused = reducedMotion.matches;
  let elapsedSec = 2.0; // Start at flattering 60-degree angle
  let lastNow = 0;
  let rafId = 0;

  function syncPauseUi() {
    pauseBtn.setAttribute("aria-label", paused ? "Play animation" : "Pause animation");
    pauseBtn.dataset.active = String(paused);
    if (paused) {
      stopLoop();
      if (soundEnabled) stopAudio();
    } else if (!document.hidden) {
      startLoop();
      if (soundEnabled) startAudio(elapsedSec / LOOP_DURATION);
    }
  }

  function tick(now) {
    const dt = lastNow ? Math.min((now - lastNow) / 1000, 0.05) : 0;
    lastNow = now;
    elapsedSec = (elapsedSec + dt) % LOOP_DURATION;
    const phase = elapsedSec / LOOP_DURATION;
    const frame = Math.floor(phase * TOTAL_FRAMES);
    renderAt(phase, frame);
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (rafId || paused || document.hidden) return;
    lastNow = 0;
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (!rafId) return;
    cancelAnimationFrame(rafId);
    rafId = 0;
  }

  pauseBtn.addEventListener("click", () => {
    paused = !paused;
    syncPauseUi();
  });

  soundBtn.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    soundBtn.setAttribute("aria-pressed", String(soundEnabled));
    soundBtn.dataset.active = String(soundEnabled);
    if (soundEnabled && !paused) {
      startAudio(elapsedSec / LOOP_DURATION);
    } else {
      stopAudio();
    }
  });

  reducedMotion.addEventListener("change", (ev) => {
    paused = ev.matches;
    syncPauseUi();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopLoop();
      if (soundEnabled) stopAudio();
    } else {
      if (!paused) {
        startLoop();
        if (soundEnabled) startAudio(elapsedSec / LOOP_DURATION);
      }
    }
  });

  const ro = new ResizeObserver(() => {
    if (updateSize()) {
      renderAt(elapsedSec / LOOP_DURATION, Math.floor((elapsedSec / LOOP_DURATION) * TOTAL_FRAMES));
    }
  });
  ro.observe(stage);

  renderAt(elapsedSec / LOOP_DURATION, Math.floor((elapsedSec / LOOP_DURATION) * TOTAL_FRAMES));
  syncPauseUi();
}
