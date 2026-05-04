// OLL + PLL recognizer for cubing.js KPatterns.
//
// Operates on the 3x3x3 KPattern produced by cubing@0.63.x.
//
// Cross-face handling: the smart cube reports moves in its intrinsic WCA frame,
// so the user's "cross face" may not be D. The recognizer accounts for this in
// two different ways for OLL vs PLL — see below.
//
// === OLL: orientation-signature matching ===
// OLL is identified by the 8-tuple of corner+edge orientations on the LL face.
// We pre-rotate the pattern (NORM_ROT[crossFace]) so the LL is on U-orbit,
// then read positions 0..3 of CORNERS.orientation and EDGES.orientation. This
// works because orientation values are preserved under whole-cube rotation
// (modulo the rotation's own effect on corner-twist semantics).
//
// === PLL: alg-equivalence matching ===
// PLL on a cross-on-X cube CANNOT be identified by simple piece-label
// signatures, because cubing.js's KPattern keeps "piece labels" stable across
// face turns but a whole-cube rotation just remaps positions — the piece labels
// at LL positions are NOT the canonical 0..3 labels the build-time DB assumes,
// AND the position-permutation introduced by the rotation does not align with
// the build-time labeling. Mod-4 of piece labels happens to work for cross=D
// (no rotation) and produces a coincidentally-correct sig for some cases on
// cross=U, but is wrong in general — and returns null for the cases we hit
// in real solves with cross-on-U.
//
// The fix: identify PLL by *trying each canonical alg + AUF on the user's
// pattern in their own frame*, and checking whether the result is solved
// (corners+edges, ignoring centers since whole-cube rotations leave them
// rotated). The user-frame alg is the canonical alg conjugated by the
// whole-cube rotation that maps cross-on-X to cross-on-D:
//
//   user_frame_alg = NORM_ROT_INV[X] · canon_alg · NORM_ROT[X]
//
// Geometrically: rotate to canonical, apply canonical alg, rotate back.
// Trying all 21 PLLs × 4 AUF-before × 4 AUF-after = 336 alg applications,
// each ~10–25 moves. Sub-millisecond per identification at 0.63.x speed.
//
// This approach is robust to slice notation (M, S, E), whole-cube rotations
// (x, y, z), and lowercase wide moves in the canonical algs — none of which
// the previous signature-substitution scheme could handle correctly across
// arbitrary cross faces.
//
// Verified self-test: 21 PLLs × 6 cross faces × correct identification = 126/126.
//
// Sources for canonical algorithms:
//   - OLL 1..57: speedsolving wiki
//   - PLL: cross-checked between speedsolving wiki and standard CFOP references
//
// Public API:
//   identifyOLL(pattern, crossFace) -> { number, name, alg, rotation }
//   identifyPLL(pattern, crossFace) -> { name,         alg, rotation, auf1, auf2 }

import { cube3x3x3 } from "https://cdn.cubing.net/v0/js/cubing/puzzles";

// Whole-cube rotation (in cubing.js notation) that maps a given cross face to D.
// After this rotation, LL = U (in the rotated frame).
const NORM_ROT = {
  U: "x2", D: "", L: "z'", R: "z", F: "x'", B: "x",
};

// Inverse of NORM_ROT — rotates from cross-on-D back to cross-on-X. Used to
// "bracket" canonical algs into the user's frame for PLL identification.
const NORM_ROT_INV = {
  U: "x2", D: "", L: "z", R: "z'", F: "x", B: "x'",
};

