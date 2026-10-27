// Procedural score + sound design for the showreel → out/audio.wav
// 120 BPM, locked to the same timeline as index.html (1 beat = 0.5s).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SR = 48000, DUR = 15, N = SR * DUR;
const L = new Float32Array(N), R = new Float32Array(N);      // dry bus
const SL = new Float32Array(N), SRb = new Float32Array(N);    // reverb send
const PAD = new Float32Array(N), BASS = new Float32Array(N);  // sidechained buses
const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const prog = (t, a, b) => clamp((t - a) / (b - a));
const outQuart = (x) => 1 - Math.pow(1 - x, 4);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
let seed = 7;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const noise = () => rnd() * 2 - 1;

function put(i, v, pan = 0, send = 0) {
  if (i < 0 || i >= N) return;
  const a = (pan + 1) * Math.PI / 4, l = Math.cos(a), r = Math.sin(a);
  L[i] += v * l; R[i] += v * r;
  if (send) { SL[i] += v * l * send; SRb[i] += v * r * send; }
}
// TPT state-variable filter
function svf() {
  let ic1 = 0, ic2 = 0;
  return (x, fc, q, mode) => {
    const g = Math.tan(Math.PI * Math.min(fc, SR * .45) / SR), k = 1 / q;
    const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
    return mode === 'lp' ? v2 : mode === 'bp' ? v1 : x - k * v1 - v2;
  };
}
const blep = (t, dt) => t < dt ? (t /= dt, t + t - t * t - 1) : t > 1 - dt ? (t = (t - 1) / dt, t * t + t + t + 1) : 0;

