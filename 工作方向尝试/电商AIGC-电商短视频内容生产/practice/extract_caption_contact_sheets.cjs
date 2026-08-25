const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('C:\\Users\\fo9c\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\node\\node_modules\\playwright-core');

const videos = [
  {
    file: 'C:\\Users\\fo9c\\Documents\\Tencent Files\\1974555620\\nt_qq\\nt_data\\Video\\2026-08\\Ori\\f18f21c1be5b0d4c86fd550dfb86eebc.mp4',
    name: 'video_1',
    cropTop: 880,
    cropHeight: 1260,
  },
  {
    file: 'C:\\Users\\fo9c\\Documents\\Tencent Files\\1974555620\\nt_qq\\nt_data\\Video\\2026-08\\Ori\\71303072ca81c9323c89c1d16ec52439.mp4',
    name: 'video_2',
    cropTop: 430,
    cropHeight: 1320,
  },
];

const outDir = path.join(__dirname, 'output', 'caption_sheets');
fs.mkdirSync(outDir, { recursive: true });

async function makeSheet(browser, frames, video, sheetIndex) {
  const width = 1320;
  const cellWidth = 440;
  const scale = cellWidth / width;
  const cellHeight = Math.round(video.cropHeight * scale);
  const cells = frames.map(frame => {
    const data = fs.readFileSync(frame.file).toString('base64');
    const top = Math.round(video.cropTop * scale);
    return `<div class="cell"><img src="data:image/png;base64,${data}" style="top:-${top}px"><span>${frame.time.toFixed(1)}s</span></div>`;
  }).join('');

  const page = await browser.newPage({ viewport: { width: 1320, height: 2000 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;background:#111;color:white;font-family:Arial,"Microsoft YaHei",sans-serif}
    #grid{display:grid;grid-template-columns:repeat(3,440px);gap:0}
    .cell{position:relative;width:${cellWidth}px;height:${cellHeight}px;overflow:hidden;background:#000;border:1px solid #555}
    .cell img{position:absolute;left:0;width:${cellWidth}px;height:auto}
    .cell span{position:absolute;z-index:2;left:6px;top:6px;padding:3px 6px;border-radius:4px;background:rgba(0,0,0,.82);font-size:20px}
  </style><div id="grid">${cells}</div>`);
  const rows = Math.ceil(frames.length / 3);
  await page.setViewportSize({ width: 1320, height: rows * cellHeight });
  const output = path.join(outDir, `${video.name}_captions_${String(sheetIndex).padStart(2, '0')}.png`);
  await page.screenshot({ path: output, fullPage: true });
  await page.close();
  return output;
}

(async () => {
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
    args: ['--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'],
  });
  const manifest = [];

  for (const video of videos) {
    const page = await browser.newPage({ viewport: { width: 1320, height: 2868 }, deviceScaleFactor: 1 });
    await page.goto(pathToFileURL(video.file).href, { waitUntil: 'commit', timeout: 15000 });
    await page.waitForSelector('video', { timeout: 15000 });
    const duration = await page.$eval('video', async element => {
      if (element.readyState < 1) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('metadata timeout')), 15000);
          element.addEventListener('loadedmetadata', () => { clearTimeout(timer); resolve(); }, { once: true });
          element.addEventListener('error', () => { clearTimeout(timer); reject(element.error || new Error('video error')); }, { once: true });
        });
      }
      return element.duration;
    });
    const frames = [];
    for (let time = 0; time < duration; time += 1.5) {
      await page.$eval('video', async (element, seekTime) => {
        element.currentTime = seekTime;
        await new Promise(resolve => element.addEventListener('seeked', resolve, { once: true }));
      }, Math.min(time, duration - 0.05));
      const framePath = path.join(outDir, `${video.name}_${String(frames.length).padStart(3, '0')}_${time.toFixed(1)}s.png`);
      await page.locator('video').screenshot({ path: framePath });
      frames.push({ file: framePath, time });
    }
    await page.close();

    const sheets = [];
    for (let index = 0; index < frames.length; index += 15) {
      sheets.push(await makeSheet(browser, frames.slice(index, index + 15), video, sheets.length));
    }
    manifest.push({ ...video, duration, frames: frames.map(frame => ({ time: frame.time, file: frame.file })), sheets });
  }

  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  await browser.close();
  process.stdout.write(JSON.stringify(manifest.map(item => ({ name: item.name, duration: item.duration, frames: item.frames.length, sheets: item.sheets })), null, 2));
})().catch(error => {
  console.error(error);
  process.exit(1);
});