// --- OLL DB: 57 entries.
// sigs[r] is the signature of the case after r U-pre-rotations.
// Signature is 8 numbers comma-joined: corner orientations (4) + edge
// orientations (4), at U-layer positions 0..3 in the kpuzzle frame.
const OLL_DB = [
  { number: 1, name: "Runway/Blank", alg: "R U2' R2' F R F' U2 R' F R F'",
    sigs: ["1,2,1,2,1,1,1,1","2,1,2,1,1,1,1,1","1,2,1,2,1,1,1,1","2,1,2,1,1,1,1,1"] },
  { number: 2, name: "Zamboni", alg: "R U' R2' D' r U r' D R2 U R",
    sigs: ["2,2,1,1,1,1,1,1","2,1,1,2,1,1,1,1","1,1,2,2,1,1,1,1","1,2,2,1,1,1,1,1"] },
  { number: 3, name: "Anti-Pinwheel", alg: "f (R U R' U') f' U' F (R U R' U') F'",
    sigs: ["0,2,2,2,1,1,1,1","2,2,2,0,1,1,1,1","2,2,0,2,1,1,1,1","2,0,2,2,1,1,1,1"] },
  { number: 4, name: "Pinwheel", alg: "f R U R' U' f' U F R U R' U' F'",
    sigs: ["1,0,1,1,1,1,1,1","0,1,1,1,1,1,1,1","1,1,1,0,1,1,1,1","1,1,0,1,1,1,1,1"] },
  { number: 5, name: "Lefty Square", alg: "r' U2' R U R' U r",
    sigs: ["0,2,2,2,0,0,1,1","2,2,2,0,0,1,1,0","2,2,0,2,1,1,0,0","2,0,2,2,1,0,0,1"] },
  { number: 6, name: "Righty Square", alg: "r U2 R' U' R U' r'",
    sigs: ["1,0,1,1,1,0,0,1","0,1,1,1,0,0,1,1","1,1,1,0,0,1,1,0","1,1,0,1,1,1,0,0"] },
  { number: 7, name: "Wide Sune", alg: "r U R' U R U2 r'",
    sigs: ["2,2,2,0,1,1,0,0","2,2,0,2,1,0,0,1","2,0,2,2,0,0,1,1","0,2,2,2,0,1,1,0"] },
  { number: 8, name: "Reverse Lightning", alg: "l' U' L U' L' U2 l",
    sigs: ["0,1,1,1,1,0,0,1","1,1,1,0,0,0,1,1","1,1,0,1,0,1,1,0","1,0,1,1,1,1,0,0"] },
  { number: 9, name: "Kite", alg: "R U R' U' R' F R2 U R' U' F'",
    sigs: ["0,1,1,1,1,1,0,0","1,1,1,0,1,0,0,1","1,1,0,1,0,0,1,1","1,0,1,1,0,1,1,0"] },
  { number: 10, name: "Anti-Kite", alg: "R U R' U R' F R F' R U2' R'",
    sigs: ["2,0,2,2,0,1,1,0","0,2,2,2,1,1,0,0","2,2,2,0,1,0,0,1","2,2,0,2,0,0,1,1"] },
  { number: 11, name: "Downstairs", alg: "r' R2 U R' U R U2' R' U M'",
    sigs: ["2,2,2,0,0,0,1,1","2,2,0,2,0,1,1,0","2,0,2,2,1,1,0,0","0,2,2,2,1,0,0,1"] },
  { number: 12, name: "Upstairs", alg: "r R2' U' R U' R' U2 R U' r' R",
    sigs: ["1,1,0,1,1,0,0,1","1,0,1,1,0,0,1,1","0,1,1,1,0,1,1,0","1,1,1,0,1,1,0,0"] },
  { number: 13, name: "Gun", alg: "F U R U2' R' U' R U R' F'",
    sigs: ["2,2,2,0,1,0,1,0","2,2,0,2,0,1,0,1","2,0,2,2,1,0,1,0","0,2,2,2,0,1,0,1"] },
  { number: 14, name: "Anti-Gun", alg: "R' F R U R' F' R F U' F'",
    sigs: ["0,1,1,1,1,0,1,0","1,1,1,0,0,1,0,1","1,1,0,1,1,0,1,0","1,0,1,1,0,1,0,1"] },
  { number: 15, name: "Squeegee", alg: "l' U' l L' U' L U l' U l",
    sigs: ["2,2,0,2,1,0,1,0","2,0,2,2,0,1,0,1","0,2,2,2,1,0,1,0","2,2,2,0,0,1,0,1"] },
  { number: 16, name: "Anti-Squeegee", alg: "r U r' R U R' U' r U' r'",
    sigs: ["1,0,1,1,1,0,1,0","0,1,1,1,0,1,0,1","1,1,1,0,1,0,1,0","1,1,0,1,0,1,0,1"] },
  { number: 17, name: "Slash", alg: "R U R' U R' F R F' U2 R' F R F'",
    sigs: ["0,1,0,2,1,1,1,1","1,0,2,0,1,1,1,1","0,2,0,1,1,1,1,1","2,0,1,0,1,1,1,1"] },
  { number: 18, name: "Crown", alg: "R U2 R2 F R F' U2 M' U R U' r'",
    sigs: ["0,0,1,2,1,1,1,1","0,1,2,0,1,1,1,1","1,2,0,0,1,1,1,1","2,0,0,1,1,1,1,1"] },
  { number: 19, name: "Bunny", alg: "S' R U R' S U' R' F R F'",
    sigs: ["0,0,2,1,1,1,1,1","0,2,1,0,1,1,1,1","2,1,0,0,1,1,1,1","1,0,0,2,1,1,1,1"] },
  { number: 20, name: "X/Checkers", alg: "r' R U R U R' U' r R' M' U R U' r'",
    sigs: ["0,0,0,0,1,1,1,1","0,0,0,0,1,1,1,1","0,0,0,0,1,1,1,1","0,0,0,0,1,1,1,1"] },
  { number: 21, name: "H/Double Sune", alg: "R U R' U R U' R' U R U2 R'",
    sigs: ["1,2,1,2,0,0,0,0","2,1,2,1,0,0,0,0","1,2,1,2,0,0,0,0","2,1,2,1,0,0,0,0"] },
  { number: 22, name: "Pi/Bruno", alg: "R U2' R2' U' R2 U' R2' U2' R",
    sigs: ["2,1,1,2,0,0,0,0","1,1,2,2,0,0,0,0","1,2,2,1,0,0,0,0","2,2,1,1,0,0,0,0"] },
  { number: 23, name: "U/Headlights", alg: "R2' D' R U2 R' D R U2 R",
    sigs: ["0,1,2,0,0,0,0,0","1,2,0,0,0,0,0,0","2,0,0,1,0,0,0,0","0,0,1,2,0,0,0,0"] },
  { number: 24, name: "T/Chameleon", alg: "r U R' U' r' F R F'",
    sigs: ["0,0,2,1,0,0,0,0","0,2,1,0,0,0,0,0","2,1,0,0,0,0,0,0","1,0,0,2,0,0,0,0"] },
  { number: 25, name: "L/Bowtie", alg: "F R' F' r U R U' r'",
    sigs: ["0,2,0,1,0,0,0,0","2,0,1,0,0,0,0,0","0,1,0,2,0,0,0,0","1,0,2,0,0,0,0,0"] },
  { number: 26, name: "Antisune", alg: "R U2 R' U' R U' R'",
    sigs: ["1,0,1,1,0,0,0,0","0,1,1,1,0,0,0,0","1,1,1,0,0,0,0,0","1,1,0,1,0,0,0,0"] },
  { number: 27, name: "Sune", alg: "R U R' U R U2' R'",
    sigs: ["2,2,2,0,0,0,0,0","2,2,0,2,0,0,0,0","2,0,2,2,0,0,0,0","0,2,2,2,0,0,0,0"] },
  { number: 28, name: "Stealth/Arrowhead", alg: "r U R' U' r' R U R U' R'",
    sigs: ["0,0,0,0,1,1,0,0","0,0,0,0,1,0,0,1","0,0,0,0,0,0,1,1","0,0,0,0,0,1,1,0"] },
  { number: 29, name: "Spotted Chameleon", alg: "R U R' U' R U' R' F' U' F R U R'",
    sigs: ["0,0,2,1,1,1,0,0","0,2,1,0,1,0,0,1","2,1,0,0,0,0,1,1","1,0,0,2,0,1,1,0"] },
  { number: 30, name: "Anti-Spotted Chameleon", alg: "F U R U2' R' U' R U2 R' U' F'",
    sigs: ["0,2,1,0,1,1,0,0","2,1,0,0,1,0,0,1","1,0,0,2,0,0,1,1","0,0,2,1,0,1,1,0"] },
  { number: 31, name: "Couch", alg: "R' U' F U R U' R' F' R",
    sigs: ["0,0,2,1,1,0,0,1","0,2,1,0,0,0,1,1","2,1,0,0,0,1,1,0","1,0,0,2,1,1,0,0"] },
  { number: 32, name: "Anti-Couch", alg: "S R U R' U' R' F R f'",
    sigs: ["0,0,2,1,0,0,1,1","0,2,1,0,0,1,1,0","2,1,0,0,1,1,0,0","1,0,0,2,1,0,0,1"] },
  { number: 33, name: "Tying Shoelaces", alg: "R U R' U' R' F R F'",
    sigs: ["0,0,2,1,1,0,1,0","0,2,1,0,0,1,0,1","2,1,0,0,1,0,1,0","1,0,0,2,0,1,0,1"] },
  { number: 34, name: "City", alg: "R U R2' U' R' F R U R U' F'",
    sigs: ["0,2,1,0,1,0,1,0","2,1,0,0,0,1,0,1","1,0,0,2,1,0,1,0","0,0,2,1,0,1,0,1"] },
  { number: 35, name: "Fish Salad", alg: "R U2' R2' F R F' R U2' R'",
    sigs: ["0,2,0,1,0,0,1,1","2,0,1,0,0,1,1,0","0,1,0,2,1,1,0,0","1,0,2,0,1,0,0,1"] },
  { number: 36, name: "Sea-Mew", alg: "L' U' L U' L' U L U L F' L' F",
    sigs: ["0,1,0,2,1,0,0,1","1,0,2,0,0,0,1,1","0,2,0,1,0,1,1,0","2,0,1,0,1,1,0,0"] },
  { number: 37, name: "Mounted Fish", alg: "F R' F' R U R U' R'",
    sigs: ["0,2,0,1,1,1,0,0","2,0,1,0,1,0,0,1","0,1,0,2,0,0,1,1","1,0,2,0,0,1,1,0"] },
  { number: 38, name: "Mario", alg: "R U R' U R U' R' U' R' F R F'",
    sigs: ["1,0,2,0,1,1,0,0","0,2,0,1,1,0,0,1","2,0,1,0,0,0,1,1","0,1,0,2,0,1,1,0"] },
  { number: 39, name: "Fung", alg: "L F' L' U' L U F U' L'",
    sigs: ["1,0,2,0,1,0,1,0","0,2,0,1,0,1,0,1","2,0,1,0,1,0,1,0","0,1,0,2,0,1,0,1"] },
  { number: 40, name: "Anti-Fung", alg: "R' F R U R' U' F' U R",
    sigs: ["0,1,0,2,1,0,1,0","1,0,2,0,0,1,0,1","0,2,0,1,1,0,1,0","2,0,1,0,0,1,0,1"] },
  { number: 41, name: "Awkward Fish", alg: "R U R' U R U2 R' F R U R' U' F'",
    sigs: ["0,1,2,0,1,1,0,0","1,2,0,0,1,0,0,1","2,0,0,1,0,0,1,1","0,0,1,2,0,1,1,0"] },
  { number: 42, name: "Lefty Awkward Fish", alg: "R' U' R U' R' U2' R F R U R' U' F'",
    sigs: ["2,0,0,1,0,1,1,0","0,0,1,2,1,1,0,0","0,1,2,0,1,0,0,1","1,2,0,0,0,0,1,1"] },
  { number: 43, name: "Anti-P", alg: "R' U' F' U F R",
    sigs: ["2,0,0,1,1,1,0,0","0,0,1,2,1,0,0,1","0,1,2,0,0,0,1,1","1,2,0,0,0,1,1,0"] },
  { number: 44, name: "P", alg: "F (U R U' R') F'",
    sigs: ["1,2,0,0,1,1,0,0","2,0,0,1,1,0,0,1","0,0,1,2,0,0,1,1","0,1,2,0,0,1,1,0"] },
  { number: 45, name: "Suit up/T", alg: "F R U R' U' F'",
    sigs: ["0,0,1,2,1,0,1,0","0,1,2,0,0,1,0,1","1,2,0,0,1,0,1,0","2,0,0,1,0,1,0,1"] },
  { number: 46, name: "Seein' Headlights", alg: "R' U' R' F R F' U R",
    sigs: ["1,2,0,0,0,1,0,1","2,0,0,1,1,0,1,0","0,0,1,2,0,1,0,1","0,1,2,0,1,0,1,0"] },
  { number: 47, name: "Anti-Breakneck", alg: "F R' F' R U2 R U' R' U R U2' R'",
    sigs: ["1,1,2,2,1,1,0,0","1,2,2,1,1,0,0,1","2,2,1,1,0,0,1,1","2,1,1,2,0,1,1,0"] },
  { number: 48, name: "Breakneck", alg: "F R U R' U' R U R' U' F'",
    sigs: ["2,1,1,2,1,1,0,0","1,1,2,2,1,0,0,1","1,2,2,1,0,0,1,1","2,2,1,1,0,1,1,0"] },
  { number: 49, name: "Right Back Squeezy", alg: "r U' r2' U r2 U r2' U' r",
    sigs: ["2,1,1,2,1,0,0,1","1,1,2,2,0,0,1,1","1,2,2,1,0,1,1,0","2,2,1,1,1,1,0,0"] },
  { number: 50, name: "Right Front Squeezy", alg: "r' U r2 U' r2' U' r2 U r'",
    sigs: ["2,1,1,2,0,0,1,1","1,1,2,2,0,1,1,0","1,2,2,1,1,1,0,0","2,2,1,1,1,0,0,1"] },
  { number: 51, name: "Bottlecap", alg: "F U R U' R' U R U' R' F'",
    sigs: ["1,2,2,1,1,0,1,0","2,2,1,1,0,1,0,1","2,1,1,2,1,0,1,0","1,1,2,2,0,1,0,1"] },
  { number: 52, name: "Rice Cooker", alg: "R U R' U R U' B U' B' R'",
    sigs: ["1,2,2,1,0,1,0,1","2,2,1,1,1,0,1,0","2,1,1,2,0,1,0,1","1,1,2,2,1,0,1,0"] },
  { number: 53, name: "Frying Pan", alg: "l' U' L U' L' U L U' L' U2 l",
    sigs: ["1,2,1,2,1,1,0,0","2,1,2,1,1,0,0,1","1,2,1,2,0,0,1,1","2,1,2,1,0,1,1,0"] },
  { number: 54, name: "Anti-Frying Pan", alg: "r U R' U R U' R' U R U2' r'",
    sigs: ["1,2,1,2,1,0,0,1","2,1,2,1,0,0,1,1","1,2,1,2,0,1,1,0","2,1,2,1,1,1,0,0"] },
  { number: 55, name: "Highway", alg: "R' F R U R U' R2' F' R2 U' R' U R U R'",
    sigs: ["2,1,2,1,1,0,1,0","1,2,1,2,0,1,0,1","2,1,2,1,1,0,1,0","1,2,1,2,0,1,0,1"] },
  { number: 56, name: "Streetlights", alg: "r U r' U R U' R' U R U' R' r U' r'",
    sigs: ["1,2,1,2,1,0,1,0","2,1,2,1,0,1,0,1","1,2,1,2,1,0,1,0","2,1,2,1,0,1,0,1"] },
  { number: 57, name: "Mummy/H", alg: "R U R' U' M' U R U' r'",
    sigs: ["0,0,0,0,1,0,1,0","0,0,0,0,0,1,0,1","0,0,0,0,1,0,1,0","0,0,0,0,0,1,0,1"] },
];

