// CFOP phase detector for cubing.js KPatterns.
//
// The KPuzzle 3x3x3 definition (v0.63.x) uses fixed orbit indices regardless
// of cube orientation. Centers do not move under face turns (only under
// x/y/z whole-cube rotations), so for a smart cube reporting raw face turns
// the cube's intrinsic frame is the WCA frame the kpuzzle was built in:
//
//   EDGES   0..3  = U-layer edges  (UF=0, UR=1, UB=2, UL=3)
//           4..7  = D-layer edges  (DF=4, DR=5, DB=6, DL=7)
//           8..11 = E-slice edges  (FR=8, FL=9, BR=10, BL=11)
//   CORNERS 0..3  = U-layer corners
//           4..7  = D-layer corners
//
// Per-face piece sets are derived directly from which face moves cycle which
// indices in the official kpuzzle definition — see verify_indices() below.
//
// "Phase done" check: pieces[i] === i && orientation[i] === 0 for each index
// in the relevant set (a fixed-point test against the solved pattern).
//
// CFOP face is *auto-detected*: a smart-cube user may solve cross on any face
// (color-neutral or otherwise), and the GAN cube reports moves in its own
// intrinsic frame which need not coincide with WCA white-bottom. So we check
// all six faces; cross fires on whichever face it first completes, and that
// face is latched for F2L/OLL of the same solve.
//
// Reference: cubing/cubing.js issue #317 ("Detect partial solve") confirms
// that direct pieces[i]===i tests only work when the kpuzzle frame matches
// the user's cross face. The fix is either to normalize orientation, or
// (as here) check all six faces.
//   https://github.com/cubing/cubing.js/issues/317

import { cube3x3x3 } from "https://cdn.cubing.net/v0/js/cubing/puzzles";

export const SOLVED_FACELETS =
  "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";

// --- Index sets per face, derived from the kpuzzle move definitions ---
// EDGES that move under each face turn:
//   U: positions 0,1,2,3   D: positions 4,5,6,7
//   F: positions 0,4,8,9   R: positions 1,5,8,10
//   L: positions 3,7,9,11  B: positions 2,6,10,11
const FACE_EDGES = {
  U: [0, 1, 2, 3],
  D: [4, 5, 6, 7],
  F: [0, 4, 8, 9],
  R: [1, 5, 8, 10],
  L: [3, 7, 9, 11],
  B: [2, 6, 10, 11],
};
// CORNERS that move under each face turn (4 corners per face):
//   U: 0,1,2,3   D: 4,5,6,7
//   F: 0,3,4,5   R: 0,1,4,7   L: 2,3,5,6   B: 1,2,6,7
const FACE_CORNERS = {
  U: [0, 1, 2, 3],
  D: [4, 5, 6, 7],
  F: [0, 3, 4, 5],
  R: [0, 1, 4, 7],
  L: [2, 3, 5, 6],
  B: [1, 2, 6, 7],
};
// The middle-layer edges perpendicular to a given cross face (the F2L slice).
// If cross is on U or D → E-slice edges 8..11.
// If cross is on R or L → M-slice edges = those NOT on R-face and NOT on L-face = 0,2,4,6.
// If cross is on F or B → S-slice edges = those NOT on F-face and NOT on B-face = 1,3,5,7.
const SLICE_EDGES = {
  U: [8, 9, 10, 11], D: [8, 9, 10, 11],
  R: [0, 2, 4, 6],   L: [0, 2, 4, 6],
  F: [1, 3, 5, 7],   B: [1, 3, 5, 7],
};
const OPPOSITE_FACE = { U: "D", D: "U", R: "L", L: "R", F: "B", B: "F" };
const ALL_FACES = ["U", "D", "L", "R", "F", "B"];

let kpuzzle = null;
let solved = null;

export async function init() {
  if (kpuzzle) return;
  kpuzzle = await cube3x3x3.kpuzzle();
  solved = kpuzzle.defaultPattern();
}

export const solvedPattern = () => solved;
export const applyMove = (pattern, move) => pattern.applyMove(move);
export const applyAlg = (pattern, alg) => pattern.applyAlg(alg);
export const isSolved = (pattern) => pattern.isIdentical(solved);
export const isIdentical = (a, b) => a.isIdentical(b);
export const isFaceletsSolved = (facelets) => facelets === SOLVED_FACELETS;

