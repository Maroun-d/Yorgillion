// ============================================================
//  Game logic. The browser runs this top to bottom on page load.
//  After that, everything happens in response to EVENTS
//  (a click, a key press, a form submit).
// ============================================================

const METERS_PER_QUESTION = 15;
const AIR_PER_MISS = 8; // % of the tank each miss costs (it's cosmetic)

// ---- 1. Grab the page elements we'll need (the "DOM") ----
// document.getElementById finds the HTML element with that id.
const $ = (id) => document.getElementById(id);
const el = {
  title: $("title"), progress: $("progress"), score: $("score"), depth: $("depth"),
  missesText: $("misses-text"), airFill: $("air-fill"),
  ticks: $("ticks"), diver: $("diver"), snow: $("snow"),
  prompt: $("prompt"), pieces: $("pieces"), form: $("answer-form"), input: $("answer-input"),
  feedback: $("feedback"), reveal: $("reveal"), revealLabel: $("reveal-label"), answerList: $("answer-list"),
  nextBtn: $("next-btn"), skipBtn: $("skip-btn"),
  playScreen: $("play-screen"), endScreen: $("end-screen"),
  finalScore: $("final-score"), finalNote: $("final-note"),
  summary: $("summary"), restartBtn: $("restart-btn"),
  bubbleLayer: $("bubble-layer"),
};

// ---- 2. Game state: all the facts about the current game ----
// The screen is a picture of this state. Change state, then redraw.
let state;
function newGame() {
  state = {
    index: 0,        // which question we're on
    score: 0,
    failures: 0,     // total misses this game; drives the bubble swarm
    lastBurst: 0,    // how many bubbles the previous miss released
    answered: false, // has the current question been answered?
    found: [],       // for "pieces" questions: which pieces are guessed so far
    results: [],     // what happened on each question, for the end screen
  };
  render();
  clearInput();
}

// ---- 3. Matching answers ----
// Make "  The BAHAMAS!" and "bahamas" compare as equal.
function normalize(s) {
  return s
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // strip accents: é → e
    .replace(/\+/g, " plus ")                         // keep C++ distinct from C
    .replace(/#/g, " sharp ")                         // and C# too
    .replace(/[-_/]/g, " ")                           // "Anheuser-Busch" = "anheuser busch"
    .replace(/[^a-z0-9 ]/g, "")                       // drop punctuation
    .replace(/\s+/g, " ")                             // collapse spaces
    .trim()
    .replace(/^the /, "");
}

function findAnswer(question, guess) {
  const g = normalize(guess);
  if (!g) return null;
  return question.answers.find((a) =>
    [a.text, ...(a.aliases || [])].some((name) => normalize(name) === g)
  ) || null;
}

// ---- 4. Rendering: make the page match the state ----
function render() {
  const total = QUESTIONS.length;
  const done = state.index >= total;

  el.title.textContent = GAME_CONFIG.title;
  document.title = GAME_CONFIG.title;
  countUp(el.score, state.score);

  // Air tank drains with each miss
  const air = Math.max(4, 100 - state.failures * AIR_PER_MISS);
  el.airFill.style.width = `${air}%`;
  el.airFill.classList.toggle("low", air < 35);
  el.missesText.textContent = state.failures ? `· ${state.failures} missed` : "";

  // Depth: the sea darkens (--d) and the diver moves down the gauge (--p).
  // When the game ends, everything floats back to the surface.
  document.body.style.setProperty("--d", done ? 0 : (state.index + 1) / total);
  el.diver.style.setProperty("--p", done ? 0 : (state.index + 0.5) / total);
  el.depth.textContent = done ? "Surface" : `${(state.index + 1) * METERS_PER_QUESTION} m`;
  [...el.ticks.children].forEach((tick, i) => {
    tick.classList.toggle("done", i < state.index || done);
    tick.classList.toggle("here", i === state.index && !done);
  });

  el.playScreen.hidden = done;
  el.endScreen.hidden = !done;
  if (done) return renderEnd();

  const q = QUESTIONS[state.index];
  el.progress.textContent = `Question ${state.index + 1} of ${total}`;
  el.prompt.textContent = q.prompt;
  renderPieces(q);
  el.skipBtn.textContent = q.pieces ? "Give up and reveal it" : "Give up on this one";
  el.reveal.hidden = !state.answered;
  el.skipBtn.hidden = state.answered;
  el.input.disabled = state.answered;
  el.form.querySelector("button").disabled = state.answered;
  el.nextBtn.textContent = state.index === total - 1 ? "Surface" : "Dive deeper";
}

// Reset the input area for a fresh question.
function clearInput() {
  el.feedback.textContent = "";
  el.input.value = "";
  el.input.focus();
}

// Build the gauge's ticks once: one per question.
function buildGauge() {
  el.ticks.innerHTML = QUESTIONS.map((_, i) => {
    const at = `${((i + 0.5) / QUESTIONS.length) * 100}%`;
    return `<div class="tick" style="top:${at};--at:${at}"><span>${(i + 1) * METERS_PER_QUESTION} m</span></div>`;
  }).join("");
}

// Escape text before putting it inside HTML, so a "<" in an answer
// can't break the page.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function renderReveal(question, picked) {
  if (question.pieces) {
    // The filled-in slots are the reveal; no answer list needed.
    el.revealLabel.textContent = "";
    el.answerList.innerHTML = "";
    return;
  }
  // Show the player's answer (if any) next to 3 others picked at random:
  // one common, one middling, one rare. The bar's length shows its points.
  const others = question.answers.filter((a) => a !== picked);
  const shown = [...spreadSample(others, 3), ...(picked ? [picked] : [])]
    .sort((a, b) => b.points - a.points);
  el.revealLabel.textContent = picked ? "How your answer stacks up" : "You could have said";

  const max = Math.max(...question.answers.map((a) => a.points));
  el.answerList.innerHTML = shown
    .map((a, i) => `
      <li class="${a === picked ? "picked" : ""}">
        <span class="name">${esc(a.text)}</span>
        <span class="bar"><i style="--w:${(a.points / max) * 100}%;animation-delay:${i * 80}ms"></i></span>
        <span class="pts">${a.points}</span>
      </li>`)
    .join("");
}

