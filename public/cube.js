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
