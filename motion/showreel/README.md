# Lumensight showreel (15s)

A 1920×1080, 60fps brand motion piece built from the site's own design tokens
(navy `#0a1930 → #16345f`, teal `#2fd3c9`, Sora + Inter, the lens mark).

| Time | Chapter | |
|---|---|---|
| 0–2s | Complexity | Fly-through of regulatory jargon, glitch-decoded "Complexity.", implosion into a spark |
| 2–3.5s | Clarity | Impact, particles snap into a grid, the lens mark draws on, light beam, "Clarity." |
| 3.5–6s | Focus | Zoom through the lens core, iris reveal, headline with teal shimmer |
| 6–8s | Industries | One waveform morphs per beat: signal → pulse → ECG → stepped |
| 8–10s | Practice | Line splits into four card edges, cards unfold, deck stacks into one |
| 10–12s | Reach | Orbit with three continents, odometer stats with motion blur |
| 12–15s | Lockup | Collapse, second impact, mark + wordmark + "We bring the light." |

## Files
- `index.html`: the animation. Every frame is a pure function of time (`renderFrame(t)`).
  Open it in Chrome to preview: space toggles play, the bar scrubs.
- `audio.mjs`: procedural score and sound design, 120 BPM, synced to the same timeline.
- `render.mjs`: drives headless Chrome frame by frame and encodes H.264 with ffmpeg.

## Render
```bash
npm install
node audio.mjs
node render.mjs
```
Output: `out/lumensight-showreel.mp4`. Run `node render.mjs --stills 2,6.5,14.9` to export single frames.
