import { connectGanCube } from "https://esm.sh/gan-web-bluetooth@3.0.2";
import { randomScrambleForEvent } from "https://cdn.cubing.net/v0/js/cubing/scramble";
import "https://cdn.cubing.net/v0/js/cubing/twisty";
import * as Cube from "./cube.js";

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
  errors: $("errors"),
};

let state = STATE.IDLE;
let conn = null;
let scrambleAlg = null;        // Alg from cubing.js
let targetPattern = null;      // KPattern after scramble applied to solved
let virtualPattern = null;     // KPattern tracking the cube's actual state
let solveStartMs = null;
let solveMoves = [];           // [{move, t}] — reset every solve
let userMoves = [];            // every move since scramble generated, for live mirror
let timerRaf = null;

function mirrorUserState() {
  ui.twisty.experimentalSetupAlg = userMoves.join(" ");
  ui.twisty.experimentalSetupAnchor = "end";
  ui.twisty.alg = "";
}

function setState(next) {
  state = next;
  ui.pill.textContent = next;
  ui.pill.dataset.state = next;
  renderForState();
}

function renderForState() {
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
  ui.scramble.textContent = scrambleAlg.toString();
  virtualPattern = Cube.solvedPattern();
  targetPattern = Cube.applyAlg(virtualPattern, scrambleAlg);
  solveMoves = [];
  userMoves = [];
  mirrorUserState();
  setState(STATE.SCRAMBLE_GENERATED);
}

function onMove(event) {
  const move = event.move;
  if (!virtualPattern) return;

  userMoves.push(move);
  virtualPattern = Cube.applyMove(virtualPattern, move);
  mirrorUserState();

  if (state === STATE.SCRAMBLE_GENERATED) setState(STATE.AWAITING_SCRAMBLE);

  if (state === STATE.AWAITING_SCRAMBLE) {
    if (Cube.isIdentical(virtualPattern, targetPattern)) setState(STATE.READY);
    return;
  }

  if (state === STATE.READY) {
    solveStartMs = performance.now();
    solveMoves.push({ move, t: 0 });
    setState(STATE.SOLVING);
    timerRaf = requestAnimationFrame(tickTimer);
    if (Cube.isSolved(virtualPattern)) finishSolve();
    return;
  }

  if (state === STATE.SOLVING) {
    solveMoves.push({ move, t: Math.round(performance.now() - solveStartMs) });
    if (Cube.isSolved(virtualPattern)) finishSolve();
  }
}

async function finishSolve() {
  cancelAnimationFrame(timerRaf);
  const time_ms = Math.round(performance.now() - solveStartMs);
  ui.timer.textContent = fmtTime(time_ms);
  ui.doneTime.textContent = fmtTime(time_ms);
  ui.doneSolution.textContent = solveMoves.map((m) => m.move).join(" ");
  setState(STATE.DONE);

  try {
    const resp = await fetch("/api/solves", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scramble: scrambleAlg.toString(),
        solution: solveMoves,
        time_ms,
        cube_model: ui.device.textContent,
      }),
    });
    if (!resp.ok) logError(`POST /api/solves: ${resp.status}`);
  } catch (e) {
    logError(`POST /api/solves failed: ${e.message}`);
  }
}

function onDisconnect() {
  conn = null;
  ui.device.textContent = "(disconnected)";
  ui.connect.disabled = false;
  setState(STATE.IDLE);
}

ui.connect.addEventListener("click", connect);
ui.newScramble.addEventListener("click", () => {
  if (!conn) return;
  conn.sendCubeCommand({ type: "REQUEST_FACELETS" });
});
ui.markSolved.addEventListener("click", () => {
  if (!conn) return;
  generateScramble();
});

setState(STATE.IDLE);
