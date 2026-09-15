const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'inquiry-icon-')));
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await window.loadURL('about:blank');
  const png = await window.webContents.executeJavaScript(`(() => {
    const c=document.createElement('canvas');c.width=c.height=1024;const x=c.getContext('2d');
    x.fillStyle='#ffefe5';x.beginPath();x.roundRect(30,30,964,964,216);x.fill();
    x.fillStyle='#ff692d';x.beginPath();x.roundRect(160,160,704,704,180);x.fill();
    x.save();x.translate(512,510);x.scale(26,26);x.translate(-12,-12);x.strokeStyle='white';x.lineWidth=1.5;x.lineCap='round';x.lineJoin='round';
    x.beginPath();x.moveTo(3,21);x.lineTo(3,10);x.lineTo(9,13);x.lineTo(9,8);x.lineTo(16,12);x.lineTo(16,3);x.lineTo(20,3);x.lineTo(21,21);x.closePath();x.stroke();
    for(const a of [7,12,17]){x.beginPath();x.moveTo(a,17);x.lineTo(a+1,17);x.stroke();}x.restore();
    return c.toDataURL('image/png');
  })()`);
  fs.mkdirSync(path.join(__dirname, '../build'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '../build/icon.png'), nativeImage.createFromDataURL(png).toPNG());
  window.close();app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
