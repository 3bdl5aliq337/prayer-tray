# Prayer Tray

**A quiet prayer-times companion for the Windows tray.** Before each prayer a card glides in at the corner of the screen with the prayer's name in Arabic calligraphy, a verse of the Quran or a hadith, a scene of old Arabia that moves gently in 3D, and the time you will be back at your desk.

![The six cards: Fajr, Sunrise, Dhuhr, Asr, Maghrib and Isha](docs/cards.jpg)

## What it does

- **A card before each prayer.** It comes about 20 minutes before the **iqama** (not the adhan), so you have time for wudu and the walk or ride. Each prayer has its own iqama wait, and Friday Dhuhr becomes Jumu'ah.
- **"Back in".** Every card says how long you will be away in all (wudu, the way there, the prayer and the way back), so you can tell the people around you.
- **A verse or hadith on every card.** 150 verses chosen for their meaning (the greatness of Allah, the reckoning, Paradise and hope, the prayer) and 30 hadiths from Bukhari, Muslim, Tirmidhi and Abu Dawud. Nothing repeats until the whole set has been shown.
- **Listen.** Recites the verse in the voice of Sheikh Haitham Al-Dukhain, with a soft room echo that fades out naturally. Only one card recites at a time.
- **Read.** Opens the verse or hadith large, in its own window.
- **Scenes.** A different picture for each prayer every day: dawn, noon, the long shadows of Asr, the afterglow of Maghrib, the night of Isha, each with a slow 3D depth motion.
- **Sunrise alarm.** A card before sunrise, when Fajr time is ending.
- **Your own calligraphy.** "Adjust the prayer names…" in the tray menu lets you move, size and restyle each prayer's name, with several Arabic fonts to choose from.
- **Private and offline.** The app makes no network connections. Nothing is collected or sent anywhere.

## Install