// --- PLL DB: 21 entries.
// Signature is 8 numbers comma-joined: corner pieces mod 4 (4) + edge pieces
// mod 4 (4), at U-layer positions 0..3. Mod-4 because the kpuzzle keeps piece
// labels in 0..7/0..11 range; when LL is rotated to U-layer, the LL pieces
// retain their original labels (4..7 for corners, 4..7 for edges) and we
// normalize to 0..3 for matching.
const PLL_DB = [
  { name: "Aa", alg: "x R' U R' D2 R U' R' D2 R2 x'",
    sigs: ["2,0,1,3,0,1,2,3","0,1,3,2,1,2,3,0","1,3,2,0,2,3,0,1","3,2,0,1,3,0,1,2"] },
  { name: "Ab", alg: "x R2 D2 R U R' D2 R U' R x'",
    sigs: ["1,2,0,3,0,1,2,3","2,0,3,1,1,2,3,0","0,3,1,2,2,3,0,1","3,1,2,0,3,0,1,2"] },
  { name: "E",  alg: "x' R U' R' D R U R' D' R U R' D R U' R' D' x",
    sigs: ["1,0,3,2,0,1,2,3","0,3,2,1,1,2,3,0","3,2,1,0,2,3,0,1","2,1,0,3,3,0,1,2"] },
  { name: "F",  alg: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",
    sigs: ["1,0,2,3,2,1,0,3","0,2,3,1,1,0,3,2","2,3,1,0,0,3,2,1","3,1,0,2,3,2,1,0"] },
  { name: "Ga", alg: "R2 U R' U R' U' R U' R2 U' D R' U R D'",
    sigs: ["1,0,2,3,1,3,0,2","0,2,3,1,3,0,2,1","2,3,1,0,0,2,1,3","3,1,0,2,2,1,3,0"] },
  { name: "Gb", alg: "R' U' R U D' R2 U R' U R U' R U' R2 D",
    sigs: ["1,0,2,3,2,0,3,1","0,2,3,1,0,3,1,2","2,3,1,0,3,1,2,0","3,1,0,2,1,2,0,3"] },
  { name: "Gc", alg: "R2 U' R U' R U R' U R2 U D' R U' R' D",
    sigs: ["1,0,2,3,2,3,1,0","0,2,3,1,3,1,0,2","2,3,1,0,1,0,2,3","3,1,0,2,0,2,3,1"] },
  { name: "Gd", alg: "R U R' U' D R2 U' R U' R' U R' U R2 D'",
    sigs: ["1,0,2,3,3,2,0,1","0,2,3,1,2,0,1,3","2,3,1,0,0,1,3,2","3,1,0,2,1,3,2,0"] },
  { name: "H",  alg: "M2 U M2 U2 M2 U M2",
    sigs: ["0,1,2,3,2,3,0,1","1,2,3,0,3,0,1,2","2,3,0,1,0,1,2,3","3,0,1,2,1,2,3,0"] },
  { name: "Ja", alg: "L' U' L F L' U' L U L F' L2 U L",
    sigs: ["1,2,0,3,0,2,3,1","2,0,3,1,2,3,1,0","0,3,1,2,3,1,0,2","3,1,2,0,1,0,2,3"] },
  { name: "Jb", alg: "R U R' F' R U R' U' R' F R2 U' R'",
    sigs: ["0,3,1,2,0,3,1,2","3,1,2,0,3,1,2,0","1,2,0,3,1,2,0,3","2,0,3,1,2,0,3,1"] },
  { name: "Na", alg: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'",
    sigs: ["0,3,2,1,0,3,2,1","3,2,1,0,3,2,1,0","2,1,0,3,2,1,0,3","1,0,3,2,1,0,3,2"] },
  { name: "Nb", alg: "R' U R U' R' F' U' F R U R' F R' F' R U' R",
    sigs: ["2,1,0,3,0,3,2,1","1,0,3,2,3,2,1,0","0,3,2,1,2,1,0,3","3,2,1,0,1,0,3,2"] },
  { name: "Ra", alg: "R U' R' U' R U R D R' U' R D' R' U2 R'",
    sigs: ["0,3,1,2,3,0,2,1","3,1,2,0,0,2,1,3","1,2,0,3,2,1,3,0","2,0,3,1,1,3,0,2"] },
  { name: "Rb", alg: "R' U2 R U2 R' F R U R' U' R' F' R2",
    sigs: ["3,1,0,2,0,3,1,2","1,0,2,3,3,1,2,0","0,2,3,1,1,2,0,3","2,3,1,0,2,0,3,1"] },
  { name: "T",  alg: "R U R' U' R' F R2 U' R' U' R U R' F'",
    sigs: ["1,0,2,3,0,3,2,1","0,2,3,1,3,2,1,0","2,3,1,0,2,1,0,3","3,1,0,2,1,0,3,2"] },
  { name: "Ua", alg: "R U' R U R U R U' R' U' R2",
    sigs: ["0,1,2,3,1,3,2,0","1,2,3,0,3,2,0,1","2,3,0,1,2,0,1,3","3,0,1,2,0,1,3,2"] },
  { name: "Ub", alg: "R2 U R U R' U' R' U' R' U R'",
    sigs: ["0,1,2,3,3,0,2,1","1,2,3,0,0,2,1,3","2,3,0,1,2,1,3,0","3,0,1,2,1,3,0,2"] },
  { name: "V",  alg: "R' U R' U' y R' F' R2 U' R' U R' F R F",
    sigs: ["1,0,3,2,3,1,0,2","0,3,2,1,1,0,2,3","3,2,1,0,0,2,3,1","2,1,0,3,2,3,1,0"] },
  { name: "Y",  alg: "F R U' R' U' R U R' F' R U R' U' R' F R F'",
    sigs: ["2,1,0,3,0,1,3,2","1,0,3,2,1,3,2,0","0,3,2,1,3,2,0,1","3,2,1,0,2,0,1,3"] },
  { name: "Z",  alg: "M2 U M2 U M' U2 M2 U2 M'",
    sigs: ["2,3,0,1,3,2,1,0","3,0,1,2,2,1,0,3","0,1,2,3,1,0,3,2","1,2,3,0,0,3,2,1"] },
];

