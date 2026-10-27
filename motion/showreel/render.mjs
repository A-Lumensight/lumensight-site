// Frame-exact export of index.html → out/lumensight-showreel.mp4
//   node render.mjs                 full 60fps render (+ audio from out/audio.wav if present)
//   node render.mjs --stills 2,6.5  write PNG stills at those times to out/stills/
import puppeteer from 'puppeteer-core';
import ffmpegPath from 'ffmpeg-static';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const FPS = 60, DUR = 15, N = FPS * DUR;
const out = path.join(dir, 'out');
fs.mkdirSync(out, { recursive: true });
const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : null; };

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
  args: ['--hide-scrollbars', '--force-color-profile=srgb', '--allow-file-access-from-files', '--font-render-hinting=none'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('[console]', m.text()));
await page.goto(pathToFileURL(path.join(dir, 'index.html')).href + '?capture', { waitUntil: 'load' });
await page.evaluate(() => window.ready);

const shot = async (t) => {
  await page.evaluate((t) => window.renderFrame(t), t);
  return page.screenshot({ type: 'png', optimizeForSpeed: true });
};

const stills = arg('--stills');
if (stills) {
  fs.mkdirSync(path.join(out, 'stills'), { recursive: true });
  for (const t of stills.split(',').map(Number)) {
    fs.writeFileSync(path.join(out, 'stills', `t${t.toFixed(2)}.png`), await shot(t));
  }
  console.log('stills written');
} else {
  const wav = path.join(out, 'audio.wav');
  const hasAudio = fs.existsSync(wav);
  const dest = path.join(out, 'lumensight-showreel.mp4');
  const ff = spawn(ffmpegPath, [
    '-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    ...(hasAudio ? ['-i', wav] : []),
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-profile:v', 'high',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    ...(hasAudio ? ['-c:a', 'aac', '-b:a', '256k', '-shortest'] : []),
    '-movflags', '+faststart', dest,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const started = Date.now();
  for (let f = 0; f < N; f++) {
    const buf = await shot(f / FPS);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 60 === 0) console.log(`frame ${f}/${N}  ${((Date.now() - started) / 1000).toFixed(0)}s`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log(`done → ${dest}${hasAudio ? ' (with audio)' : ' (silent)'}`);
}
await browser.close();