// Pick k answers at random that cover the point range: split the range
// from lowest to highest points into k equal bands (low, middle, high…)
// and take a random answer from each. If a band happens to be empty,
// top up with random leftovers so we still show k.
function spreadSample(answers, k) {
  if (answers.length <= k) return [...answers];
  const pts = answers.map((a) => a.points);
  const lo = Math.min(...pts);
  const width = (Math.max(...pts) - lo) / k || 1;
  const band = (a) => Math.min(k - 1, Math.floor((a.points - lo) / width));
  const pickRandom = (list) => list[Math.floor(Math.random() * list.length)];

  const picks = [];
  for (let i = 0; i < k; i++) {
    const inBand = answers.filter((a) => band(a) === i);
    if (inBand.length) picks.push(pickRandom(inBand));
  }
  while (picks.length < k) {
    picks.push(pickRandom(answers.filter((a) => !picks.includes(a))));
  }
  return picks;
}

// Draw one slot per piece: the hint above, then the word if found,
// or one blank per letter if not (spaces stay as gaps).
function renderPieces(q) {
  el.pieces.hidden = !q.pieces;
  if (!q.pieces) return;
  el.pieces.innerHTML = q.pieces.map((p, i) => {
    const found = state.found.includes(i);
    const word = found
      ? esc(p.text)
      : [...p.text].map((c) => (c === " " ? '<i class="gap"></i>' : '<i class="blank"></i>')).join("");
    return `<div class="slot ${found ? "found" : ""}"><small>${esc(p.hint)}</small><b>${word}</b></div>`;
  }).join("");
}

function renderEnd() {
  el.progress.textContent = "";
  el.finalScore.textContent = state.score;
  const best = state.results.reduce((a, b) => (b.points > a.points ? b : a), { points: -1 });
  el.finalNote.textContent =
    `${state.failures} missed ${state.failures === 1 ? "guess" : "guesses"}` +
    (best.points > 0 ? ` · deepest find: ${best.answer} (${best.points})` : "");
  el.summary.innerHTML = state.results
    .map((r) => `<li>${esc(r.prompt)}: <span class="${r.points ? "ans" : "muted"}">${esc(r.answer)}</span> +${r.points}</li>`)
    .join("");
}

