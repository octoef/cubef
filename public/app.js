import { connectGanCube } from "https://esm.sh/gan-web-bluetooth@3.0.2";
import { randomScrambleForEvent } from "https://cdn.cubing.net/v0/js/cubing/scramble";
import { Alg } from "https://cdn.cubing.net/v0/js/cubing/alg";
import "https://cdn.cubing.net/v0/js/cubing/twisty";
import * as Cube from "./cube.js";
import { identifyOLL, identifyPLL } from "./recognition.js";

const STATE = {
  IDLE: "IDLE",
  SCRAMBLE_GENERATED: "SCRAMBLE_GENERATED",
  AWAITING_SCRAMBLE: "AWAITING_SCRAMBLE",
  READY: "READY",
  SOLVING: "SOLVING",
  DONE: "DONE",
};

const $ = (id) => document.getElementById(id);

const ui = {
  connect: $("connect"),
  newScramble: $("newScramble"),
  markSolved: $("markSolved"),
  device: $("device"),
  pill: $("pill"),
  message: $("message"),
  scramble: $("scramble"),
  twisty: $("twisty"),
  facelets: $("facelets"),
  timer: $("timer"),
  doneBox: $("done"),
  doneTime: $("doneTime"),
  doneSolution: $("doneSolution"),
  phaseCross: $("phaseCross"),
  phaseF2L: $("phaseF2L"),
  phaseOLL: $("phaseOLL"),
  phasePLL: $("phasePLL"),
  phaseIndicator: $("phaseIndicator"),
  recognition: $("recognition"),
  // ollName, ollAlg, ollDiagram, pllName, pllAlg, pllDiagram are populated
  // dynamically by renderRecognition() — leaving them out of initial HTML
  // dodges a cubing.js IntersectionObserver bug that prevents twisty-players
  // from rendering when they're inside a display:none parent at page load.
  debug: $("debug"),
  dDE: $("d-de"),
  dEE: $("d-ee"),
  dDC: $("d-dc"),
  dUE: $("d-ue"),
  dUC: $("d-uc"),
  dChecks: $("d-checks"),
  errors: $("errors"),
};

let state = STATE.IDLE;
let conn = null;
let scrambleAlg = null;        // Alg from cubing.js
let targetPattern = null;      // KPattern after scramble applied to solved
let virtualPattern = null;     // KPattern tracking the cube's actual state
let solveStartMs = null;
let solveMoves = [];           // [{move, t}] — reset every solve
let consumedMoves = [];        // original scramble moves fully completed (green text)
let correctionsQueue = [];     // live corrections to apply before resuming originals (red text)
let originalsRemaining = [];   // [{move, originalText}] — head morphs on partial progress; originalText is the as-scrambled label
let phaseTimes = { cross: null, f2l: null, oll: null };
let phasePatterns = { atF2L: null, atOLL: null };
let phaseTracker = Cube.createPhaseTracker();
let timerRaf = null;
let flashTimer = null;

function moveFace(m) {
  return m && m[0];
}
function moveQuarters(m) {
  if (m.endsWith("'")) return 3;
  if (m.endsWith("2")) return 2;
  return 1;
}
function moveFromQuarters(face, q) {
  q = ((q % 4) + 4) % 4;
  if (q === 0) return null;
  if (q === 1) return face;
  if (q === 2) return face + "2";
  return face + "'";
}
function inverseMove(m) {
  if (m.endsWith("'")) return m.slice(0, -1);
  if (m.endsWith("2")) return m;
  return m + "'";
}

// User solves with yellow on top physically. Prepend x2 to every twisty-player
// setup so the visual cube is rotated 180° around the L-R axis: what cubing.js
// would draw on U appears on D, and vice versa. Subsequent face moves the user
// makes are still applied via experimentalAddMove() AFTER setup, so state
// evolution matches the user's physical cube exactly.
const VIEW_ROT = "x2";

function resetTwisty() {
  ui.twisty.experimentalSetupAlg = VIEW_ROT;
  ui.twisty.experimentalSetupAnchor = "start";
  ui.twisty.alg = "";
}

