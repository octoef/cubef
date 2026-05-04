// OLL + PLL recognizer for cubing.js KPatterns.
//
// Operates on the 3x3x3 KPattern produced by cubing@0.63.x. Auto-detects which
// of the 4 U-rotations of the user's last layer matches a database case.
//
// Cross-face handling: the smart cube reports moves in its intrinsic WCA frame,
// so the user's "cross face" may not be D. We pre-rotate the pattern so the
// cross face is on D (and the LL is on U) before signature matching.
//
// Database build (see C:\temp\cubef-recog\build_db.mjs): each canonical alg is
// run on a solved cube in INVERSE to produce the case state, then the signature
// (orientation 8-tuple for OLL, perm 8-tuple for PLL) is captured at all 4
// U-rotations. Database covers all 57 OLL cases and all 21 PLL cases.
//
// Sources for canonical algorithms:
//   - OLL 1..57: speedsolving wiki
//   - PLL: cross-checked between speedsolving wiki and standard CFOP references
//
// Both databases were validated by:
//   1) applying each alg to its own case state and confirming the LL is solved
//      after one of the 4 AUFs
//   2) verifying that no two distinct cases share a signature across all 4
//      U-rotations (each case is uniquely identifiable)
//
// Public API:
//   identifyOLL(pattern, crossFace) -> { number, name, alg, rotation }
//   identifyPLL(pattern, crossFace) -> { name,         alg, rotation }

import { cube3x3x3 } from "https://cdn.cubing.net/v0/js/cubing/puzzles";

// Whole-cube rotation (in cubing.js notation) that maps a given cross face to D.
// After this rotation, LL = U.
const NORM_ROT = {
  U: "x2", D: "", L: "z'", R: "z", F: "x'", B: "x",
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

/**
 * Identify the PLL case from a KPattern at end-of-OLL.
 * Tries all 4 U-rotations.
 *
 * @param {KPattern} pattern  The cube state at end-of-OLL (LL oriented but not permuted).
 * @param {"U"|"D"|"L"|"R"|"F"|"B"} crossFace  The latched cross face.
 * @returns {{name:string,alg:string,rotation:0|1|2|3}|null}
 */
export function identifyPLL(pattern, crossFace) {
  const normP = normalizeToU(pattern, crossFace);
  if (!normP) return null;

  const SKIP_SIG = "0,1,2,3,0,1,2,3";
  let p2 = normP;
  for (let r = 0; r < 4; r++) {
    if (r > 0) p2 = p2.applyMove("U");
    const sig = pllSig(p2);
    if (sig === SKIP_SIG) return { name: "PLL skip", alg: "", rotation: r };
    for (const cs of PLL_DB) {
      if (cs.sigs[0] === sig) {
        return { name: `${cs.name}-perm`, alg: cs.alg, rotation: r };
      }
    }
  }
  return null;
}

// Re-export the raw databases for any caller that wants to introspect them
// (e.g. a UI that wants to show the canonical algorithm picture).
export const OLL_CASES = OLL_DB;
export const PLL_CASES = PLL_DB;