/* ---------------- instruments ---------------- */
function kick(t0, amp = 1, pan = 0) {
  let ph = 0;
  for (let n = 0; n < SR * .5; n++) {
    const t = n / SR, f = 44 + 130 * Math.exp(-t * 32);
    ph += TAU * f / SR;
    const v = Math.tanh((Math.sin(ph) * Math.exp(-t * 6.5) + noise() * Math.exp(-t * 500) * .35) * 1.6) * amp;
    put(Math.round(t0 * SR) + n, v, pan);
  }
}
function sub(t0, f0, f1, dur, amp) {
  let ph = 0;
  for (let n = 0; n < SR * dur; n++) {
    const t = n / SR, f = f1 + (f0 - f1) * Math.exp(-t * 3.5);
    ph += TAU * f / SR;
    put(Math.round(t0 * SR) + n, Math.sin(ph) * amp * Math.min(1, t * 200) * Math.exp(-t * 3 / dur), 0, .1);
  }
}
function crack(t0, amp) {
  const bp = svf(), hp = svf();
  for (let n = 0; n < SR * .9; n++) {
    const t = n / SR, x = noise();
    const v = bp(x, 1700, .9, 'bp') * Math.exp(-t * 9) * 1.4 + hp(x, 6000, .7, 'hp') * Math.exp(-t * 28) * .6;
    put(Math.round(t0 * SR) + n, v * amp, (rnd() - .5) * .3, .55);
  }
}
function hat(t0, amp, decay = .035, pan = .25) {
  const hp = svf();
  for (let n = 0; n < SR * decay * 6; n++) {
    const t = n / SR;
    put(Math.round(t0 * SR) + n, hp(noise(), 8200, .8, 'hp') * Math.exp(-t / decay) * amp, pan, .12);
  }
}
function clap(t0, amp) {
  const bp = svf();
  for (let n = 0; n < SR * .4; n++) {
    const t = n / SR;
    const env = (t < .028 ? Math.exp(-((t % .009) * 260)) : 0) + Math.exp(-(t - .028) * 22) * (t >= .028 ? 1 : 0);
    put(Math.round(t0 * SR) + n, bp(noise(), 1500, 1.1, 'bp') * env * amp, -.1, .45);
  }
}
function snare(t0, amp, bright = 0) {
  const bp = svf();
  let ph = 0;
  for (let n = 0; n < SR * .16; n++) {
    const t = n / SR; ph += TAU * 190 / SR;
    const v = bp(noise(), 1800 + bright * 4000, .9, 'bp') * Math.exp(-t * 26) + Math.sin(ph) * Math.exp(-t * 40) * .4;
    put(Math.round(t0 * SR) + n, v * amp, (rnd() - .5) * .4, .3);
  }
}
// noise whoosh / riser with a swept resonant band-pass
function whoosh(t0, dur, f0, f1, amp, p0 = 0, p1 = 0, shape = 'swell', q = 1.6) {
  const bp = svf();
  for (let n = 0; n < SR * dur; n++) {
    const p = n / (SR * dur);
    const fc = f0 * Math.pow(f1 / f0, p);
    const env = shape === 'riser' ? Math.pow(p, 2.6) : shape === 'suck' ? Math.pow(p, 4) : Math.pow(Math.sin(Math.PI * p), 1.6);
    put(Math.round(t0 * SR) + n, bp(noise(), fc, q, 'bp') * env * amp, lerp(p0, p1, p), .3);
  }
}
// FM bell / glass tone
function bell(t0, freq, amp, pan = 0, dur = 2.4, ratio = 3.5) {
  let pc = 0, pm = 0;
  for (let n = 0; n < SR * dur; n++) {
    const t = n / SR;
    pm += TAU * freq * ratio / SR; pc += TAU * freq / SR;
    const idx = 2.6 * Math.exp(-t * 7) + .25;
    const v = Math.sin(pc + idx * Math.sin(pm)) * Math.min(1, t * 300) * Math.exp(-t * 2.4 / (dur / 2.4));
    put(Math.round(t0 * SR) + n, v * amp, pan, .65);
  }
}
function tick(t0, amp, freq = 3200, pan = 0) {
  let ph = 0;
  for (let n = 0; n < SR * .02; n++) {
    const t = n / SR; ph += TAU * freq / SR;
    put(Math.round(t0 * SR) + n, (Math.sin(ph) * .7 + noise() * .3) * Math.exp(-t * 420) * amp, pan, .08);
  }
}
function glitch(t0, dur, amp) {
  let hold = 0, cnt = 0;
  const bp = svf();
  for (let n = 0; n < SR * dur; n++) {
    if (cnt-- <= 0) { hold = rnd() < .5 ? -1 : 1; cnt = 6 + Math.floor(rnd() * 40); }
    const p = n / (SR * dur);
    put(Math.round(t0 * SR) + n, bp(hold, 900 + 3000 * rnd(), .7, 'bp') * amp * (1 - p * .5), (rnd() - .5) * 1.4, .1);
  }
}
function flap(t0, amp, pan) {
  let ph = 0;
  for (let n = 0; n < SR * .09; n++) {
    const t = n / SR; ph += TAU * (150 + 380 * Math.exp(-t * 60)) / SR;
    put(Math.round(t0 * SR) + n, (Math.sin(ph) * Math.exp(-t * 45) + noise() * Math.exp(-t * 300) * .4) * amp, pan, .25);
  }
}
function sparkle(t0, dur, amp, pan = 0) {
  const hp = svf();
  for (let n = 0; n < SR * dur; n++) {
    const p = n / (SR * dur);
    put(Math.round(t0 * SR) + n, hp(noise(), 9000, .6, 'hp') * Math.pow(Math.sin(Math.PI * p), 2) * amp * (rnd() < .08 ? 3 : 1), pan + Math.sin(p * 9) * .4, .5);
  }
}

/* ---------------- score ---------------- */
const KICKS = [3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5];
const BIG = [2.0, 12.5];
const duck = (t) => {
  let g = 1;
  for (const k of [...KICKS, ...BIG]) { const d = t - k; if (d >= 0 && d < .5) g -= (k === 2 || k === 12.5 ? .75 : .5) * Math.exp(-d / .12); }
  return Math.max(.2, g);
};