function renderScramble() {
  ui.scramble.innerHTML = "";
  if (consumedMoves.length === 0 && correctionsQueue.length === 0 && originalsRemaining.length === 0) {
    ui.scramble.textContent = "—";
    return;
  }
  const parts = [];
  consumedMoves.forEach((m) => parts.push({ text: m, cls: "move-done" }));
  correctionsQueue.forEach((m) => parts.push({ text: m, cls: "move-correction" }));
  originalsRemaining.forEach((o, i) => {
    parts.push({ text: i === 0 ? o.move : o.originalText, cls: "move-pending" });
  });

  const nextIdx =
    consumedMoves.length +
    (correctionsQueue.length > 0 ? 0 : (originalsRemaining.length > 0 ? 0 : -1));
  if (nextIdx >= 0 && parts[nextIdx]) parts[nextIdx].cls = "move-next";

  parts.forEach((p, i) => {
    if (i > 0) ui.scramble.appendChild(document.createTextNode(" "));
    const span = document.createElement("span");
    span.textContent = p.text;
    span.className = p.cls;
    ui.scramble.appendChild(span);
  });
}

function flashScramble(_kind) {
  // Visual feedback is encoded in the per-letter color classes
  // (move-done = green, move-correction = red, move-next = blue).
  // No background flash.
}

function setState(next) {
  state = next;
  ui.pill.textContent = next;
  ui.pill.dataset.state = next;
  renderForState();
}

function renderForState() {
  ui.scramble.hidden =
    state === STATE.IDLE ||
    state === STATE.READY ||
    state === STATE.SOLVING ||
    state === STATE.DONE;
  ui.phaseIndicator.style.display =
    state === STATE.SOLVING || state === STATE.DONE ? "flex" : "none";
  ui.debug.hidden = !(state === STATE.SOLVING || state === STATE.DONE);

  switch (state) {
    case STATE.IDLE:
      ui.message.textContent = conn
        ? "Cube must be solved before scrambling. Solve it, then click New scramble."
        : "Connect a GAN cube to begin.";
      ui.scramble.textContent = "—";
      ui.timer.textContent = "0.000";
      ui.doneBox.hidden = true;
      ui.newScramble.disabled = !conn;
      ui.markSolved.disabled = !conn;
      break;
    case STATE.SCRAMBLE_GENERATED:
      ui.message.textContent = "Perform the scramble on the cube.";
      ui.timer.textContent = "0.000";
      ui.doneBox.hidden = true;
      ui.newScramble.disabled = true;
      ui.markSolved.disabled = true;
      break;
    case STATE.AWAITING_SCRAMBLE:
      ui.message.textContent = "Scrambling…";
      break;
    case STATE.READY:
      ui.message.textContent = "Ready — first turn starts the timer.";
      break;
    case STATE.SOLVING:
      ui.message.textContent = "Solving…";
      break;
    case STATE.DONE:
      ui.message.textContent = "Solved.";
      ui.doneBox.hidden = false;
      ui.newScramble.disabled = false;
      ui.markSolved.disabled = false;
      break;
  }
}

function updatePhaseIndicator() {
  const order = ["cross", "f2l", "oll", "pll"];
  const done = {
    cross: phaseTimes.cross != null,
    f2l: phaseTimes.f2l != null,
    oll: phaseTimes.oll != null,
    pll: state === STATE.DONE,
  };
  let activeSet = false;
  for (const p of order) {
    const el = ui.phaseIndicator.querySelector(`[data-phase="${p}"]`);
    el.classList.remove("done", "active");
    if (done[p]) el.classList.add("done");
    else if (!activeSet) { el.classList.add("active"); activeSet = true; }
  }
}

function logError(msg) {
  const line = document.createElement("div");
  line.textContent = msg;
  ui.errors.prepend(line);
  console.error(msg);
}

window.addEventListener("error", (e) => logError(`window error: ${e.message}`));
window.addEventListener("unhandledrejection", (e) =>
  logError(`unhandled: ${e.reason?.message ?? e.reason}`),
);

Cube.selfTest().catch((e) => logError(`selfTest failed: ${e.message}`));

