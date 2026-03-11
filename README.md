# Gym – Personal Lifting Plan with Google Sheets

A mobile-first web app that uses **your own Google Sheet** as the backend. You connect once by pasting your Google Apps Script Web App URL; the app reads your workout plan from the sheet and writes logs and completions back in real time.

---

## Quick start

1. **Get the template**  
   You need a Google Sheet with the structure below and an Apps Script bound to it. You can:
   - Create a new Google Sheet and an Apps Script project (Extensions → Apps Script), then build the sheets and paste the script from this repo (`scripts/Code.gs`), or  
   - Use the [Template structure doc](docs/TEMPLATE_STRUCTURE.md) in this repo to recreate the exact columns and sheets.

2. **Deploy the script**  
   In the Apps Script editor: **Deploy → New deployment → Web app**.  
   - **Execute as:** Me  
   - **Who has access:** Anyone  
   Click Deploy, then copy the **Web app URL**.

3. **Connect the app**  
   Open the Gym app (e.g. open `index.html` in a browser, or serve the folder over HTTPS).  
   If no URL is set, you’ll see **“Connect your sheet”** → tap **Open Settings**, paste the Web app URL, and tap **Save**.

4. **Use the app**  
   The app loads your routines from the sheet. Pick a routine, week, and day; log sets and metcons; mark the day complete. Session notes are saved when you mark the day complete.

---

## Sheet structure (summary)

- **One tab per routine** (e.g. "PPL", "5/3/1"). Each tab has a **Plan** table: Week, Day, Day Title, Type, Exercise, Target Sets, Target Reps, Target Weight, Rest (sec), Notes, and for metcons: Metcon Type, Metcon Cap, Metcon Movements.
- **Reserved sheet names** (do **not** use these as routine tab names): **Log**, **Additions**, **Completion**.  
  Create three separate sheets with those exact names:
  - **Log** – Routine, Week, Date, Day, Exercise, Set#, Weight, Reps, MetconScore, MetconTime, Notes  
  - **Additions** – Routine, Day, Exercise, Type, Target Sets, Target Reps, Target Weight, Notes (for ad-hoc exercises you add in the app)  
  - **Completion** – Routine, Week, Day, Date, Notes (day complete + session notes)

Full column definitions and examples: **[docs/TEMPLATE_STRUCTURE.md](docs/TEMPLATE_STRUCTURE.md)**.

---

## Adding another routine

Add a **new tab** to the same workbook with the same Plan structure (Week, Day, Type, Exercise, Target Sets, Target Reps, etc.). The app’s routine dropdown is filled from your tab names. Do not name a tab **Log**, **Additions**, or **Completion**.

---

## PWA / Offline

The app can be installed as a PWA (Add to Home Screen on iPhone). It caches the app shell for offline loading; logs are queued when offline and sent when back online. Your current routine, week, day, and workout timer are restored when you reopen the app.

---

## CORS note

The Apps Script Web app is called from the browser. If you open the Gym app from a `file://` URL or another domain, the script’s origin policy may block requests. For best results, serve the app over **HTTPS** (e.g. GitHub Pages, Netlify, or a local server) and use the same origin, or test with the script deployed as “Anyone” and the app on a supported host.

---

## Files in this repo

| File / folder      | Purpose |
|--------------------|--------|
| `index.html`       | App shell, empty state, settings panel |
| `styles.css`       | Layout and theme |
| `app.js`           | State, API calls, render, timers, write-back |
| `manifest.json`    | PWA manifest |
| `sw.js`            | Service worker (offline cache) |
| `icons/`           | App icons (192, 512) |
| `scripts/Code.gs`  | Apps Script to copy into your sheet’s script project |
| `docs/TEMPLATE_STRUCTURE.md` | Full sheet template and column reference |
