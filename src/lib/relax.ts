"use client";

/**
 * Relax sound engine — synthesized nature scenes with the Web Audio API.
 * No network, no licensing: rain, thunder, campfire, waterfall, ocean and
 * wind are generated procedurally and can be mixed together.
 */

export type RelaxScene = "rain" | "thunder" | "fire" | "waterfall" | "ocean" | "wind";

interface SceneNodes {
  gain: GainNode;
  stops: Array<() => void>;
}

let ctx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
const active = new Map<RelaxScene, SceneNodes>();
const volumes = new Map<RelaxScene, number>();

function ensureCtx(): AudioContext {
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new Ctor();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function getNoiseBuffer(c: AudioContext): AudioBuffer {
  if (noiseBuffer) return noiseBuffer;
  const len = c.sampleRate * 2;
  noiseBuffer = c.createBuffer(1, len, c.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  let brown = 0;
  for (let i = 0; i < len; i += 1) {
    const white = Math.random() * 2 - 1;
    brown = (brown + 0.02 * white) / 1.02;
    data[i] = white * 0.6 + brown * 2.4;
  }
  return noiseBuffer;
}

function noiseSource(c: AudioContext): AudioBufferSourceNode {
  const src = c.createBufferSource();
  src.buffer = getNoiseBuffer(c);
  src.loop = true;
  return src;
}

/** slow LFO wired to a gain/audio param */
function lfo(c: AudioContext, target: AudioParam, freq: number, depth: number, base: number): () => void {
  const osc = c.createOscillator();
  osc.frequency.value = freq;
  const g = c.createGain();
  g.gain.value = depth;
  target.value = base;
  osc.connect(g).connect(target);
  osc.start();
  return () => {
    try {
      osc.stop();
      osc.disconnect();
      g.disconnect();
    } catch {
      // already stopped
    }
  };
}

// --- scene builders -----------------------------------------------------------

function buildRain(c: AudioContext, out: GainNode): SceneNodes {
  const src = noiseSource(c);
  const hp = c.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 500;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 7000;
  const g = c.createGain();
  g.gain.value = 0.5;
  src.connect(hp).connect(lp).connect(g).connect(out);
  src.start();
  const stopLfo = lfo(c, g.gain, 0.15, 0.08, 0.5);
  return { gain: g, stops: [() => src.stop(), stopLfo] };
}

function buildWind(c: AudioContext, out: GainNode): SceneNodes {
  const src = noiseSource(c);
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 420;
  lp.Q.value = 1.2;
  const g = c.createGain();
  g.gain.value = 0.7;
  src.connect(lp).connect(g).connect(out);
  src.start();
  const stopF = lfo(c, lp.frequency, 0.09, 240, 420);
  const stopG = lfo(c, g.gain, 0.06, 0.25, 0.65);
  return { gain: g, stops: [() => src.stop(), stopF, stopG] };
}

function buildOcean(c: AudioContext, out: GainNode): SceneNodes {
  const src = noiseSource(c);
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 900;
  const g = c.createGain();
  g.gain.value = 0.45;
  src.connect(lp).connect(g).connect(out);
  src.start();
  // big slow waves
  const stopG = lfo(c, g.gain, 0.08, 0.3, 0.5);
  const stopF = lfo(c, lp.frequency, 0.08, 500, 900);
  return { gain: g, stops: [() => src.stop(), stopG, stopF] };
}

function buildWaterfall(c: AudioContext, out: GainNode): SceneNodes {
  const src = noiseSource(c);
  const hp = c.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 900;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 9000;
  const g = c.createGain();
  g.gain.value = 0.55;
  src.connect(hp).connect(lp).connect(g).connect(out);
  src.start();
  return { gain: g, stops: [() => src.stop()] };
}

function buildFire(c: AudioContext, out: GainNode): SceneNodes {
  // warm low bed of noise + random crackle pops
  const src = noiseSource(c);
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 700;
  const g = c.createGain();
  g.gain.value = 0.5;
  src.connect(lp).connect(g).connect(out);
  src.start();
  const stopG = lfo(c, g.gain, 0.5, 0.12, 0.5);

  let timer: ReturnType<typeof setTimeout> | null = null;
  const crackle = () => {
    if (!ctx) return;
    const pop = c.createBufferSource();
    pop.buffer = getNoiseBuffer(c);
    pop.playbackRate.value = 0.8 + Math.random() * 1.6;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1800 + Math.random() * 2600;
    bp.Q.value = 6;
    const env = c.createGain();
    const t = c.currentTime;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.12 + Math.random() * 0.3, t + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.09 + Math.random() * 0.1);
    pop.connect(bp).connect(env).connect(out);
    pop.start(t, Math.random() * 1.5, 0.2);
    pop.stop(t + 0.3);
    timer = setTimeout(crackle, 120 + Math.random() * 900);
  };
  crackle();

  return {
    gain: g,
    stops: [
      () => src.stop(),
      stopG,
      () => {
        if (timer) clearTimeout(timer);
      },
    ],
  };
}

function buildThunder(c: AudioContext, out: GainNode): SceneNodes {
  // quiet rain bed + random deep rumbles
  const rainNodes = buildRain(c, out);
  rainNodes.gain.gain.value = 0.3;

  let timer: ReturnType<typeof setTimeout> | null = null;
  const rumble = () => {
    if (!ctx) return;
    const src = noiseSource(c);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 90 + Math.random() * 60;
    const env = c.createGain();
    const t = c.currentTime;
    const dur = 2.5 + Math.random() * 3;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.5 + Math.random() * 0.5, t + 0.25);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(lp).connect(env).connect(out);
    src.start(t, Math.random());
    src.stop(t + dur + 0.2);
    timer = setTimeout(rumble, 6000 + Math.random() * 16000);
  };
  rumble();

  return {
    gain: rainNodes.gain,
    stops: [
      ...rainNodes.stops,
      () => {
        if (timer) clearTimeout(timer);
      },
    ],
  };
}

const BUILDERS: Record<RelaxScene, (c: AudioContext, out: GainNode) => SceneNodes> = {
  rain: buildRain,
  thunder: buildThunder,
  fire: buildFire,
  waterfall: buildWaterfall,
  ocean: buildOcean,
  wind: buildWind,
};

// --- public api ----------------------------------------------------------------

export function isSceneActive(scene: RelaxScene): boolean {
  return active.has(scene);
}

export function anySceneActive(): boolean {
  return active.size > 0;
}

export function setSceneVolume(scene: RelaxScene, volume: number): void {
  const clamped = Math.max(0, Math.min(1, volume));
  volumes.set(scene, clamped);
  const nodes = active.get(scene);
  if (nodes && ctx) {
    nodes.gain.gain.setTargetAtTime(clamped, ctx.currentTime, 0.08);
  }
}

export function setSceneActive(scene: RelaxScene, on: boolean): void {
  if (on && !active.has(scene)) {
    const c = ensureCtx();
    const master = c.createGain();
    const vol = volumes.get(scene) ?? 0.8;
    master.gain.value = vol;
    master.connect(c.destination);
    const nodes = BUILDERS[scene](c, master);
    active.set(scene, nodes);
  } else if (!on) {
    stopScene(scene);
  }
}

function stopScene(scene: RelaxScene): void {
  const nodes = active.get(scene);
  if (!nodes) return;
  active.delete(scene);
  for (const stop of nodes.stops) {
    try {
      stop();
    } catch {
      // already stopped
    }
  }
  try {
    nodes.gain.disconnect();
  } catch {
    // fine
  }
}

export function stopAllScenes(): void {
  for (const scene of [...active.keys()]) stopScene(scene);
}