function fmtTime(ms) {
  const s = ms / 1000;
  if (s < 60) return s.toFixed(3);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(3).padStart(6, "0")}`;
}

function tickTimer() {
  if (state !== STATE.SOLVING) return;
  ui.timer.textContent = fmtTime(performance.now() - solveStartMs);
  timerRaf = requestAnimationFrame(tickTimer);
}

async function connect() {
  ui.connect.disabled = true;
  ui.message.textContent = "Pairing…";
  try {
    await Cube.init();
    conn = await connectGanCube();
    const name = conn.deviceName ?? conn.deviceMAC ?? "(unknown)";
    ui.device.textContent = name;

    conn.events$.subscribe((event) => {
      if (event.type === "FACELETS") onFacelets(event);
      else if (event.type === "MOVE") onMove(event);
      else if (event.type === "DISCONNECT") onDisconnect();
    });

    await conn.sendCubeCommand({ type: "REQUEST_FACELETS" });
    setState(STATE.IDLE);
  } catch (err) {
    logError(`connect failed: ${err.message}`);
    ui.connect.disabled = false;
    ui.message.textContent = `Error: ${err.message}`;
  }
}

function onFacelets(event) {
  ui.facelets.hidden = false;
  ui.facelets.innerHTML = `<b>FACELETS</b>${event.facelets}`;
  if (!Cube.isFaceletsSolved(event.facelets)) {
    ui.message.textContent =
      "Cube reads as not solved. Solve it, or click Mark solved.";
    return;
  }
  if (state === STATE.IDLE) generateScramble();
}

async function generateScramble() {
  scrambleAlg = await randomScrambleForEvent("333");
  const scrambleStr = scrambleAlg.toString();
  virtualPattern = Cube.solvedPattern();
  targetPattern = Cube.applyAlg(virtualPattern, scrambleAlg);
  solveMoves = [];
  consumedMoves = [];
  correctionsQueue = [];
  originalsRemaining = scrambleStr.split(/\s+/).filter(Boolean).map((m) => ({ move: m, originalText: m }));
  resetTwisty();
  renderScramble();
  setState(STATE.SCRAMBLE_GENERATED);
}

function onMove(event) {
  const move = event.move;
  if (!virtualPattern) return;

  virtualPattern = Cube.applyMove(virtualPattern, move);
  ui.twisty.experimentalAddMove(move);

  if (state === STATE.SCRAMBLE_GENERATED) setState(STATE.AWAITING_SCRAMBLE);

  if (state === STATE.AWAITING_SCRAMBLE) {
    if (correctionsQueue.length > 0) {
      const head = correctionsQueue[0];
      if (moveFace(head) === moveFace(move)) {
        const remaining = (moveQuarters(head) - moveQuarters(move) + 4) % 4;
        const newHead = moveFromQuarters(moveFace(head), remaining);
        if (newHead === null) correctionsQueue.shift();
        else correctionsQueue[0] = newHead;
        flashScramble("ok");
      } else {
        correctionsQueue.unshift(inverseMove(move));
        flashScramble("wrong");
      }
    } else if (originalsRemaining.length > 0) {
      const head = originalsRemaining[0];
      if (moveFace(head.move) === moveFace(move)) {
        const remaining = (moveQuarters(head.move) - moveQuarters(move) + 4) % 4;
        const newHead = moveFromQuarters(moveFace(head.move), remaining);
        if (newHead === null) {
          consumedMoves.push(head.originalText);
          originalsRemaining.shift();
        } else {
          head.move = newHead;
        }
        flashScramble("ok");
      } else {
        correctionsQueue.unshift(inverseMove(move));
        flashScramble("wrong");
      }
    }
    renderScramble();
    if (Cube.isIdentical(virtualPattern, targetPattern)) setState(STATE.READY);
    return;
  }

  if (state === STATE.READY) {
    solveStartMs = performance.now();
    phaseTimes = { cross: null, f2l: null, oll: null };
    phasePatterns = { atF2L: null, atOLL: null };
    phaseTracker = Cube.createPhaseTracker();
    solveMoves.push({ move, t: 0 });
    setState(STATE.SOLVING);
    updatePhaseIndicator();
    timerRaf = requestAnimationFrame(tickTimer);
    checkPhaseProgress(0);
    if (Cube.isSolved(virtualPattern)) finishSolve();
    return;
  }

  if (state === STATE.SOLVING) {
    const elapsed = Math.round(performance.now() - solveStartMs);
    solveMoves.push({ move, t: elapsed });
    checkPhaseProgress(elapsed);
    if (Cube.isSolved(virtualPattern)) finishSolve();
  }
}

function checkPhaseProgress(elapsed) {
  const cross = phaseTracker.crossDone(virtualPattern);
  const f2l   = phaseTracker.f2lDone(virtualPattern);
  const oll   = phaseTracker.ollDone(virtualPattern);
  if (phaseTimes.cross == null && cross) phaseTimes.cross = elapsed;
  if (phaseTimes.f2l   == null && f2l)   { phaseTimes.f2l = elapsed; phasePatterns.atF2L = virtualPattern; }
  if (phaseTimes.oll   == null && oll)   { phaseTimes.oll = elapsed; phasePatterns.atOLL = virtualPattern; }
  updatePhaseIndicator();
  updateDebugPanel(cross, f2l, oll);
}

function fmtArrSeg(pieces, orient, indices) {
  return indices.map((i) => {
    const ok = pieces[i] === i && orient[i] === 0;
    return `<span class="${ok ? "ok" : "no"}">${i}:${pieces[i]}/${orient[i]}</span>`;
  }).join(" ");
}

function updateDebugPanel(cross, f2l, oll) {
  if (!virtualPattern) return;
  const e = virtualPattern.patternData.EDGES;
  const c = virtualPattern.patternData.CORNERS;
  ui.dDE.innerHTML = fmtArrSeg(e.pieces, e.orientation, [4, 5, 6, 7]);
  ui.dEE.innerHTML = fmtArrSeg(e.pieces, e.orientation, [8, 9, 10, 11]);
  ui.dDC.innerHTML = fmtArrSeg(c.pieces, c.orientation, [4, 5, 6, 7]);
  ui.dUE.innerHTML = fmtArrSeg(e.pieces, e.orientation, [0, 1, 2, 3]);
  ui.dUC.innerHTML = fmtArrSeg(c.pieces, c.orientation, [0, 1, 2, 3]);
  ui.dChecks.innerHTML =
    `<span class="${cross ? "ok" : "no"}">cross=${cross}</span> ` +
    `<span class="${f2l ? "ok" : "no"}">f2l=${f2l}</span> ` +
    `<span class="${oll ? "ok" : "no"}">oll=${oll}</span>`;
}

function fmtPhase(ms) {
  if (ms == null) return "—";
  return (ms / 1000).toFixed(2);
}

async function finishSolve() {
  cancelAnimationFrame(timerRaf);
  const time_ms = Math.round(performance.now() - solveStartMs);
  ui.timer.textContent = fmtTime(time_ms);
  ui.doneTime.textContent = fmtTime(time_ms);
  ui.doneSolution.textContent = solveMoves.map((m) => m.move).join(" ");
  renderPhases(time_ms);
  setState(STATE.DONE);
  // Render after DONE panel is visible — twisty-player can't init its
  // scene while inside a display:none parent.
  await customElements.whenDefined("twisty-player");
  await renderRecognition();
  jumpReplay("solved");

  try {
    const resp = await fetch("/api/solves", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scramble: scrambleAlg.toString(),
        solution: solveMoves,
        time_ms,
        cube_model: ui.device.textContent,
        cross_ms: phaseTimes.cross,
        f2l_ms: phaseTimes.f2l,
        oll_ms: phaseTimes.oll,
      }),
    });
    if (!resp.ok) logError(`POST /api/solves: ${resp.status}`);
  } catch (e) {
    logError(`POST /api/solves failed: ${e.message}`);
  }
}

// Render the recognition row.
//
// cubing.js's <twisty-player> uses a lazy-init IntersectionObserver gated
// on intersectionRect.height > 0. When a player is first connected inside
// a display:none ancestor (the #done panel before a solve completes), the
// per-instance init gate latches "not yet" and the 3D scene is never
// created — and the gate doesn't recover even after the ancestor becomes
// visible. Worse, the failure leaks: a fresh twisty-player appended into
// the same parent that previously held a poisoned one also fails.
//
// Workaround: keep ONE off-screen <twisty-player> appended directly to
// <body> (which is never display:none). For each case (OLL, PLL) we set
// its setup-alg, wait a beat for the scene to update, call
// experimentalScreenshot() to extract a PNG data URL, and blit it into
// the recognition row as an <img>. This sidesteps the IntersectionObserver
// bug entirely for the case diagrams while still using cubing.js's
// canonical 3D renderer (so colors, rotation, hint stickers all match the
// main twisty-player).
//
// We also prepend `x2 ` (VIEW_ROT) to each setup-alg so the diagrams render
// rotated 180° around the L-R axis — yellow on top, matching the user's
// physical cube orientation.

// Off-screen player used to render OLL/PLL case states into <img> blits.
// Larger than the on-screen 120px slot so the rasterised PNG looks crisp
// after CSS downsizing.
let offscreenPlayer = null;
function ensureOffscreenPlayer() {
  if (offscreenPlayer) return offscreenPlayer;
  const tp = document.createElement("twisty-player");
  tp.setAttribute("puzzle", "3x3x3");
  tp.setAttribute("background", "none");
  tp.setAttribute("control-panel", "none");
  tp.setAttribute("hint-facelets", "none");
  // Position off-screen but in flow so cubing.js's IntersectionObserver
  // sees a non-zero intersectionRect against the viewport.
  tp.style.cssText =
    "position:fixed;left:-9999px;top:-9999px;width:600px;height:600px;" +
    "pointer-events:none;visibility:hidden;";
  document.body.appendChild(tp);
  offscreenPlayer = tp;
  return tp;
}

function setupAlgFor(canonAlg) {
  if (!canonAlg) return VIEW_ROT;
  try {
    return `${VIEW_ROT} ${new Alg(canonAlg).invert().toString()}`;
  } catch (e) {
    logError(`diagram setup failed: ${e.message}`);
    return VIEW_ROT;
  }
}

function escapeAttr(s) {
  return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

// Drive the off-screen player to a given setup state and capture a PNG
// data URL. Returns "" if capture fails (caller falls back to a blank
// placeholder so the layout stays stable).
async function captureCaseDiagram(setupAlg) {
  const tp = ensureOffscreenPlayer();
  tp.experimentalSetupAlg = setupAlg;
  tp.experimentalSetupAnchor = "end";
  tp.alg = "";
  // Two rAF ticks let the cubing.js scheduler apply the setup and re-render
  // before we read pixels back. Empirically a single rAF can race the
  // three.js frame; two is reliable.
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // Plus one short timeout to cover the texture-load path on first capture.
  await new Promise((r) => setTimeout(r, 80));
  try {
    const dataUrl = await tp.experimentalScreenshot();
    if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/")) {
      return dataUrl;
    }
    logError(`screenshot returned non-data-URL: ${typeof dataUrl}`);
    return "";
  } catch (e) {
    logError(`screenshot failed: ${e.message}`);
    return "";
  }
}

async function renderRecognition() {
  const crossFace = phaseTracker.getCrossFace();
  if (!crossFace) return;

  let oll = null, pll = null;
  if (phasePatterns.atF2L) {
    try { oll = identifyOLL(phasePatterns.atF2L, crossFace); }
    catch (e) { logError(`OLL recognize failed: ${e.message}`); }
  }
  if (phasePatterns.atOLL) {
    try { pll = identifyPLL(phasePatterns.atOLL, crossFace); }
    catch (e) { logError(`PLL recognize failed: ${e.message}`); }
  }

  const ollLabel   = oll ? escapeAttr(oll.name) : "(unrecognized)";
  const ollAlgText = oll ? escapeAttr(oll.alg)  : "";
  const pllLabel   = pll ? escapeAttr(pll.name) : "(unrecognized)";
  const pllAlgText = pll ? escapeAttr(pll.alg)  : "";

  // First paint the row with placeholder diagram <img>s so the layout
  // appears immediately. The off-screen renders fill in next.
  ui.recognition.innerHTML = `
    <span class="label">OLL</span>
    <img class="case-diagram" id="ollDiagram" alt="OLL case" />
    <div><div class="name" id="ollName">${ollLabel}</div><div class="alg" id="ollAlg">${ollAlgText}</div></div>
    <span class="label">PLL</span>
    <img class="case-diagram" id="pllDiagram" alt="PLL case" />
    <div><div class="name" id="pllName">${pllLabel}</div><div class="alg" id="pllAlg">${pllAlgText}</div></div>
  `;

  // Capture sequentially — same off-screen player is reused, so we have
  // to wait for one to finish before mutating its setup-alg for the next.
  const ollSetup = setupAlgFor(oll?.alg);
  const pllSetup = setupAlgFor(pll?.alg);

  const ollImg = document.getElementById("ollDiagram");
  const pllImg = document.getElementById("pllDiagram");

  const ollUrl = await captureCaseDiagram(ollSetup);
  if (ollImg && ollUrl) ollImg.src = ollUrl;
  const pllUrl = await captureCaseDiagram(pllSetup);
  if (pllImg && pllUrl) pllImg.src = pllUrl;
}

function renderPhases(totalMs) {
  const c  = phaseTimes.cross;
  const f  = phaseTimes.f2l;
  const o  = phaseTimes.oll;
  const crossDur = c;
  const f2lDur   = f != null && c != null ? f - c : f;
  const ollDur   = o != null && f != null ? o - f : null;
  const pllDur   = o != null ? totalMs - o : null;
  ui.phaseCross.textContent = fmtPhase(crossDur);
  ui.phaseF2L.textContent   = fmtPhase(f2lDur);
  ui.phaseOLL.textContent   = fmtPhase(ollDur);
  ui.phasePLL.textContent   = fmtPhase(pllDur);
}

function onDisconnect() {
  conn = null;
  ui.device.textContent = "(disconnected)";
  ui.connect.disabled = false;
  setState(STATE.IDLE);
}

function moveCountAtPhase(phaseMs) {
  if (phaseMs == null) return 0;
  let count = 0;
  for (const m of solveMoves) {
    if (m.t > phaseMs) break;
    count++;
  }
  return count;
}

function jumpReplay(phase) {
  if (!scrambleAlg) return;
  const moves = solveMoves.map((m) => m.move);
  let label = phase;
  if (phase === "play") {
    ui.twisty.experimentalSetupAlg = `${VIEW_ROT} ${scrambleAlg.toString()}`;
    ui.twisty.experimentalSetupAnchor = "end";
    ui.twisty.alg = moves.join(" ");
    label = "play";
  } else {
    let count = moves.length;
    if (phase === "scrambled") count = 0;
    else if (phase === "cross") count = moveCountAtPhase(phaseTimes.cross);
    else if (phase === "f2l")   count = moveCountAtPhase(phaseTimes.f2l);
    else if (phase === "oll")   count = moveCountAtPhase(phaseTimes.oll);
    const partial = moves.slice(0, count).join(" ");
    ui.twisty.experimentalSetupAlg =
      `${VIEW_ROT} ${scrambleAlg.toString()}` + (partial ? " " + partial : "");
    ui.twisty.experimentalSetupAnchor = "end";
    ui.twisty.alg = "";
  }
  document.querySelectorAll(".replay button").forEach((b) => {
    b.classList.toggle("active", b.dataset.jump === label);
  });
}

document.querySelectorAll(".replay button").forEach((b) => {
  b.addEventListener("click", () => jumpReplay(b.dataset.jump));
});

ui.connect.addEventListener("click", connect);
ui.newScramble.addEventListener("click", () => {
  if (!conn) return;
  generateScramble();
});
ui.markSolved.addEventListener("click", () => {
  if (!conn) return;
  generateScramble();
});

setState(STATE.IDLE);
// Apply the x2 view rotation immediately so the idle cube is shown
// yellow-up too.
ui.twisty.experimentalSetupAlg = VIEW_ROT;
ui.twisty.experimentalSetupAnchor = "start";

// Spin up the off-screen recognition-diagram player early. It needs to
// be mounted in a non-hidden parent for cubing.js's IntersectionObserver
// gate to fire; <body> is always visible, so this primes the renderer
// long before the first solve completes.
customElements.whenDefined("twisty-player").then(() => ensureOffscreenPlayer());

// Debug hook: replay a saved solve to populate the DONE panel without a
// real Bluetooth cube. {scramble, solution:[{move,t}], time_ms, *_ms}.
window.__cubefDebugReplay = async (solve) => {
  scrambleAlg = new Alg(solve.scramble);
  virtualPattern = Cube.applyAlg(Cube.solvedPattern(), scrambleAlg);
  solveMoves = solve.solution;
  phaseTimes = {
    cross: solve.cross_ms ?? null,
    f2l:   solve.f2l_ms   ?? null,
    oll:   solve.oll_ms   ?? null,
  };
  phaseTracker = Cube.createPhaseTracker();
  phasePatterns = { atF2L: null, atOLL: null };
  let p = Cube.applyAlg(Cube.solvedPattern(), scrambleAlg);
  for (const m of solveMoves) {
    p = Cube.applyMove(p, m.move);
    phaseTracker.crossDone(p);
    if (!phasePatterns.atF2L && m.t >= solve.f2l_ms) phasePatterns.atF2L = p;
    if (!phasePatterns.atOLL && m.t >= solve.oll_ms) phasePatterns.atOLL = p;
  }
  virtualPattern = p;
  ui.doneTime.textContent = fmtTime(solve.time_ms);
  ui.doneSolution.textContent = solveMoves.map((m) => m.move).join(" ");
  renderPhases(solve.time_ms);
  setState(STATE.DONE);
  await customElements.whenDefined("twisty-player");
  await renderRecognition();
  jumpReplay("solved");
};