// Animate a number from what it shows now up to `to`.
let countUpRun = 0; // bumping this tells any older animation to stop
function countUp(node, to) {
  const run = ++countUpRun;
  const from = Number(node.textContent) || 0;
  if (from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    node.textContent = to;
    return;
  }
  const start = performance.now();
  const step = (now) => {
    if (run !== countUpRun) return; // a newer count-up took over
    const t = Math.min(1, (now - start) / 700);
    node.textContent = Math.round(from + (to - from) * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---- 5. Event handlers: what happens when the player does things ----
el.form.addEventListener("submit", (event) => {
  event.preventDefault(); // stop the browser's default "reload the page on submit"
  if (state.answered) return;

  const q = QUESTIONS[state.index];
  if (q.pieces) {
    guessPieces(q);
    render();
    if (state.answered) el.nextBtn.focus();
    return;
  }
  const hit = findAnswer(q, el.input.value);

  if (hit) {
    state.score += hit.points;
    state.answered = true;
    state.results.push({ prompt: q.prompt, answer: hit.text, points: hit.points });
    setFeedback(`${hit.text}: +${hit.points} points!`, "good");
    renderReveal(q, hit);
    if (hit.points >= GAME_CONFIG.victoryPoints) playVictory();
    else playDing();
  } else {
    registerMiss();
  }
  render();
  if (state.answered) el.nextBtn.focus();
});

// A guess that didn't register: bubbles, NOOO, shake.
function registerMiss() {
  state.failures += 1;
  setFeedback(`"${el.input.value}" didn't register.`, "bad");
  shake(el.input);
  el.input.select();
  state.lastBurst = burstSize(state.failures, state.lastBurst);
  releaseBubbles(state.lastBurst);
  playNo(state.failures);
}

// Guessing a "pieces" question. A piece counts if any of its names
// appears as whole words inside the guess ("a lego set" has "lego").
function guessPieces(q) {
  const guess = ` ${normalize(el.input.value)} `;
  const contains = (name) => normalize(name) && guess.includes(` ${normalize(name)} `);
  const matched = q.pieces
    .map((p, i) => i)
    .filter((i) => [q.pieces[i].text, ...(q.pieces[i].aliases || [])].some(contains));
  const fresh = matched.filter((i) => !state.found.includes(i));

  if (!fresh.length) {
    if (matched.length) {
      setFeedback("You already got that part. What else?", "bad");
      el.input.select();
    } else {
      registerMiss();
    }
    return;
  }

  state.found.push(...fresh);
  const points = fresh.reduce((sum, i) => sum + q.pieces[i].points, 0);
  state.score += points;
  const names = fresh.map((i) => q.pieces[i].text).join(" + ");
  const left = q.pieces.length - state.found.length;

  if (left) {
    setFeedback(`${names}: +${points}! ${left} more to go.`, "good");
    playDing();
    el.input.value = "";
    el.input.focus();
  } else {
    state.answered = true;
    const total = q.pieces.reduce((sum, p) => sum + p.points, 0);
    state.results.push({ prompt: q.prompt, answer: q.reveal, points: total });
    setFeedback(`${names}: +${points}! ${q.reveal}`, "good");
    renderReveal(q, null);
    playVictory();
  }
}

el.skipBtn.addEventListener("click", () => {
  const q = QUESTIONS[state.index];
  state.answered = true;
  if (q.pieces) {
    // Keep the points for pieces already found, then reveal the rest.
    const earned = state.found.reduce((sum, i) => sum + q.pieces[i].points, 0);
    state.found = q.pieces.map((p, i) => i);
    state.results.push({ prompt: q.prompt, answer: q.reveal, points: earned });
    setFeedback(q.reveal, "good");
  } else {
    state.results.push({ prompt: q.prompt, answer: "gave up", points: 0 });
    setFeedback("Skipped.", "bad");
  }
  renderReveal(q, null);
  render();
  el.nextBtn.focus();
});

el.nextBtn.addEventListener("click", () => {
  state.index += 1;
  state.answered = false;
  state.found = [];
  render();
  clearInput();
});

el.restartBtn.addEventListener("click", newGame);

function setFeedback(text, kind) {
  el.feedback.textContent = text;
  el.feedback.className = `feedback ${kind}`;
}

function shake(node) {
  node.classList.remove("shake");
  void node.offsetWidth; // forces the browser to restart the animation
  node.classList.add("shake");
}

// ---- 6. The bubbles ----
// How many bubbles the x-th miss releases: a random draw from a normal
// (bell-curve) distribution centred on x^2 with spread x, so it grows
// roughly like x^2 but never by a predictable amount. It's always at
// least 1, and always more than the previous miss so the swarm keeps growing.
function burstSize(x, previous) {
  const draw = Math.round(x * x + x * randomNormal());
  return Math.max(1, previous + 1, draw);
}

// A standard normal random number (mean 0, spread 1), made from two
// uniform random numbers with the Box–Muller trick.
function randomNormal() {
  const u = 1 - Math.random(); // in (0, 1], so log(u) is safe
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Check once whether the gif loads. If it's missing, fall back to an emoji.
let gifWorks = false;
const probe = new Image();
probe.onload = () => (gifWorks = true);
probe.src = GAME_CONFIG.failGif;

function releaseBubbles(count) {
  const room = GAME_CONFIG.maxBubbles - el.bubbleLayer.childElementCount;
  const n = Math.max(0, Math.min(count, room));
  // Spread the spawns out: a few bubbles appear instantly, thousands take up to 4 seconds.
  const spreadMs = Math.min(4000, n * 15);
  for (let i = 0; i < n; i++) {
    setTimeout(spawnBubble, Math.random() * spreadMs);
  }
}

function spawnBubble() {
  const b = gifWorks ? document.createElement("img") : document.createElement("span");
  if (gifWorks) b.src = GAME_CONFIG.failGif;
  else b.textContent = "🫧";
  b.className = "bubble";

  // Random size, position, sideways drift, and speed for each bubble.
  const size = 40 + Math.random() * 80;
  b.style.left = `${Math.random() * 100}vw`;
  b.style.setProperty("--size", `${size}px`);
  b.style.setProperty("--drift", `${(Math.random() - 0.5) * 200}px`);
  b.style.setProperty("--dur", `${2 + Math.random() * 2}s`);

  // Remove it from the page once its animation finishes.
  b.addEventListener("animationend", () => b.remove());
  el.bubbleLayer.appendChild(b);
}

// The big-victory explosion: bubbles fly out from the centre in every
// direction. Each gets a random angle and distance (as --dx/--dy), and
// the CSS "burst" animation moves it there from the middle of the screen.
function explode() {
  flash();
  const reach = Math.hypot(innerWidth, innerHeight) / 2; // centre-to-corner distance
  for (let i = 0; i < GAME_CONFIG.explosionCount; i++) {
    const b = gifWorks ? document.createElement("img") : document.createElement("span");
    if (gifWorks) b.src = GAME_CONFIG.failGif;
    else b.textContent = "🫧";
    b.className = "bubble burst";

    const angle = Math.random() * 2 * Math.PI;
    const dist = reach * (0.3 + Math.random() * 0.9); // some stay on screen, most fly off
    b.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
    b.style.setProperty("--dy", `${Math.sin(angle) * dist}px`);
    b.style.setProperty("--size", `${60 + Math.random() * 100}px`);
    b.style.setProperty("--spin", `${(Math.random() - 0.5) * 720}deg`);
    b.style.setProperty("--dur", `${1 + Math.random() * 1.2}s`);
    b.style.animationDelay = `${Math.random() * 120}ms`;

    b.addEventListener("animationend", () => b.remove());
    el.bubbleLayer.appendChild(b);
  }
}

// A quick white flash from the centre, so the drop really hits.
function flash() {
  const f = document.createElement("div");
  f.className = "flash";
  f.addEventListener("animationend", () => f.remove());
  el.bubbleLayer.appendChild(f);
}

// ---- 7. The miss sound, more bass-boosted with every miss ----
// The Web Audio API lets us run a sound through a chain of effects
// ("nodes"), like guitar pedals:
//   sound → bass boost → drive (louder) → clipper (distortion) → volume → speakers
// Each miss turns the bass and the distortion up a notch.
const audio = new AudioContext();
let noBuffer = null;   // the decoded sound, ready to play
let noFallback = false; // true if we can only play it plainly (no effects)
let playing = null;    // the copy playing now, so a new miss can cut it off

// Load and decode the sound once, at startup.
fetch(GAME_CONFIG.failSound)
  .then((res) => res.arrayBuffer())
  .then((bytes) => audio.decodeAudioData(bytes))
  .then((buffer) => (noBuffer = buffer))
  .catch(() => {
    // Opening index.html straight from disk (file://) blocks fetch().
    noFallback = true;
    console.warn("Sound loaded without bass boost. For the full effect run: python3 -m http.server");
  });

function playNo(misses) {
  if (!noBuffer) {
    if (noFallback) new Audio(GAME_CONFIG.failSound).play().catch(() => {});
    return;
  }
  audio.resume(); // browsers keep audio paused until the player has clicked or typed
  playing?.stop();

  const boost = Math.min(misses - 1, 10); // 0 on the first miss (clean), maxes out at 10

  const source = audio.createBufferSource();
  source.buffer = noBuffer;

  const bass = audio.createBiquadFilter();
  bass.type = "lowshelf";        // raise everything below the frequency…
  bass.frequency.value = 150;    // …150 Hz: the bass
  bass.gain.value = boost * 3.5; // by up to +35 dB

  const drive = audio.createGain();
  drive.gain.value = 1 + boost * 0.6;

  const clipper = audio.createWaveShaper();
  clipper.curve = boost ? clipCurve(1 + boost) : null; // null = no distortion

  const volume = audio.createGain();
  volume.gain.value = 0.9;

  source.connect(bass).connect(drive).connect(clipper).connect(volume).connect(audio.destination);
  source.start();
  playing = source;
}

// A soft-clipping curve: squashes loud parts so they distort instead of
// getting louder forever. Bigger k = harsher distortion.
function clipCurve(k) {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1; // from -1 to 1
    curve[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  return curve;
}

// The victory sound needs no effects, so a plain Audio player does the job.
// (Unlike fetch, this works even when the page is opened by double-click.)
const victory = new Audio(GAME_CONFIG.victorySound);

function playVictory() {
  playing?.stop();          // cut off any NOOO still playing
  victory.currentTime = 0;  // rewind, in case it's still playing from last time
  victory.play().catch(() => {}); // .catch: ignore it if the browser refuses
  setTimeout(explode, GAME_CONFIG.victoryDropMs); // time the explosion to the drop
}

// A small "ding" for correct answers below the victory threshold.
// No sound file: two notes are synthesized on the spot with oscillators,
// each fading out quickly, the second higher than the first.
function playDing() {
  audio.resume();
  playing?.stop(); // cut off any NOOO still playing
  const now = audio.currentTime;
  [[659.25, 0], [987.77, 0.09]].forEach(([freq, delay]) => { // notes E5 then B5
    const osc = audio.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = freq;
    const env = audio.createGain();
    env.gain.setValueAtTime(0.0001, now + delay);
    env.gain.exponentialRampToValueAtTime(0.35, now + delay + 0.01); // quick attack
    env.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.5); // ring out
    osc.connect(env).connect(audio.destination);
    osc.start(now + delay);
    osc.stop(now + delay + 0.55);
  });
}

// ---- 8. Marine snow: tiny specks drifting up in the background ----
function makeSnow(count) {
  el.snow.innerHTML = Array.from({ length: count }, () => {
    const size = 1 + Math.random() * 3;
    return `<span class="speck" style="left:${Math.random() * 100}%;top:${100 + Math.random() * 20}%;` +
      `width:${size}px;height:${size}px;animation-duration:${18 + Math.random() * 25}s;` +
      `animation-delay:-${Math.random() * 40}s"></span>`;
  }).join("");
}

// ---- 9. Go! ----
buildGauge();
makeSnow(45);
newGame();
