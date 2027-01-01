# Kindle Clock

A minimal, high-contrast 24-hour digital clock (`HH:MM`) designed specifically for the **Kindle Paperwhite 2nd Generation (6th Gen, 2013)** Experimental Browser and deployed via GitHub Pages.

## Features

- **Digital 7-segment display** in pure white (`#FFFFFF`) on pure black (`#000000`) in 24-hour `HH:MM` format.
- **Built for legacy Kindle WebKit (Safari 5 / WebKit 534 era):**
  - Zero external dependencies or web fonts (100% self-contained).
  - Strict ES3/ES5 JavaScript (`var`, no arrow functions, no `let`/`const`, no `fetch`).
  - No CSS Flexbox, Grid, `vw`/`vh`, `calc()`, or CSS variables.
- **E-Ink friendly:**
  - Fixed-width 7-segment digits prevent horizontal shifting.
  - Updates once per minute with differential segment rendering (only touches the segments that actually change) to minimize ghosting and battery usage.
  - Optional periodic anti-ghosting white flash (default every 15 minutes, or manual clean on tap).
- **Hidden tap controls:** Tap anywhere on the screen to reveal monochrome controls (auto-hides after 15 seconds):
  - **Timezone offset (`TZ`):** Handy because older Kindle browsers often report UTC instead of local time.
  - **Rotate (`0°` / `90°` / `180°` / `270°`):** Prop the Kindle sideways even if the browser stays in portrait mode.
  - **Anti-Ghost (`Off` / `5m` / `15m` / `30m` / `60m`)** & **Clean** button.

## URL Parameters (Great for Kindle Bookmarks)

You can bookmark the URL with query parameters so settings persist even if browser storage is cleared:

- `?tz=-7` or `?tz=+8` or `?tz=+05:30` or `?tz=auto` — UTC offset
- `?rotate=90` — rotation in degrees (`0`, `90`, `180`, `270`)
- `?refresh=15` — anti-ghosting flash interval in minutes (`0` to disable)

Example:

```text
https://tomondev.github.io/kindle-clock/?tz=-7&rotate=90&refresh=15
```

## Deploying to GitHub Pages

1. Commit and push this repository to GitHub (`main` branch).
2. In your GitHub repository, open **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions** (this repo includes `.github/workflows/pages.yml`), or choose **Deploy from a branch** (`main` / `/ (root)`).
4. Once deployed, your clock will be available at:
   `https://tomondev.github.io/kindle-clock/`

## Setting Up Your Kindle Paperwhite 2nd Gen

1. **Keep the Kindle awake (disable screensaver):**
   - On the Kindle home screen, tap the **Search** bar, type `~ds`, and press Enter.
   - Nothing visibly happens, which means sleep/screensaver is disabled until you restart the Kindle.
2. **Open the clock:**
   - Open **Menu → Experimental Browser** and navigate to your GitHub Pages URL.
   - Bookmark the page (with any `?tz=...&rotate=...` parameters you prefer).
3. **Adjust screen brightness & orientation:**
   - Lower the frontlight for comfortable desk viewing (or turn it off in daylight).
   - Either use the Kindle browser's landscape menu option or tap the clock screen and press **Rotate** to orient it for your stand.
4. **Battery tip:** Because the clock only refreshes once per minute, battery life is significantly better than per-second clocks, though a USB charger is still handy for always-on desk use.