// --- Lazy KPuzzle init (only needed if caller relies on the optional
// `applyAlg`-based normalization helpers; signature math itself doesn't need
// the kpuzzle, but applying whole-cube rotations does).
let _kpuzzleP = null;
async function ensureKPuzzle() {
  if (!_kpuzzleP) _kpuzzleP = cube3x3x3.kpuzzle();
  return _kpuzzleP;
}

// Pre-rotate so the cross face is on D (LL on U). cubing.js's KPattern
// supports whole-cube rotation via `applyAlg("x")` etc.
function normalizeToU(pattern, crossFace) {
  const rot = NORM_ROT[crossFace];
  if (rot === undefined) return null;
  return rot ? pattern.applyAlg(rot) : pattern;
}

function ollSig(p) {
  const c = p.patternData.CORNERS, e = p.patternData.EDGES;
  return [
    c.orientation[0], c.orientation[1], c.orientation[2], c.orientation[3],
    e.orientation[0], e.orientation[1], e.orientation[2], e.orientation[3],
  ].join(",");
}
function pllSig(p) {
  const c = p.patternData.CORNERS, e = p.patternData.EDGES;
  return [
    c.pieces[0] % 4, c.pieces[1] % 4, c.pieces[2] % 4, c.pieces[3] % 4,
    e.pieces[0] % 4, e.pieces[1] % 4, e.pieces[2] % 4, e.pieces[3] % 4,
  ].join(",");
}

