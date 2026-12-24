export interface OpeningEntry {
  eco: string;
  name: string;
  family: string;
  moves: string[]; // SAN sequence prefix
  color: "white" | "black" | "both";
}

const ENTRIES: OpeningEntry[] = [
  // King's Pawn — Ruy Lopez
  { eco: "C60", name: "Ruy Lopez", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5"], color: "white" },
  { eco: "C68", name: "Ruy Lopez: Exchange Variation", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Bxc6"], color: "white" },
  { eco: "C70", name: "Ruy Lopez: Morphy Defence", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6"], color: "both" },
  { eco: "C77", name: "Ruy Lopez: Steinitz Defence", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "d6"], color: "both" },
  // Italian
  { eco: "C50", name: "Italian Game: Giuoco Pianissimo", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"], color: "white" },
  { eco: "C55", name: "Italian Game: Two Knights Defence", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6"], color: "both" },
  { eco: "C42", name: "Petroff Defence", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nf6"], color: "black" },
  { eco: "C41", name: "Philidor Defence", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "d6"], color: "black" },
  { eco: "C44", name: "King's Knight Opening", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nc6"], color: "white" },
  { eco: "C42", name: "Petrov's Defence", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nf6", "Nxe5"], color: "black" },
  // Scotch
  { eco: "C45", name: "Scotch Game", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nc6", "d4"], color: "white" },
  { eco: "C46", name: "Scotch Game: Légal Variation", family: "King's Pawn", moves: ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Nxd4", "Nf6"], color: "white" },
  // Sicilian
  { eco: "B90", name: "Sicilian Defence: Najdorf", family: "Sicilian", moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6"], color: "black" },
  { eco: "B22", name: "Sicilian Defence: Alapin Variation", family: "Sicilian", moves: ["e4", "c5", "c3"], color: "white" },
  { eco: "B20", name: "Sicilian Defence", family: "Sicilian", moves: ["e4", "c5"], color: "black" },
  { eco: "B83", name: "Sicilian Defence: Classical", family: "Sicilian", moves: ["e4", "c5", "Nf3", "Nc6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "e6"], color: "black" },
  { eco: "B53", name: "Sicilian Defence: Staunton Variation", family: "Sicilian", moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "g6"], color: "black" },
  // French
  { eco: "C00", name: "French Defence", family: "French", moves: ["e4", "e6"], color: "black" },
  { eco: "C02", name: "French Defence: Advance Variation", family: "French", moves: ["e4", "e6", "d4", "d5", "e5"], color: "white" },
  { eco: "C14", name: "French Defence: Winawer Variation", family: "French", moves: ["e4", "e6", "d4", "d5", "Nc3", "Bb4"], color: "both" },
  { eco: "C10", name: "French Defence: Paulsen Variation", family: "French", moves: ["e4", "e6", "d4", "d5", "Nf3", "Nf6"], color: "black" },
  // Caro-Kann
  { eco: "B01", name: "Caro-Kann Defence", family: "Caro-Kann", moves: ["e4", "c6"], color: "black" },
  { eco: "B12", name: "Caro-Kann Defence: Advance Variation", family: "Caro-Kann", moves: ["e4", "c6", "d4", "d5", "e5"], color: "white" },
  // Scandinavian
  { eco: "B01", name: "Scandinavian Defence", family: "Scandinavian", moves: ["e4", "d5"], color: "black" },
  { eco: "B01", name: "Scandinavian Defence: Main Line", family: "Scandinavian", moves: ["e4", "d5", "exd5", "Qxd5"], color: "black" },
  // Queen's Pawn
  { eco: "D06", name: "Queen's Gambit Declined", family: "Queen's Pawn", moves: ["d4", "d5", "c4", "e6"], color: "black" },
  { eco: "D20", name: "Queen's Gambit Accepted", family: "Queen's Pawn", moves: ["d4", "d5", "c4", "dxc4"], color: "white" },
  { eco: "D31", name: "Queen's Gambit Declined: Nimzowitsch Defence", family: "Queen's Pawn", moves: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5", "dxc4"], color: "black" },
  { eco: "D35", name: "Queen's Gambit Declined: Queen's Knight Variation", family: "Queen's Pawn", moves: ["d4", "d5", "c4", "e6", "Nc3", "Nf6"], color: "both" },
  { eco: "D43", name: "Semi-Slav Defence", family: "Queen's Pawn", moves: ["d4", "d5", "c4", "c6"], color: "black" },
  { eco: "D00", name: "London System", family: "Queen's Pawn", moves: ["d4", "d5", "Bf4"], color: "white" },
  { eco: "D02", name: "London System: Main Line", family: "Queen's Pawn", moves: ["d4", "d5", "Bf4", "Nf6", "e3"], color: "white" },
  // King's Indian
  { eco: "E60", name: "King's Indian Defence", family: "King's Indian", moves: ["d4", "Nf6", "c4", "g6"], color: "black" },
  { eco: "E92", name: "King's Indian Defence: Rubinstein", family: "King's Indian", moves: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6"], color: "black" },
  { eco: "E90", name: "King's Indian Defence: Classical", family: "King's Indian", moves: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6", "Nf3", "O-O"], color: "black" },
  // English
  { eco: "A10", name: "English Opening", family: "English", moves: ["c4"], color: "white" },
  { eco: "A15", name: "English Opening: Anglo-Indian Defence", family: "English", moves: ["c4", "Nf6"], color: "both" },
  { eco: "A40", name: "Queen's Pawn Game", family: "Queen's Pawn", moves: ["d4"], color: "white" },
  { eco: "A45", name: "Indian Defence", family: "Indian", moves: ["d4", "Nf6"], color: "black" },
  { eco: "A07", name: "Reti Opening", family: "Reti", moves: ["Nf3"], color: "white" },
  { eco: "A02", name: "Bogo-Indian Defence", family: "Indian", moves: ["d4", "d5", "c4", "e6", "Nf3", "Bb4"], color: "black" },
];

/** Number of opening plies of a game that match known theory. */
export function bookPlies(sans: string[]): number {
  const lines = [...ENTRIES.map((e) => e.moves), ...OPENINGS.flatMap((o) => o.lines.map((l) => l.moves))];
  let best = 0;
  for (const line of lines) {
    let n = 0;
    while (n < line.length && line[n] === sans[n]) n++;
    best = Math.max(best, n);
  }
  return best;
}

export function identifyOpening(sans: string[]): { eco: string; name: string; family: string } | null {
  let best: OpeningEntry | null = null;
  for (const entry of ENTRIES) {
    if (entry.moves.length > sans.length) continue;
    let ok = true;
    for (let i = 0; i < entry.moves.length; i++) {
      if (sans[i] !== entry.moves[i]) {
        ok = false;
        break;
      }
    }
    if (ok && (!best || entry.moves.length > best.moves.length)) {
      best = entry;
    }
  }
  if (!best) return null;
  return { eco: best.eco, name: best.name, family: best.family };
}

/* ------------------------------------------------------------------ */
/* Opening academy data                                                */
/* ------------------------------------------------------------------ */

export interface OpeningLine {
  name: string;
  moves: string[]; // SAN, alternating, from move 1
  idea: string;
  trap?: string;
}

export interface OpeningLesson {
  id: string;
  name: string;
  family: string;
  color: "white" | "black";
  eco: string;
  difficulty: "Beginner" | "Intermediate" | "Advanced";
  summary: string;
  ideas: string[];
  commonMistakes: string[];
  plans: string[];
  lines: OpeningLine[];
}

export const OPENINGS: OpeningLesson[] = [
  {
    id: "italian",
    name: "Italian Game",
    family: "King's Pawn",
    color: "white",
    eco: "C50",
    difficulty: "Beginner",
    summary:
      "The oldest recorded opening. White develops harmoniously, attacks the f7 weakness, and aims for a safe king and central control.",
    ideas: [
      "Develop knights and bishops quickly toward the centre.",
      "The f7 square is defended only by the king — keep pressure on it.",
      "Castle kingside and prepare central expansion with d3–d4 or c3–d4.",
      "Play against the Two Knights Defence with Bc4–Ng5 ideas.",
    ],
    commonMistakes: [
      "Repeating the same knight move (Nf3–Ng1–Nf3) instead of developing.",
      "Moving the queen early (Qh5) without backup — it gets chased away.",
      "Ignoring central pawns and playing only wing moves.",
      "Castling into a position where the rook has no open file.",
    ],
    plans: [
      "Middlegame: break in the centre with d4 or c3 followed by d4.",
      "If Black plays ...Bc5, consider c3 and d4 to challenge the bishop.",
      "Watch for the Scholar's Mate pattern — but only take when defended.",
    ],
    lines: [
      {
        name: "Main Line (Giuoco Pianissimo)",
        moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6", "d3", "d6", "O-O", "O-O"],
        idea: "Quiet development. White prepares d4 and central pressure.",
      },
      {
        name: "Two Knights Defence",
        moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Nc3", "Bc5", "d3", "a6"],
        idea: "Black fights for the centre. White develops and targets f7.",
        trap: "Fried Liver: after 4.Ng5 d5 5.exd5 Nxd5 6.Nxf7 Kxf7 7.Qf3+ Ke6 8.Nc3, Black's king is stuck in the centre under heavy attack. Black usually avoids it with 5...Na5.",
      },
      {
        name: "Evans Gambit",
        moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "b4", "Bxb4", "c3", "Ba5", "d4", "exd4"],
        idea: "White sacrifices a pawn for rapid development and a strong centre.",
        trap: "Black must be careful: grabbing more pawns with ...dxc3 lets White build a dangerous attack with Qb3.",
      },
    ],
  },
  {
    id: "ruy-lopez",
    name: "Ruy Lopez",
    family: "King's Pawn",
    color: "white",
    eco: "C60",
    difficulty: "Intermediate",
    summary:
      "The sharpest and most studied response to 1.e4 e5. The bishop on b5 pressures the knight defending e5 and builds a lasting bind.",
    ideas: [
      "The Bb5 bind restricts Black's development.",
      "O-O and Re1 put pressure on the e5 pawn.",
      "The bishop on a4/b3 is a long-term asset — do not trade it cheaply.",
      "Plan central breaks with c3, d4, or f4.",
    ],
    commonMistakes: [
      "Trading the bishop on b5 for the knight too early — it loses the bind.",
      "Playing d4 before preparing with c3, allowing ...exd4 and ...d5.",
      "Repeating development moves instead of castling.",
    ],
    plans: [
      "Middlegame: keep the bishop, pressure e5, and time the d4 break.",
      "If Black castles queenside, play f4 and attack on the kingside.",
    ],
    lines: [
      {
        name: "Morphy Defence",
        moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O", "Be7", "Re1", "b5", "Bb3", "d6"],
        idea: "The main battlefield. White pressures e5; Black builds safely.",
      },
      {
        name: "Exchange Variation",
        moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Bxc6", "dxc6", "O-O", "Nf6", "d4", "exd4", "Nxd4", "Bd6"],
        idea: "Symmetrical, queenless middlegames. White targets Black's doubled pawns.",
      },
      {
        name: "Steinitz Defence",
        moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "d6", "d4", "exd4", "Nxd4", "Nf6"],
        idea: "Black challenges the centre early. White keeps the bishop on b5.",
        trap: "Black's position is solid but passive; White keeps a space advantage.",
      },
    ],
  },
  {
    id: "scotch",
    name: "Scotch Game",
    family: "King's Pawn",
    color: "white",
    eco: "C45",
    difficulty: "Beginner",
    summary:
      "A direct attack on the centre with 3.d4. Sharp tactical play follows, with White aiming for quick development and kingside pressure.",
    ideas: [
      "Open the centre early and develop rapidly.",
      "After ...exd4, Nxd4 keeps the centre and pressure.",
      "Castle kingside and look for tactical shots on f7.",
    ],
    commonMistakes: [
      "Grabbing the d4 pawn without developing — it gets lost.",
      "Playing 4.Bc4 instead of Nxd4 in some lines, weakening the centre.",
    ],
    plans: ["Aim for an early kingside attack with Qd1–h5 ideas.", "If Black castles queenside, play e5 to open the centre."],
    lines: [
      {
        name: "Main Line",
        moves: ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Nxd4", "Nf6", "Nc3", "Bb4", "Bd2", "O-O"],
        idea: "Standard development race. White keeps the centre and castles.",
      },
      {
        name: "Mieses Variation",
        moves: ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Nxd4", "Nf6", "Nxc6", "bxc6", "Bc4", "Bc5", "O-O", "d6"],
        idea: "White trades on c6 to damage Black's pawns, then develops quickly.",
        trap: "Black gets doubled c-pawns but open lines; White should not rush the attack.",
      },
    ],
  },
  {
    id: "queens-gambit",
    name: "Queen's Gambit",
    family: "Queen's Pawn",
    color: "white",
    eco: "D06",
    difficulty: "Intermediate",
    summary:
      "White offers the c-pawn to gain central control. Black usually declines, leading to a rich strategic middlegame.",
    ideas: [
      "The gambit is about space and development, not the pawn.",
      "After ...e6, White plays Nc3 and Bg5 — pressure on d5.",
      "Castle and prepare e3/e4 or d5 breaks.",
    ],
    commonMistakes: [
      "Accepting the gambit without a plan — the centre becomes cramped.",
      "Moving the bishop back and forth (Bg5–Be3–Bg5).",
      "Castling queenside when Black is already attacking there.",
    ],
    plans: ["Build a solid pawn centre and use the bishop pair.", "Break with e4 or d5 depending on Black's setup."],
    lines: [
      {
        name: "Queen's Gambit Declined",
        moves: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5", "Be7", "e3", "O-O", "Nf3", "h6"],
        idea: "The most solid line. White's bishop on g5 pressures the d5 pawn.",
      },
      {
        name: "Queen's Gambit Accepted",
        moves: ["d4", "d5", "c4", "dxc4", "Nf3", "Nf6", "e3", "e6", "Bxc4", "c5", "O-O", "a6"],
        idea: "White regains the pawn and develops smoothly.",
      },
      {
        name: "Semi-Slav",
        moves: ["d4", "d5", "c4", "c6", "Nf3", "Nf6", "Nc3", "dxc4", "a4", "Bf5"],
        idea: "Black fights for the centre with ...c6. White plays a4 to recover the pawn.",
      },
    ],
  },
  {
    id: "london",
    name: "London System",
    family: "Queen's Pawn",
    color: "white",
    eco: "D02",
    difficulty: "Beginner",
    summary:
      "A solid, forcing system: Bf4, e3, Nf3, c3, Bd3, O-O. The same setup works against almost every defence.",
    ideas: [
      "One setup fits all defences — easy to learn and hard to punish.",
      "The bishop on f4 stays outside the pawn chain.",
      "Break with d5 or c4 after development is complete.",
    ],
    commonMistakes: [
      "Playing the same setup against ...e5 without adjusting.",
      "Castling queenside into Black's attack.",
      "Never breaking in the centre — the position becomes passive.",
    ],
    plans: ["Develop, castle, then break with d5.", "If Black plays ...c5, consider d5 immediately."],
    lines: [
      {
        name: "Main Line",
        moves: ["d4", "d5", "Bf4", "Nf6", "e3", "e6", "Nf3", "c5", "c3", "Nc6", "Bb5", "Bd6"],
        idea: "Standard London setup. White prepares d5.",
      },
      {
        name: "Against King's Indian",
        moves: ["d4", "Nf6", "Bf4", "g6", "e3", "Bg7", "Nf3", "O-O", "h4", "h5", "Nbd2", "d6"],
        idea: "White expands on the kingside with h4–h5 to challenge Black's flank.",
      },
    ],
  },
  {
    id: "sicilian",
    name: "Sicilian Defence",
    family: "Sicilian",
    color: "black",
    eco: "B90",
    difficulty: "Advanced",
    summary:
      "Black's sharpest reply to 1.e4. Unbalanced positions, kingside attacks, and counterplay on the queenside define this opening.",
    ideas: [
      "Fight for the centre with ...d6, ...Nf6, and ...e5.",
      "The queenside majority gives Black counterplay.",
      "The Najdorf's ...a6 prevents Bb5 and prepares ...b5.",
    ],
    commonMistakes: [
      "Playing ...e5 too early and weakening the centre.",
      "Allowing White's knight to land on d5 or e5 without a fight.",
      "Castling into a kingside attack without counterplay.",
    ],
    plans: ["Create counterplay on the queenside with ...b5.", "Attack White's king after castling opposite sides."],
    lines: [
      {
        name: "Najdorf",
        moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6", "g3", "e6"],
        idea: "The most popular Sicilian. Black keeps all options open.",
      },
      {
        name: "Classical Variation",
        moves: ["e4", "c5", "Nf3", "Nc6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "e6", "Ndb5", "d6"],
        idea: "Solid development. Black prepares ...a6 and ...Be7.",
      },
      {
        name: "Alapin",
        moves: ["e4", "c5", "c3", "Nf6", "e5", "Nd5", "d4", "cxd4", "cxd4", "d6"],
        idea: "White avoids the main lines. Black plays ...Nd5 and fights for the centre.",
      },
    ],
  },
  {
    id: "french",
    name: "French Defence",
    family: "French",
    color: "black",
    eco: "C00",
    difficulty: "Intermediate",
    summary:
      "Black gives up some central space for a solid structure and counterplay. The Winawer and Advance are the main battlegrounds.",
    ideas: [
      "The ...e6 and ...d5 structure is hard to break.",
      "Counterattack with ...c5 against the d4 pawn.",
      "The light-squared bishop is the weak point — trade it if possible.",
    ],
    commonMistakes: [
      "Pushing ...d4 without preparation, weakening the position.",
      "Ignoring White's kingside pawn storm in the Advance.",
      "Keeping the dark-squared bishop trapped behind pawns.",
    ],
    plans: ["Play ...c5 and ...Nc6 to attack d4.", "If White plays e5, play ...f6 or ...c5 to counter."],
    lines: [
      {
        name: "Winawer Variation",
        moves: ["e4", "e6", "d4", "d5", "Nc3", "Bb4", "e5", "c5", "a3", "Bxc3+", "bxc3", "Ne7"],
        idea: "Sharp counterplay. Black attacks the queenside and d4 pawn.",
      },
      {
        name: "Advance Variation",
        moves: ["e4", "e6", "d4", "d5", "e5", "c5", "c3", "Nc6", "Nf3", "Qb6", "a3", "Nge7"],
        idea: "White builds a strong centre. Black counters with ...c5 and ...Qb6.",
      },
    ],
  },
  {
    id: "caro-kann",
    name: "Caro-Kann Defence",
    family: "Caro-Kann",
    color: "black",
    eco: "B01",
    difficulty: "Beginner",
    summary:
      "A rock-solid defence. Black plays ...c6 to support ...d5, then develops a healthy position with the bishop on f5 or e6.",
    ideas: [
      "Develop the bishop outside the pawn chain (Bf5 or Be6).",
      "The pawn structure is very stable — hard to attack.",
      "Counterplay comes with ...e5 and ...Nc6.",
    ],
    commonMistakes: [
      "Playing ...d4 too early without ...c6 support.",
      "Keeping the bishop on c8 behind pawns.",
      "Passive development without central counterplay.",
    ],
    plans: ["Develop normally, then play ...e5 to challenge the centre.", "Use the bishop on f5 actively."],
    lines: [
      {
        name: "Main Line",
        moves: ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4", "Bf5", "Ng3", "Bg6"],
        idea: "White chases the bishop. Black develops harmoniously.",
      },
      {
        name: "Advance Variation",
        moves: ["e4", "c6", "d4", "d5", "e5", "Bf5", "Nf3", "e6", "Nbd2", "Nf6"],
        idea: "White builds a strong centre. Black develops and prepares ...c5.",
      },
    ],
  },
  {
    id: "scandinavian",
    name: "Scandinavian Defence",
    family: "Scandinavian",
    color: "black",
    eco: "B01",
    difficulty: "Beginner",
    summary:
      "Black immediately challenges the e4 pawn with ...d5. Simple, direct, and easy to learn — with tactical counterplay.",
    ideas: [
      "After ...Qxd5, develop quickly and castle.",
      "The queen should retreat to a safe square (a5 or d8).",
      "Play ...Nf6 and ...e6 to build a normal structure.",
    ],
    commonMistakes: [
      "Keeping the queen on d5 and getting chased around.",
      "Delaying castling while White builds an attack.",
      "Playing ...Qa5 without ...Nf6 support.",
    ],
    plans: ["Develop, castle, then counterattack with ...e5.", "Use the queen actively on the queenside."],
    lines: [
      {
        name: "Main Line",
        moves: ["e4", "d5", "exd5", "Qxd5", "Nc3", "Qa5", "d4", "Nf6", "Nf3", "c6"],
        idea: "Standard development. Black prepares ...e6 and ...Nbd7.",
      },
      {
        name: "Modern Variation",
        moves: ["e4", "d5", "exd5", "Qxd5", "Nc3", "Qa5", "d4", "Nf6", "Nf3", "c6", "Bd2", "Qd8"],
        idea: "Black retreats the queen and builds a solid position.",
      },
    ],
  },
  {
    id: "kings-indian",
    name: "King's Indian Defence",
    family: "King's Indian",
    color: "black",
    eco: "E60",
    difficulty: "Advanced",
    summary:
      "Black allows White a strong centre, then counterattacks on the kingside with ...g6, ...Bg7, and ...f5. The most aggressive defence.",
    ideas: [
      "Fianchetto the bishop and prepare ...f5.",
      "Counterattack the centre before White consolidates.",
      "The kingside attack with rooks on the g-file is powerful.",
    ],
    commonMistakes: [
      "Playing ...f5 before development is complete.",
      "Castling queenside without a plan.",
      "Allowing White to keep a permanent centre without counterplay.",
    ],
    plans: ["Break with ...f5 and ...e5 to open lines toward White's king.", "Rook to g8 and attack on the g-file."],
    lines: [
      {
        name: "Classical Variation",
        moves: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6", "Nf3", "O-O", "Be2", "e5"],
        idea: "The main battle. Black prepares ...f5 to attack the centre.",
      },
      {
        name: "Rubinstein Variation",
        moves: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6", "Nf3", "O-O", "Be3", "e5"],
        idea: "White keeps the bishop on e3. Black still plans ...f5.",
      },
    ],
  },
  {
    id: "english",
    name: "English Opening",
    family: "English",
    color: "white",
    eco: "A10",
    difficulty: "Intermediate",
    summary:
      "A flexible opening starting with 1.c4. White controls the centre from the side and can transpose into many systems.",
    ideas: [
      "Control d5 from the side with c4.",
      "Fianchetto the bishop with g3 and Bg2.",
      "Transpose into the King's Indian, Sicilian, or Queen's Gambit structures.",
    ],
    commonMistakes: [
      "Playing only wing moves without central plans.",
      "Moving the same knight repeatedly in the opening.",
      "Castling queenside into Black's attack.",
    ],
    plans: ["Aim for a central break with d4.", "Use the bishop pair and kingside pressure."],
    lines: [
      {
        name: "Main Line (Reversed Sicilian)",
        moves: ["c4", "e5", "Nc3", "Nf6", "g3", "d5", "cxd5", "Nxd5", "Bg2", "Nb6"],
        idea: "White fianchettoes and contests the centre.",
      },
      {
        name: "Symmetrical System",
        moves: ["c4", "c5", "Nc3", "Nc6", "g3", "g6", "Bg2", "Bg7", "e4", "e6"],
        idea: "A mirror-image position. White develops harmoniously.",
      },
    ],
  },
  {
    id: "queens-indian",
    name: "Queen's Indian Defence",
    family: "Indian",
    color: "black",
    eco: "E12",
    difficulty: "Intermediate",
    summary:
      "Black fianchettoes the bishop with ...b6 and ...Bb7, meeting 1.d4 Nf6 2.c4 e6 with a flexible, solid setup.",
    ideas: [
      "Fianchetto the bishop to b7 for long-range pressure.",
      "Develop with ...c5 to challenge the centre.",
      "Keep the position flexible — counterattack on the queenside.",
    ],
    commonMistakes: [
      "Delaying ...c5 and getting squeezed in the centre.",
      "Playing ...d5 too early without ...c5.",
    ],
    plans: ["Play ...c5 and ...d5 to counterattack.", "Use the b7 bishop against White's centre."],
    lines: [
      {
        name: "Main Line",
        moves: ["d4", "Nf6", "c4", "e6", "Nf3", "b6", "g3", "Bb7", "Bg2", "c5"],
        idea: "Black fianchettoes and prepares ...c5.",
      },
    ],
  },
];
