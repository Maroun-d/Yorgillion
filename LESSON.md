# How this web app works

## Running it
- Easiest: double-click `index.html`. It opens in your browser.
- Like a "real" site: run `python3 -m http.server` in this folder, then open http://localhost:8000.
  This starts a tiny **web server**: a program that hands files to the browser when it asks for them.
  That's all a static website is: files on a server.
- **Use the server for the bass boost.** Opened by double-click (`file://`), the browser won't let
  the page read its own sound file as raw data (a security rule), so the miss sound plays plain.
  Through `http.server` it gets the full effects chain (section 7 of `game.js`).
- After editing a file, refresh the page (Ctrl+R) to see the change.

## The three languages of the browser
| File | Language | Job | Analogy |
|---|---|---|---|
| `index.html` | HTML | What's on the page (headings, inputs, buttons) | Skeleton |
| `style.css` | CSS | How it looks (colors, layout, animation) | Skin & clothes |
| `game.js` + `questions.js` | JavaScript | What it *does* (reacting to the player) | Brain |

The browser reads the HTML and builds a tree of objects called the **DOM** (Document Object Model).
JavaScript can find any element in that tree (`document.getElementById("score")`) and change it
(`.textContent = 42`). Your change shows up on screen immediately.

## The core loop of almost every web app
1. **State**: one JS object holding the facts (`state.score`, `state.failures`, …).
2. **Render**: a function that makes the DOM match the state (`render()`).
3. **Events**: the browser calls your functions when the player does something
   (`el.form.addEventListener("submit", ...)`). Handlers update the state, then call `render()`.

Frameworks like React are mostly a fancier, automatic version of this loop.

## Where to look in `game.js`
- `normalize()` and `findAnswer()`: why "  The BAHAMAS!" counts as "Bahamas".
- The `submit` handler: the hit/miss decision, plus `burstSize()`, which picks a random,
  growing number of bubbles (a normal distribution centred on misses²).
- `spawnBubble()`: creates an `<img>`, gives it random CSS variables (`--size`, `--drift`, `--dur`),
  and drops it into `#bubble-layer`. The CSS `@keyframes rise` animation does the actual movement,
  so JS never moves anything frame by frame. When the animation ends, the element removes itself.

## Your debugging superpower: DevTools
Press **F12** in the browser.
- **Console** tab: shows errors in red. You can also type JS there live, e.g. `state.failures = 9`
  then miss once and enjoy about 100 bubbles. Or try `releaseBubbles(300)`.
- **Elements** tab: shows the live DOM. Watch bubbles appear and vanish inside `#bubble-layer`.
- Right-click anything → **Inspect** to see which CSS rules style it, then edit them live.

## Things to try (good first changes)
1. Add your own questions in `questions.js`.
2. Use a different bubble image: put it in `assets/` and change `failGif`.
3. Reset the failure count on every question: in the `next-btn` handler add `state.failures = 0; state.lastBurst = 0;`.
4. Change the bubble speed in `spawnBubble()` (`2 + Math.random() * 2` seconds).