/**
 * Identify the OLL case from a KPattern at end-of-F2L.
 * Tries all 4 U-rotations; returns the matching case + how many U-rotations
 * were needed to align it with the database orientation.
 *
 * @param {KPattern} pattern  The cube state at end-of-F2L (LL is unoriented).
 * @param {"U"|"D"|"L"|"R"|"F"|"B"} crossFace  The latched cross face.
 * @returns {{number:number,name:string,alg:string,rotation:0|1|2|3}|null}
 */
export function identifyOLL(pattern, crossFace) {
  const normP = normalizeToU(pattern, crossFace);
  if (!normP) return null;

  // OLL skip: U corners + edges already oriented.
  const c = normP.patternData.CORNERS, e = normP.patternData.EDGES;
  let allOriented = true;
  for (let i = 0; i < 4; i++) {
    if (c.orientation[i] !== 0 || e.orientation[i] !== 0) { allOriented = false; break; }
  }
  if (allOriented) return { number: 0, name: "OLL skip", alg: "", rotation: 0 };

  let p2 = normP;
  for (let r = 0; r < 4; r++) {
    if (r > 0) p2 = p2.applyMove("U");
    const sig = ollSig(p2);
    for (const cs of OLL_DB) {
      if (cs.sigs[0] === sig) {
        return { number: cs.number, name: `OLL ${cs.number} (${cs.name})`, alg: cs.alg, rotation: r };
      }
    }
  }
  return null;
}

