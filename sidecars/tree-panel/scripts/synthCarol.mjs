import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = dirname(__dirname);

const SAMPLE_RATE = 48000;
const DURATION_SEC = 12.0;
const TOTAL_SAMPLES = Math.round(SAMPLE_RATE * DURATION_SEC); // 576,000 exact
const NUM_CHANNELS = 2;

const BAR_SEC = 0.75; // 16 bars = 12.000 s (80 BPM dotted-half in 3/4)
const BEAT_SEC = BAR_SEC / 3; // 0.25 s per quarter note

const bufL = new Float64Array(TOTAL_SAMPLES);
const bufR = new Float64Array(TOTAL_SAMPLES);

const NOTE_SEMITONES = {
  C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4,
  F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9,
  "A#": 10, Bb: 10, B: 11,
};

function noteFreq(name) {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Invalid note: ${name}`);
  const midi = (Number(m[2]) + 1) * 12 + NOTE_SEMITONES[m[1]];
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function addStereo(sampleIndex, l, r) {
  const i = ((sampleIndex % TOTAL_SAMPLES) + TOTAL_SAMPLES) % TOTAL_SAMPLES;
  bufL[i] += l;
  bufR[i] += r;
}

// Silver celesta / bell voice (softens upper inharmonic partials above 600 Hz)
function playBell(startSec, note, vel = 0.5, pan = 0.0, decayMul = 1.0) {
  const f0 = noteFreq(note);
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const durSec = Math.min(3.4, 2.2 * decayMul);
  const len = Math.round(durSec * SAMPLE_RATE);

  const highSoften = f0 > 600 ? Math.max(0.28, 600 / f0) : 1.0;
  const partials = [
    { ratio: 1.0, amp: 1.0, decay: 1.15 * decayMul },
    { ratio: 2.0, amp: 0.42 * highSoften, decay: 0.62 * decayMul },
    { ratio: 3.01, amp: 0.16 * highSoften * highSoften, decay: 0.34 * decayMul },
    { ratio: 4.18, amp: 0.065 * highSoften * highSoften, decay: 0.19 * decayMul },
    { ratio: 5.43, amp: 0.025 * highSoften * highSoften, decay: 0.11 * decayMul },
  ];

  const panAngle = (pan + 1) * 0.25 * Math.PI;
  const gL = Math.cos(panAngle) * vel * 0.22;
  const gR = Math.sin(panAngle) * vel * 0.22;
  const attackSamples = Math.round(0.0045 * SAMPLE_RATE);

  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const attack = i < attackSamples ? i / attackSamples : 1.0;
    const tailFade = i > len - 1200 ? (len - i) / 1200 : 1.0;
    let s = 0;
    for (let p = 0; p < partials.length; p++) {
      const part = partials[p];
      if (f0 * part.ratio > 15500) continue;
      s += Math.sin(2 * Math.PI * f0 * part.ratio * t) * part.amp * Math.exp(-t / part.decay);
    }
    const sample = s * attack * tailFade;
    addStereo(startIdx + i, sample * gL, sample * gR);
  }
}

// Resonant tubular bass chime
function playBassChime(startSec, note, vel = 0.6) {
  const f0 = noteFreq(note);
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const durSec = 2.8;
  const len = Math.round(durSec * SAMPLE_RATE);

  const partials = [
    { ratio: 1.0, amp: 1.0, decay: 1.55 },
    { ratio: 2.0, amp: 0.34, decay: 0.95 },
    { ratio: 2.76, amp: 0.14, decay: 0.45 },
    { ratio: 4.07, amp: 0.05, decay: 0.24 },
  ];

  const attackSamples = Math.round(0.012 * SAMPLE_RATE);
  const gain = vel * 0.2;

  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const attack = i < attackSamples ? i / attackSamples : 1.0;
    const tailFade = i > len - 1800 ? (len - i) / 1800 : 1.0;
    let s = 0;
    for (const part of partials) {
      s += Math.sin(2 * Math.PI * f0 * part.ratio * t) * part.amp * Math.exp(-t / part.decay);
    }
    const sample = s * attack * tailFade * gain;
    addStereo(startIdx + i, sample, sample);
  }
}

// Warm low-passed background pad spanning the whole seamless loop
function addWarmPad(startSec, durSec, notes, vel = 0.16) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(durSec * SAMPLE_RATE);
  const fade = Math.round(0.32 * SAMPLE_RATE);

  for (const note of notes) {
    const f0 = noteFreq(note);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      let env = 1.0;
      if (i < fade) env = 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
      else if (i > len - fade) env = 0.5 - 0.5 * Math.cos((Math.PI * (len - i)) / fade);

      // Gentle detuned pair for subtle stereo warmth
      const l = (Math.sin(2 * Math.PI * f0 * 0.9985 * t) + 0.28 * Math.sin(4 * Math.PI * f0 * t)) * 0.5;
      const r = (Math.sin(2 * Math.PI * f0 * 1.0015 * t) + 0.28 * Math.sin(4 * Math.PI * f0 * t)) * 0.5;
      const g = (vel / notes.length) * env * 0.14;
      addStereo(startIdx + i, l * g, r * g);
    }
  }
}

// 3/4 Shchedryk motif rhythm: quarter (0), eighth (1.0), eighth (1.5), quarter (2.0)
function playMotif(bar, n1, n2, n3, n4, vel, pan, decayMul = 0.85) {
  const b0 = bar * BAR_SEC;
  playBell(b0 + 0.0 * BEAT_SEC, n1, vel * 1.0, pan, decayMul);
  playBell(b0 + 1.0 * BEAT_SEC, n2, vel * 0.82, pan + 0.06, decayMul * 0.8);
  playBell(b0 + 1.5 * BEAT_SEC, n3, vel * 0.88, pan - 0.04, decayMul * 0.8);
  playBell(b0 + 2.0 * BEAT_SEC, n4, vel * 0.92, pan, decayMul * 0.95);
}

// === Arrangement: Carol of the Bells (Shchedryk) in G minor, 16 bars ===

// Phrase 1 (bars 0..3): iconic Bb4-A4-Bb4-G4 ostinato intro + high octave sparkle
for (let bar = 0; bar < 4; bar++) {
  const vel = 0.48 + bar * 0.06;
  playMotif(bar, "Bb4", "A4", "Bb4", "G4", vel, -0.18, 0.85);
  if (bar >= 2) {
    playBell(bar * BAR_SEC + 0.0, "Bb5", 0.34, 0.32, 1.15);
    playBell(bar * BAR_SEC + 1.5 * BEAT_SEC, "G5", 0.24, 0.22, 0.95);
  }
}
addWarmPad(0, 4 * BAR_SEC, ["G3", "Bb3", "D4"], 0.14);

// Phrase 2 (bars 4..7): D5-C5-D5-Bb4 melody in thirds over descending G-F-Eb-D bass
const bassP2 = ["G2", "F2", "Eb2", "D2"];
const padP2 = [
  ["G3", "Bb3", "D4"],
  ["F3", "A3", "D4"],
  ["Eb3", "G3", "Bb3"],
  ["D3", "F#3", "A3"],
];
for (let i = 0; i < 4; i++) {
  const bar = 4 + i;
  playMotif(bar, "Bb4", "A4", "Bb4", "G4", 0.56, -0.28, 0.82);
  playMotif(bar, "D5", "C5", "D5", "Bb4", 0.62, 0.24, 0.95);
  playBassChime(bar * BAR_SEC, bassP2[i], 0.58);
  addWarmPad(bar * BAR_SEC, BAR_SEC + 0.18, padP2[i], 0.18);
}

// Phrase 3 (bars 8..11): climax
// G5-G5-F5-Eb5 | D5-D5-C5-Bb4 | C5-C5-D5-C5 | Bb4-A4-Bb4-G4
const climaxBars = [
  ["G5", "G5", "F5", "Eb5", "G2", ["G3", "Bb3", "D4"]],
  ["D5", "D5", "C5", "Bb4", "F2", ["F3", "Bb3", "D4"]],
  ["C5", "C5", "D5", "C5", "Eb2", ["Eb3", "G3", "C4"]],
  ["Bb4", "A4", "Bb4", "G4", "D2", ["D3", "G3", "Bb3"]],
];
for (let i = 0; i < 4; i++) {
  const bar = 8 + i;
  const [n1, n2, n3, n4, bass, pad] = climaxBars[i];
  playMotif(bar, n1, n2, n3, n4, 0.72, 0.16, 1.1);
  playMotif(bar, "Bb4", "A4", "Bb4", "G4", 0.44, -0.34, 0.72);
  // Subtle sparkle pulse
  playBell(bar * BAR_SEC + 0.0, "G6", i === 0 ? 0.22 : 0.12, -0.1, 0.9);
  playBassChime(bar * BAR_SEC, bass, 0.72);
  addWarmPad(bar * BAR_SEC, BAR_SEC + 0.18, pad, 0.24);
}

// Phrase 4 (bars 12..15): descending turnaround resolving smoothly back to G minor
const bassP4 = ["C2", "G2", "D2", "D2"];
const topP4 = [
  ["C5", "Bb4", "C5", "G4"],
  ["Bb4", "A4", "Bb4", "G4"],
  ["A4", "G4", "A4", "F#4"],
  ["Bb4", "A4", "Bb4", "G4"],
];
for (let i = 0; i < 4; i++) {
  const bar = 12 + i;
  const fadeVel = lerp(0.64, 0.5, i / 3);
  playMotif(bar, ...topP4[i], fadeVel, 0.12, 0.95);
  playMotif(bar, "Bb4", "A4", "Bb4", "G4", 0.46, -0.22, 0.85);
  playBassChime(bar * BAR_SEC, bassP4[i], 0.56 - i * 0.08);
  addWarmPad(
    bar * BAR_SEC,
    BAR_SEC + 0.2,
    i === 2 ? ["D3", "F#3", "A3"] : ["G3", "Bb3", "D4"],
    0.19 - i * 0.02
  );
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// === Cyclic multi-tap stereo hall reverb with gentle low-pass damping ===
const wetL = new Float64Array(TOTAL_SAMPLES);
const wetR = new Float64Array(TOTAL_SAMPLES);

const TAPS_L = [
  [0.043, 0.34], [0.089, 0.28], [0.151, 0.22], [0.227, 0.18],
  [0.331, 0.14], [0.463, 0.11], [0.641, 0.08], [0.887, 0.055],
  [1.193, 0.038], [1.571, 0.024],
];
const TAPS_R = [
  [0.053, 0.34], [0.103, 0.28], [0.173, 0.22], [0.257, 0.18],
  [0.373, 0.14], [0.509, 0.11], [0.701, 0.08], [0.953, 0.055],
  [1.277, 0.038], [1.663, 0.024],
];

for (const [sec, gain] of TAPS_L) {
  const d = Math.round(sec * SAMPLE_RATE);
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const src = (i - d + TOTAL_SAMPLES) % TOTAL_SAMPLES;
    wetL[i] += (bufL[src] * 0.72 + bufR[src] * 0.28) * gain;
  }
}
for (const [sec, gain] of TAPS_R) {
  const d = Math.round(sec * SAMPLE_RATE);
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const src = (i - d + TOTAL_SAMPLES) % TOTAL_SAMPLES;
    wetR[i] += (bufR[src] * 0.72 + bufL[src] * 0.28) * gain;
  }
}

// Pre-warmed 1-pole cyclic low-pass damping on reverb tail (~3.2 kHz cutoff)
const rc = 1 / (2 * Math.PI * 3200);
const dt = 1 / SAMPLE_RATE;
const alpha = dt / (rc + dt);

let lpL = 0;
let lpR = 0;
// Pre-warm pass (0.5 s) so filter state is exact at sample 0
const warmSamples = Math.round(0.5 * SAMPLE_RATE);
for (let i = TOTAL_SAMPLES - warmSamples; i < TOTAL_SAMPLES; i++) {
  lpL += alpha * (wetL[i] - lpL);
  lpR += alpha * (wetR[i] - lpR);
}
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  lpL += alpha * (wetL[i] - lpL);
  lpR += alpha * (wetR[i] - lpR);
  bufL[i] = bufL[i] * 0.74 + lpL * 0.42;
  bufR[i] = bufR[i] * 0.74 + lpR * 0.42;
}

// Soft-limit and normalize to ~ -0.8 dBFS (0.912)
let peak = 0;
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  bufL[i] = Math.tanh(bufL[i] * 1.15);
  bufR[i] = Math.tanh(bufR[i] * 1.15);
  peak = Math.max(peak, Math.abs(bufL[i]), Math.abs(bufR[i]));
}
const targetPeak = Math.pow(10, -0.8 / 20);
const norm = peak > 0 ? targetPeak / peak : 1.0;

// Encode 48 kHz stereo 16-bit PCM WAV
const bytesPerSample = 2;
const blockAlign = NUM_CHANNELS * bytesPerSample;
const byteRate = SAMPLE_RATE * blockAlign;
const dataSize = TOTAL_SAMPLES * blockAlign;
const wav = Buffer.alloc(44 + dataSize);

wav.write("RIFF", 0);
wav.writeUInt32LE(36 + dataSize, 4);
wav.write("WAVE", 8);
wav.write("fmt ", 12);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); // PCM
wav.writeUInt16LE(NUM_CHANNELS, 22);
wav.writeUInt32LE(SAMPLE_RATE, 24);
wav.writeUInt32LE(byteRate, 28);
wav.writeUInt16LE(blockAlign, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(dataSize, 40);

let offset = 44;
for (let i = 0; i < TOTAL_SAMPLES; i++) {
  const sL = Math.max(-1, Math.min(1, bufL[i] * norm));
  const sR = Math.max(-1, Math.min(1, bufR[i] * norm));
  wav.writeInt16LE(Math.round(sL * 32767), offset);
  wav.writeInt16LE(Math.round(sR * 32767), offset + 2);
  offset += 4;
}

const demoDir = join(rootDir, "demo");
const publicDir = join(rootDir, "public");
mkdirSync(demoDir, { recursive: true });
mkdirSync(publicDir, { recursive: true });

const demoWav = join(demoDir, "carol-of-the-bells.wav");
const publicWav = join(publicDir, "carol-of-the-bells.wav");
writeFileSync(demoWav, wav);
copyFileSync(demoWav, publicWav);

console.log(`Synthesized ${demoWav} (${TOTAL_SAMPLES} samples, ${DURATION_SEC.toFixed(3)} s, peak ${(peak * norm).toFixed(4)})`);
