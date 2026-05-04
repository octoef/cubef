import { cube3x3x3 } from "https://cdn.cubing.net/v0/js/cubing/puzzles";

export const SOLVED_FACELETS =
  "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";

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

const D_EDGES = [4, 5, 6, 7];
const E_EDGES = [8, 9, 10, 11];
const D_CORNERS = [4, 5, 6, 7];
const U_EDGES = [0, 1, 2, 3];
const U_CORNERS = [0, 1, 2, 3];

function piecesSolved(pattern, orbit, indices) {
  const o = pattern.patternData[orbit];
  for (const i of indices) {
    if (o.pieces[i] !== i || o.orientation[i] !== 0) return false;
  }
  return true;
}

function piecesOriented(pattern, orbit, indices) {
  const o = pattern.patternData[orbit];
  for (const i of indices) {
    if (o.orientation[i] !== 0) return false;
    if (!indices.includes(o.pieces[i])) return false;
  }
  return true;
}

export const isCrossDone = (p) => piecesSolved(p, "EDGES", D_EDGES);

export const isF2LDone = (p) =>
  piecesSolved(p, "EDGES", D_EDGES) &&
  piecesSolved(p, "EDGES", E_EDGES) &&
  piecesSolved(p, "CORNERS", D_CORNERS);

export const isOLLDone = (p) =>
  isF2LDone(p) &&
  piecesOriented(p, "EDGES", U_EDGES) &&
  piecesOriented(p, "CORNERS", U_CORNERS);