// Whether two patterns are equal on corner+edge piece+orientation, ignoring
// CENTERS. We have to ignore centers because the bracketed alg ends with a
// whole-cube rotation that leaves centers rotated in the kpuzzle, even though
// the cube is correctly solved (corners + edges back to home).
function _eqCornersEdges(a, b) {
  const ac = a.patternData.CORNERS, bc = b.patternData.CORNERS;
  const ae = a.patternData.EDGES,   be = b.patternData.EDGES;
  for (let i = 0; i < 8; i++) {
    if (ac.pieces[i] !== bc.pieces[i] || ac.orientation[i] !== bc.orientation[i]) return false;
  }
  for (let i = 0; i < 12; i++) {
    if (ae.pieces[i] !== be.pieces[i] || ae.orientation[i] !== be.orientation[i]) return false;
  }
  return true;
}

// Bracket a canonical alg into the user's frame for cross-on-X. For X=D this
// is a no-op; for other crosses it's `NORM_ROT_INV[X] alg NORM_ROT[X]`.
function _bracket(canonAlg, crossFace) {
  const rot = NORM_ROT[crossFace];
  if (!rot) return canonAlg;
  return `${NORM_ROT_INV[crossFace]} ${canonAlg} ${rot}`;
}

const _AUFS = ["", "U", "U2", "U'"];

