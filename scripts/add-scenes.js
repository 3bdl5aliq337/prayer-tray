// Copy scene pictures into assets/scenes/<prayer>-N.jpg, resized for the card.
// Run with Electron (it brings the image resizer):
//   node_modules\electron\dist\electron.exe scripts\add-scenes.js <picture>=<prayer> [<picture>=<prayer> ...]
// <prayer> is fajr, sunrise, dhuhr, asr, maghrib or isha. Each picture gets the next free number.
const { app, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'assets', 'scenes');
const PRAYERS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
const WIDTH = 1280; // the card is 460 px wide; 1280 leaves room for the slow zoom on a 2x screen

app.whenReady().then(() => {
  fs.mkdirSync(OUT, { recursive: true });
  let bad = 0;
  for (const arg of process.argv.slice(2)) {
    const i = arg.lastIndexOf('=');
    if (i < 0) continue;
    const src = arg.slice(0, i), prayer = arg.slice(i + 1);
    if (!PRAYERS.includes(prayer)) { console.log(`skip ${arg}: unknown prayer`); bad++; continue; }
    const img = nativeImage.createFromPath(src);
    if (img.isEmpty()) { console.log(`skip ${src}: not a picture`); bad++; continue; }
    let n = 1;
    while (fs.existsSync(path.join(OUT, `${prayer}-${n}.jpg`))) n++;
    const out = path.join(OUT, `${prayer}-${n}.jpg`);
    const small = img.getSize().width > WIDTH ? img.resize({ width: WIDTH, quality: 'best' }) : img;
    fs.writeFileSync(out, small.toJPEG(84));
    console.log(`${path.basename(src)} -> ${path.basename(out)} ${small.getSize().width}x${small.getSize().height} ${Math.round(fs.statSync(out).size / 1024)} KB`);
  }
  app.exit(bad ? 1 : 0);
});