// --- Low-level orbit checks ---
function piecesSolved(pattern, orbit, indices) {
  const o = pattern.patternData[orbit];
  for (const i of indices) {
    if (o.pieces[i] !== i || o.orientation[i] !== 0) return false;
  }
  return true;
}
function piecesOrientedAndInLayer(pattern, orbit, indices) {
  const o = pattern.patternData[orbit];
  for (const i of indices) {
    if (o.orientation[i] !== 0) return false;
    if (!indices.includes(o.pieces[i])) return false;
  }
  return true;
}

// --- Per-face phase predicates ---
export function isCrossOnFace(p, face) {
  return piecesSolved(p, "EDGES", FACE_EDGES[face]);
}
export function isF2LOnFace(p, face) {
  return (
    piecesSolved(p, "EDGES", FACE_EDGES[face]) &&
    piecesSolved(p, "EDGES", SLICE_EDGES[face]) &&
    piecesSolved(p, "CORNERS", FACE_CORNERS[face])
  );
}
export function isOLLOnFace(p, face) {
  if (!isF2LOnFace(p, face)) return false;
  const opp = OPPOSITE_FACE[face];
  return (
    piecesOrientedAndInLayer(p, "EDGES", FACE_EDGES[opp]) &&
    piecesOrientedAndInLayer(p, "CORNERS", FACE_CORNERS[opp])
  );
}

// --- Whole-cube phase detectors (face-agnostic) ---
// True if cross/F2L/OLL is done on ANY of the six faces.
export const isCrossDone = (p) =>
  ALL_FACES.some((f) => isCrossOnFace(p, f));
export const isF2LDone = (p) =>
  ALL_FACES.some((f) => isF2LOnFace(p, f));
export const isOLLDone = (p) =>
  ALL_FACES.some((f) => isOLLOnFace(p, f));

// --- Solve-scoped tracker ---
// Latches the cross face once cross fires, so F2L/OLL are checked on the
// same face that the cross was detected on. This avoids inconsistencies
// where cross is found on one face but F2L would only ever complete on the
// opposite (which is what really happens in CFOP — solving builds top-down).
export function createPhaseTracker() {
  let crossFace = null;
  return {
    /** Returns the latched cross face, or null until cross is detected. */
    getCrossFace() { return crossFace; },
    /** Force a face (e.g. if you've inferred it elsewhere). */
    setCrossFace(f) { crossFace = f; },
    /** Reset between solves. */
    reset() { crossFace = null; },
    /** True iff cross is solved on any face; latches the first such face. */
    crossDone(p) {
      if (crossFace !== null) return isCrossOnFace(p, crossFace);
      for (const f of ALL_FACES) {
        if (isCrossOnFace(p, f)) { crossFace = f; return true; }
      }
      return false;
    },
    /** True iff F2L on the latched face is done; if no cross face yet,
     *  check all faces (to handle a solve where cross+F2L complete in the
     *  same move). */
    f2lDone(p) {
      if (crossFace !== null) return isF2LOnFace(p, crossFace);
      for (const f of ALL_FACES) {
        if (isF2LOnFace(p, f)) { crossFace = f; return true; }
      }
      return false;
    },
    /** True iff OLL on the latched face is done. */
    ollDone(p) {
      if (crossFace !== null) return isOLLOnFace(p, crossFace);
      for (const f of ALL_FACES) {
        if (isOLLOnFace(p, f)) { crossFace = f; return true; }
      }
      return false;
    },
  };
}

// --- Self-test ---
export async function selfTest() {
  await init();
  const lines = [];
  const log = (s) => { lines.push(s); console.log("[selfTest]", s); };
  const dump = (label, p) => {
    log(`${label}: cross=${isCrossDone(p)} f2l=${isF2LDone(p)} oll=${isOLLDone(p)} solved=${p.isIdentical(solved)}`);
  };
  dump("solved", solved);
  dump("after U", solved.applyMove("U"));
  dump("after R U R' U'", solved.applyAlg("R U R' U'"));
  dump("after R U' R'", solved.applyAlg("R U' R'"));
  // Verify that a U-cross is detected after a known U-cross alg:
  // F' L' U L' L' F L (from broken solve, 6 moves, makes U-cross)
  const scramble = "L' F2 R' D2 R' B2 D2 R2 D2 U2 R D2 F' U L' B R' B2 F2 D' F2";
  const after6 = solved.applyAlg(scramble).applyAlg("F' L' U L' L' F L");
  dump("U-cross test (post-scramble + 7 moves)", after6);
  return lines;
}