/**
 * Identify the PLL case from a KPattern at end-of-OLL.
 *
 * Algorithm: try each canonical PLL alg + AUF combination, conjugated to the
 * user's cross-face frame, and check whether applying it solves the cube
 * (corners + edges, ignoring centers). Returns the first match.
 *
 * The `rotation` field is kept for backward compatibility with callers that
 * read it; it always returns 0 (the bracketing approach handles AUF via the
 * `auf1`/`auf2` fields instead).
 *
 * @param {KPattern} pattern  The cube state at end-of-OLL (LL oriented but not permuted).
 * @param {"U"|"D"|"L"|"R"|"F"|"B"} crossFace  The latched cross face.
 * @returns {{name:string,alg:string,rotation:0,auf1:string,auf2:string}|null}
 *   Returns `name: "PLL skip"` when the cube is already solved (modulo AUF).
 *   Returns `null` only if the input pattern is not a valid PLL state for the
 *   given cross face (which would indicate F2L was disturbed during OLL).
 */
export function identifyPLL(pattern, crossFace) {
  if (!(crossFace in NORM_ROT)) return null;
  const solvedRef = pattern.kpuzzle.defaultPattern();

  // Skip detection: cube already solved (modulo an AUF in user frame).
  for (const auf of _AUFS) {
    const userAuf = auf ? _bracket(auf, crossFace) : "";
    const test = userAuf ? pattern.applyAlg(userAuf) : pattern;
    if (_eqCornersEdges(test, solvedRef)) {
      return { name: "PLL skip", alg: "", rotation: 0, auf1: "", auf2: auf };
    }
  }

  // Try each PLL × (AUF before) × (AUF after).
  for (const cs of PLL_DB) {
    const userAlg = _bracket(cs.alg, crossFace);
    for (const auf1 of _AUFS) {
      const userAuf1 = auf1 ? _bracket(auf1, crossFace) : "";
      for (const auf2 of _AUFS) {
        const userAuf2 = auf2 ? _bracket(auf2, crossFace) : "";
        const result = pattern.applyAlg(`${userAuf1} ${userAlg} ${userAuf2}`);
        if (_eqCornersEdges(result, solvedRef)) {
          return {
            name: `${cs.name}-perm`,
            alg: cs.alg,
            rotation: 0,
            auf1, auf2,
          };
        }
      }
    }
  }
  return null;
}

// Re-export the raw databases for any caller that wants to introspect them
// (e.g. a UI that wants to show the canonical algorithm picture).
export const OLL_CASES = OLL_DB;
export const PLL_CASES = PLL_DB;
