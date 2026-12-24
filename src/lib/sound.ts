import { readPrefs } from "./prefs";

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

/** A short filtered noise burst: the "wood on wood" click. */
function knock(at: number, gain: number, freq: number) {
  if (!ctx) return;
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.12, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.012));
  }
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = freq;
  filter.Q.value = 1.4;
  const vol = ctx.createGain();
  vol.gain.value = gain;
  src.connect(filter).connect(vol).connect(ctx.destination);
  src.start(ctx.currentTime + at);
}

function tone(freq: number, at: number, length: number, gain: number, type: OscillatorType = "triangle") {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  vol.gain.setValueAtTime(gain, ctx.currentTime + at);
  vol.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + length);
  osc.connect(vol).connect(ctx.destination);
  osc.start(ctx.currentTime + at);
  osc.stop(ctx.currentTime + at + length);
}

export type Sound = "move" | "capture" | "castle" | "check" | "promote" | "start" | "win" | "lose" | "wrong" | "premove" | "tick";

export function play(sound: Sound) {
  if (!readPrefs().sound) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    if (sound === "move") knock(0, 1.3, 1100);
    else if (sound === "capture") {
      knock(0, 2.2, 1900);
      knock(0.025, 1.2, 800);
    } else if (sound === "castle") {
      knock(0, 1.2, 1100);
      knock(0.11, 1.2, 950);
    } else if (sound === "check") {
      knock(0, 1.6, 1500);
      tone(660, 0.02, 0.16, 0.12);
    } else if (sound === "promote") [520, 780].forEach((f, i) => tone(f, i * 0.07, 0.18, 0.14));
    else if (sound === "start") [440, 660].forEach((f, i) => tone(f, i * 0.1, 0.16, 0.12, "sine"));
    else if (sound === "win") [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.25, 0.14, "sine"));
    else if (sound === "lose") [392, 330, 262].forEach((f, i) => tone(f, i * 0.13, 0.28, 0.14, "sine"));
    else if (sound === "wrong") tone(130, 0, 0.22, 0.18, "sawtooth");
    else if (sound === "premove") knock(0, 0.7, 2400);
    else if (sound === "tick") tone(1200, 0, 0.04, 0.08, "square");
  } catch {
    // audio is optional
  }
}