// pad: detuned poly-BLEP saws through a swept low-pass
const CHORDS = [
  [0.0, 2.0, [38, 45, 50], 1.4, .02, .8],
  [2.0, 4.0, [38, 45, 53, 60, 64], .02, .3, 1],
  [4.0, 6.0, [34, 41, 50, 57, 60], .12, .3, 1],
  [6.0, 8.0, [41, 48, 55, 57, 64], .12, .3, 1],
  [8.0, 10.0, [36, 43, 50, 52, 55], .12, .3, 1],
  [10.0, 12.0, [38, 45, 53, 60, 64], .12, .3, 1],
  [12.0, 12.42, [33, 40, 45, 50, 52], .08, .02, 1],
  [12.5, 15.0, [38, 45, 54, 61, 64, 69], .01, .01, 1.15],
];
for (const [t0, t1, notes, att, rel, gain] of CHORDS) {
  for (const m of notes) for (const det of [-.11, 0, .09]) {
    const f = mtof(m + det), dt = f / SR;
    let p = rnd();
    const pan = det < 0 ? -.6 : det > 0 ? .6 : 0;
    for (let n = Math.round(t0 * SR); n < Math.min(N, Math.round((t1 + rel) * SR)); n++) {
      const t = n / SR;
      p += dt; if (p >= 1) p -= 1;
      const env = Math.min(1, (t - t0) / att) * (t > t1 ? 1 - (t - t1) / rel : 1);
      const v = (2 * p - 1 - blep(p, dt)) * env * gain * .02;
      PAD[n] += v * (1 + pan * .0);  // mono pad bus, widened later by the reverb
    }
  }
}
const padCut = (t) => {
  if (t < 2) return 220 * Math.pow(900 / 220, t / 2);
  if (t < 3.5) return lerp(3200, 1500, prog(t, 2, 3.5));
  if (t < 11.5) return 1500 + 500 * Math.sin(t * 1.3) + (t > 10 ? 500 : 0);
  if (t < 12.5) return lerp(2000, 6500, prog(t, 11.5, 12.42));
  return lerp(4200, 900, prog(t, 12.5, 15));
};
{
  const lp = svf();
  for (let n = 0; n < N; n++) { const t = n / SR; PAD[n] = lp(PAD[n], padCut(t), .9, 'lp') * duck(t); }
}

// bass: eighth-note pulse on chord roots
const roots = (t) => t < 4 ? 38 : t < 6 ? 34 : t < 8 ? 41 : t < 10 ? 36 : 38;
{
  let ph = 0, cur = 0;
  const lp = svf();
  const notes = [];
  for (let t = 3.5; t < 11.74; t += .25) notes.push([t, roots(t) + ((Math.round(t * 4) % 4 === 2) ? 12 : 0)]);
  for (let n = Math.round(3.5 * SR); n < Math.round(12 * SR); n++) {
    const t = n / SR;
    while (cur + 1 < notes.length && t >= notes[cur + 1][0]) cur++;
    const [nt, m] = notes[cur], d = t - nt, f = mtof(m - 12);
    ph += TAU * f / SR;
    const env = Math.min(1, d * 300) * Math.exp(-d * 9);
    const saw = ((ph / TAU) % 1) * 2 - 1;
    BASS[n] = lp(Math.sin(ph) * .8 + saw * .35, 380 + 1500 * Math.exp(-d * 30), 1.1, 'lp') * env * .38 * duck(t);
  }
}

