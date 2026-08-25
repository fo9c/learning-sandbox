const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('C:\\Users\\fo9c\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\node\\node_modules\\playwright-core');

const videos = [
  'C:\\Users\\fo9c\\Documents\\Tencent Files\\1974555620\\nt_qq\\nt_data\\Video\\2026-08\\Ori\\f18f21c1be5b0d4c86fd550dfb86eebc.mp4',
  'C:\\Users\\fo9c\\Documents\\Tencent Files\\1974555620\\nt_qq\\nt_data\\Video\\2026-08\\Ori\\71303072ca81c9323c89c1d16ec52439.mp4',
];

const outDir = path.join(__dirname, 'output', 'playwright');
fs.mkdirSync(outDir, { recursive: true });

(async () => {
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
    args: ['--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'],
  });
  const metadata = [];

  for (let index = 0; index < videos.length; index++) {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    await page.goto(pathToFileURL(videos[index]).href, {waitUntil:'commit', timeout:15000});
    await page.waitForSelector('video', {timeout:15000});
    const info = await page.$eval('video', async v => {
      if (v.readyState < 1) await new Promise((resolve,reject) => {
        const timer=setTimeout(()=>reject(new Error('metadata timeout')),15000);
        v.addEventListener('loadedmetadata',()=>{clearTimeout(timer);resolve();},{once:true});
        v.addEventListener('error',()=>{clearTimeout(timer);reject(new Error(v.error?.message||'video error'));},{once:true});
      });
      return {duration:v.duration,width:v.videoWidth,height:v.videoHeight};
    });

    const overviewTimes = Array.from({length:20},(_,i)=>Math.max(0,Math.min(info.duration-0.05,(info.duration*i)/19)));
    const earlyTimes=[];
    for(let t=0;t<=Math.min(info.duration,10);t+=0.5) earlyTimes.push(Math.max(0,Math.min(info.duration-0.05,t)));

    async function capture(times, prefix) {
      const files=[];
      for(let i=0;i<times.length;i++){
        const t=times[i];
        await page.$eval('video', async (v,time)=>{
          v.currentTime=time;
          await new Promise(resolve=>v.addEventListener('seeked',resolve,{once:true}));
        },t);
        const file=path.join(outDir,`${prefix}_${String(i).padStart(2,'0')}_${t.toFixed(2)}s.png`);
        await page.locator('video').screenshot({path:file});
        files.push({file,time:t});
      }
      return files;
    }

    async function contactSheet(frames,name){
      const sheet=await browser.newPage({viewport:{width:1200,height:1800},deviceScaleFactor:1});
      const cells=frames.map(f=>{
        const data=fs.readFileSync(f.file).toString('base64');
        return `<div class="cell"><img src="data:image/png;base64,${data}"><span>${f.time.toFixed(2)}s</span></div>`;
      }).join('');
      await sheet.setContent(`<!doctype html><meta charset="utf-8"><style>
        body{margin:0;background:#171717;color:#fff;font-family:Arial,sans-serif}
        #grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:8px}
        .cell{position:relative;height:328px;background:#000;border:1px solid #444;overflow:hidden}
        img{width:100%;height:100%;object-fit:contain;display:block}
        span{position:absolute;left:6px;top:6px;background:rgba(0,0,0,.76);padding:3px 6px;border-radius:4px;font-size:16px}
      </style><div id="grid">${cells}</div>`);
      const height=Math.ceil(frames.length/4)*336+8;
      await sheet.setViewportSize({width:1200,height});
      await sheet.screenshot({path:path.join(outDir,name),fullPage:true});
      await sheet.close();
    }

    const overviewFrames=await capture(overviewTimes,`video_${index+1}_overview`);
    const earlyFrames=await capture(earlyTimes,`video_${index+1}_first10s`);
    await contactSheet(overviewFrames,`video_${index+1}_overview_contact.png`);
    await contactSheet(earlyFrames,`video_${index+1}_first10s_contact.png`);
    metadata.push({file:videos[index],...info,overviewTimes,earlyTimes});
    await page.close();
  }

  fs.writeFileSync(path.join(outDir,'video_metadata.json'),JSON.stringify(metadata,null,2));
  await browser.close();
  process.stdout.write(JSON.stringify(metadata.map(m=>({file:m.file,duration:m.duration,width:m.width,height:m.height})),null,2));
})().catch(err=>{console.error(err);process.exit(1);});