There is no installer yet; it runs from the source code. You need [Node.js](https://nodejs.org) (version 20 or newer) and Windows 10 or 11.

```powershell
git clone https://github.com/3bdl5aliq337/prayer-tray.git
cd prayer-tray
npm install
npm start
```

A gold crescent appears by the clock (it may be hidden under the **^** arrow). Click it for today's times and the menu.

To have it in the Start menu and start with Windows:

```powershell
powershell -ExecutionPolicy Bypass -File tools\install-shortcuts.ps1
```

**Updating:** `git pull`, then `npm install`, then restart the app (tray menu **Quit**, then start it again).

If `npm install` fails to download Electron with `fetch failed` (an IPv6 problem on some networks), run:

```powershell
$env:NODE_OPTIONS="--dns-result-order=ipv4first"; node node_modules/electron/install.js
```

## Set it up for your city

Out of the box the times are for **Riyadh** with the **Umm al-Qura** method. To change that, choose **Open settings file** in the tray menu, add the lines you want to change, save, and choose **Reload settings**. For example:

```json
{
  "latitude": 21.4225,
  "longitude": 39.8262,
  "timeZone": "Asia/Riyadh",
  "method": "UmmAlQura",
  "madhab": "Shafi",
  "iqamaWait": { "fajr": 25, "dhuhr": 20, "jumuah": 30, "asr": 20, "maghrib": 10, "isha": 20 }
}
```

| Setting | What it means |
|---|---|
| `latitude`, `longitude` | Your location (from any map). |
| `timeZone` | Your time zone name, for example `Europe/London`, `America/New_York`, `Asia/Karachi`. |
| `method` | `UmmAlQura`, `MuslimWorldLeague`, `Egyptian`, `Karachi`, `Dubai`, `MoonsightingCommittee`, `NorthAmerica`, `Kuwait`, `Qatar`, `Singapore`, `Tehran` or `Turkey`. |
| `madhab` | Asr time: `Shafi` (also Maliki and Hanbali) or `Hanafi` (later Asr). |
| `iqamaWait` | Minutes from adhan to iqama at your mosque, per prayer. |
| `reminderLeadMinutes` | How many minutes before the iqama the card comes (default 20). |
| `awayMinutes`, `rideMinutes` | How long you are away in all, per prayer, and how long the way to the mosque takes. |
| `notificationSeconds`, `volume`, `muted` | How long a card stays, and the sound. |
| `showEnglish`, `showScenes`, `showDetails`, `depthMotion` | Also in the tray menu. |

A wrong value never stops the app: it uses the default for that line and shows a warning by the clock. Only the lines you change are kept in your file.

A first-start setup window and a settings window are planned.

## Optional extras

**Recitation.** The recordings are not included. To download the whole Quran by Sheikh Haitham Al-Dukhain from [mp3quran.net](https://mp3quran.net) for your own use (about 1.65 GB, stored in `%APPDATA%\prayer-tray\quran`):

```powershell
node scripts/download-quran.js
```

Until then the cards show no **Listen** button.

**English meanings.** The English translations of the Quran and hadith are under their publishers' copyright, so this repository ships the **Arabic only**. To fetch the English for your own use on your own PC (Saheeh International for the verses, and the common English hadith translations):

```powershell
node scripts/build-verses.js
python scripts/build-hadiths.py
```

**Adhan sound.** No adhan recording is included. Put your own `adhan.mp3` (and optionally `adhan-fajr.mp3` and `sunrise.mp3`) in the sounds folder (tray menu, **Open sounds folder**).

## Good to know

- Prayer times are **calculated**, not taken from your mosque's timetable. Check them against your local times once, and adjust the method or iqama waits if needed.
- Windows only. Built with [Electron](https://www.electronjs.org).
- The scene pictures were generated with Google Gemini and are illustrations, not historical photographs.

## For developers

```powershell
npm test                                    # checks of times, iqama, Jumu'ah, Ramadan, settings
npx electron . --test=asr                   # one card: fajr|dhuhr|asr|maghrib|isha|adhan-<prayer>|read-<prayer>|sunrise
npx electron . --sequence                   # every card as it really comes, with sound
npx electron . --gallery --shot=C:\temp\s   # every card silently, one picture each, then quit
npx electron . --fire-in=30                 # a reminder through the real scheduler in 30 s
```

| File | What |
|---|---|
| `main.js` | Tray, scheduler (checks every 15 s, catches up after sleep), card windows |
| `src/schedule.js` | Prayer times and events, no Electron (tested) |
| `src/config.js` | Every setting with its default and allowed values (tested) |
| `src/content.js`, `data/` | The verses and hadiths and how one is picked |
| `src/audio.js` | Cuts one verse out of a surah recording |
| `notify.html`, `notify.js`, `depth.js` | The card, its look, sound and 3D depth motion |
| `tools/depth/make_depth.py` | Makes the depth maps for new scene pictures |

## Credits and licences

Prayer Tray is free software under the **GNU General Public License v3.0 or later** ([LICENSE](LICENSE)): you may use, study, share and change it, and anything you share that is built on it must stay free under the same licence.

- Prayer times: [adhan-js](https://github.com/batoulapps/adhan-js) (MIT, Batoul Apps).
- Quran text (Uthmani script) from [quran.com](https://quran.com) / [Tanzil](https://tanzil.net). Verse timings and recitation from [mp3quran.net](https://mp3quran.net).
- Hadith Arabic text from [hadith-api](https://github.com/fawazahmed0/hadith-api).
- Fonts: Amiri, Amiri Quran, Aref Ruqaa, Gulzar, Katibeh, Lateef, Mirza, Noto Nastaliq Urdu, Rakkas and Scheherazade New under the SIL Open Font License 1.1, from Google Fonts; Quran Surah SVG2 by elharrak, public domain. Details in [assets/fonts/README.txt](assets/fonts/README.txt).
- Depth maps made with [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) (Apache-2.0).
- Scene pictures generated with Google Gemini.