/* ---- 01 Complexity ---- */
{ // drifting air through the jargon cloud
  const lp = svf();
  for (let n = 0; n < SR * 2; n++) { const t = n / SR; put(n, lp(noise(), 500 + 300 * Math.sin(t * 2), .7, 'lp') * .16 * Math.min(1, t * 1.5), Math.sin(t * 1.7) * .5, .2); }
}
for (let i = 0; i < 11; i++) tick(.32 + i * .036, .1, 2600 + rnd() * 2400, (rnd() - .5) * 1.2);
for (const [b, l] of [[.78, .07], [1.0, .05], [1.22, .09], [1.38, .05]]) glitch(b, l, .2);
whoosh(.9, 1.1, 300, 7000, .5, 0, 0, 'riser', 2.2);
whoosh(1.4, .6, 9000, 600, .35, 0, 0, 'suck', 1.2);
for (let i = 0; i < 11; i++) tick(1.45 + rnd() * .34, .06, 4000 + rnd() * 3000, (rnd() - .5) * 1.4);

/* ---- 02 Clarity: first impact ---- */
sub(2.0, 110, 30, 1.8, .95); kick(2.0, 1); crack(2.0, .55);
[74, 81, 88].forEach((m, i) => bell(2.0 + i * .03, mtof(m), .16, [-.4, .4, 0][i], 3));
whoosh(2.1, 1.15, 700, 3200, .16, -.8, .8, 'swell', 2.4);   // light beam sweep
for (let i = 0; i < 8; i++) tick(2.3 + i * .045, .08, 3000 + i * 180, (i - 3.5) * .12);

/* ---- 03 Focus: zoom through the lens ---- */
whoosh(3.08, .44, 300, 9500, .55, 0, 0, 'riser', 1.8);
sub(3.5, 90, 34, .7, .45); crack(3.5, .25);
[3.66, 3.76, 3.86].forEach((t, i) => whoosh(t, .32, 1500, 5200, .07, -.3 + i * .1, .2, 'swell', 2));
sparkle(4.55, .8, .05, .3);
whoosh(5.72, .42, 7000, 450, .42, .9, -.9, 'swell', 1.4);   // whip pan

/* ---- drums ---- */
KICKS.forEach((t) => kick(t, .72));
for (let t = 4.25; t < 11.5; t += .5) hat(t, .14, .045, .3);
for (let t = 6.0; t < 8.0; t += .125) if ((t * 8) % 2 === 1) hat(t, .06, .02, -.3);
[4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5].forEach((t) => clap(t, .32));
{ // build: accelerating snare roll into the final drop
  let t = 11.5;
  while (t < 12.4) { const p = prog(t, 11.5, 12.4); snare(t, .07 + .22 * p * p, p); hat(t + .01, .04 + .06 * p, .02, .4); t += lerp(.125, .028, Math.pow(p, .7)); }
}

/* ---- 04 Industries ---- */
[81, 84, 86, 88].forEach((m, k) => bell(6 + .5 * k, mtof(m), .13, [-.3, .1, -.1, .3][k], 1.4, 2));
whoosh(7.55, .45, 400, 4000, .14, -.2, .2, 'riser');

/* ---- 05 Practice ---- */
[-.6, -.2, .2, .6].forEach((p, k) => flap(8.0 + .08 * k, .32, p));
[-.6, -.2, .2, .6].forEach((p, k) => sparkle(8.72 + .07 * k, .45, .025, p));
whoosh(9.06, .6, 600, 2600, .2, -.5, .5, 'swell');
whoosh(9.7, .36, 5000, 700, .3, 0, .4, 'suck');

/* ---- 06 Reach ---- */
bell(10.0, mtof(86), .1, .3, 1.6, 2);
[[10.15, 81, .3], [10.32, 86, .6], [10.49, 88, .4]].forEach(([t, m, p]) => bell(t, mtof(m), .085, p, 1.4, 2.8));
{ // odometer ratchet: one tick per digit passing, matched to the on-screen easing
  const ST = [10.05, 10.2, 10.35, 10.5], VALS = ['3', '5', '4', '2016'], PAN = [-.7, -.35, -.7, -.35];
  VALS.forEach((v, s) => [...v].forEach((d, j) => {
    const n = 10 * (2 + (j === 0 ? 1 : 0)) + +d, a = ST[s] + .06 * j, b = a + 1.0;
    let last = 0;
    for (let t = a; t <= b; t += .001) {
      const i = Math.floor(n * outQuart(prog(t, a, b)));
      if (i > last) { last = i; tick(t, .05, 2200 + j * 300 + rnd() * 400, PAN[s]); }
    }
  }));
}
whoosh(11.45, 1.0, 200, 12000, .5, 0, 0, 'riser', 2.4);     // build into the drop
{ // rising tone under the build
  let ph = 0;
  for (let n = Math.round(11.5 * SR); n < Math.round(12.42 * SR); n++) {
    const p = prog(n / SR, 11.5, 12.42); ph += TAU * (110 * Math.pow(4, p)) / SR;
    put(n, Math.sin(ph) * .08 * p * p + Math.sin(ph * 2.01) * .04 * p * p, 0, .2);
  }
}

/* ---- 07 Lockup: the light lands ---- */
sub(12.5, 120, 28, 2.4, 1); kick(12.5, 1.1); crack(12.5, .65);
[74, 78, 81, 85, 88].forEach((m, i) => bell(12.5 + i * .028, mtof(m), .14, (i - 2) * .3, 3.2));
whoosh(12.86, .7, 500, 2600, .16, -.5, .3);
sparkle(13.6, .8, .05, .2);
[81, 86, 90].forEach((m, i) => bell(13.3 + i * .22, mtof(m), .045, (i - 1) * .4, 1.6, 2));

/* ---------------- mix: reverb, glue, master ---------------- */
for (let n = 0; n < N; n++) {
  L[n] += PAD[n] * .9 + BASS[n]; R[n] += PAD[n] * .9 + BASS[n];
  SL[n] += PAD[n] * .5; SRb[n] += PAD[n] * .5;
}
function freeverb(inp, spread) {
  const out = new Float32Array(N);
  const sc = SR / 44100, pre = Math.round(.022 * SR);
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((d) => ({ b: new Float32Array(Math.round((d + spread) * sc)), i: 0, s: 0 }));
  const aps = [556, 441, 341, 225].map((d) => ({ b: new Float32Array(Math.round((d + spread) * sc)), i: 0 }));
  for (let n = 0; n < N; n++) {
    const x = (n >= pre ? inp[n - pre] : 0) * .015;
    let s = 0;
    for (const c of combs) { const y = c.b[c.i]; c.s = y * .72 + c.s * .28; c.b[c.i] = x + c.s * .87; c.i = (c.i + 1) % c.b.length; s += y; }
    for (const a of aps) { const y = a.b[a.i]; a.b[a.i] = s + y * .5; s = y - s; a.i = (a.i + 1) % a.b.length; }
    out[n] = s;
  }
  return out;
}
const WL = freeverb(SL, 0), WR = freeverb(SRb, 23);
let peak = 0;
for (let n = 0; n < N; n++) {
  const t = n / SR;
  const fade = t > 14.4 ? Math.cos(prog(t, 14.4, 15) * Math.PI / 2) : 1;
  const fin = Math.min(1, t * 40);
  L[n] = (L[n] + WL[n] * 3) * fade * fin; R[n] = (R[n] + WR[n] * 3) * fade * fin;
  peak = Math.max(peak, Math.abs(L[n]), Math.abs(R[n]));
}
const k = 1.25, norm = Math.tanh(k);
const buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVE', 8);
buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let n = 0; n < N; n++) {
  const s = (x) => Math.round(clamp(Math.tanh(k * x / peak) / norm * .89 + (rnd() - rnd()) / 32768, -1, 1) * 32767);
  buf.writeInt16LE(s(L[n]), 44 + n * 4); buf.writeInt16LE(s(R[n]), 46 + n * 4);
}
const dir = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
fs.writeFileSync(path.join(dir, 'out', 'audio.wav'), buf);
console.log(`audio.wav written (peak before master ${peak.toFixed(2)})`);
