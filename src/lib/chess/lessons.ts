export interface LessonSection {
  heading: string;
  paragraphs: string[];
}

export interface QuizQuestion {
  question: string;
  options: string[];
  answer: number;
  explanation: string;
}

export interface Lesson {
  id: string;
  level: "Beginner" | "Elementary" | "Intermediate" | "Advanced" | "Expert";
  title: string;
  topic: string;
  minutes: number;
  summary: string;
  sections: LessonSection[];
  exampleFen: string;
  exampleCaption: string;
  keyPoints: string[];
  quiz: QuizQuestion[];
}

export const LESSONS: Lesson[] = [
  {
    id: "rules-1",
    level: "Beginner",
    title: "How Chess Works",
    topic: "Rules",
    minutes: 10,
    summary: "The board, the pieces, and the goal of the game.",
    sections: [
      {
        heading: "The Goal",
        paragraphs: [
          "Chess is a game for two players. The goal is to checkmate the enemy king — to put it under attack in a way that it cannot escape. If your opponent cannot move legally, that is stalemate, and the game is a draw.",
          "Each player starts with 16 pieces: one king, one queen, two rooks, two bishops, two knights, and eight pawns. White moves first.",
        ],
      },
      {
        heading: "The Board",
        paragraphs: [
          "The board has 64 squares in an 8×8 grid. Light squares are called 'light squares' and dark squares 'dark squares'. Each square has an address: the file (a–h, left to right from White's side) and the rank (1–8, bottom to top).",
          "White always starts on ranks 1 and 2, Black on ranks 7 and 8. The queen starts on her own colour — White's queen on d1 (dark), Black's queen on d8 (light).",
        ],
      },
      {
        heading: "Winning and Losing",
        paragraphs: [
          "You win by checkmate. You draw by stalemate, by insufficient material, by threefold repetition, by fifty moves without a pawn move or capture, or by mutual agreement. You can also win by resignation when your opponent gives up.",
        ],
      },
    ],
    exampleFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    exampleCaption: "The starting position. White to move.",
    keyPoints: ["Checkmate wins the game.", "White moves first.", "The queen starts on her own colour square.", "Stalemate is a draw."],
    quiz: [
      {
        question: "What wins the game of chess?",
        options: ["Capturing the enemy queen", "Checkmating the enemy king", "Having more pieces", "Reaching move 40"],
        answer: 1,
        explanation: "Checkmate — the king is in check with no legal escape — ends the game in a win for the attacker.",
      },
      {
        question: "Which player moves first?",
        options: ["Black", "White", "Whoever wins the coin toss", "The player with the better rating"],
        answer: 1,
        explanation: "White always moves first in chess.",
      },
    ],
  },
  {
    id: "pieces-1",
    level: "Beginner",
    title: "How Each Piece Moves",
    topic: "Piece Movement",
    minutes: 12,
    summary: "Pawns, knights, bishops, rooks, queens, and kings — the complete movement guide.",
    sections: [
      {
        heading: "Pawns",
        paragraphs: [
          "Pawns move one square forward, but capture one square diagonally forward. On their first move, pawns may advance two squares. A pawn that reaches the last rank promotes to any piece except a king — usually a queen.",
          "Special rules: en passant allows a pawn to capture an enemy pawn that just advanced two squares past it. Castling moves the king and a rook in one move.",
        ],
      },
      {
        heading: "Knights",
        paragraphs: [
          "Knights move in an L-shape: two squares in one direction and one square perpendicular. They jump over pieces — the only piece that can. Knights attack squares of the opposite colour from where they stand.",
        ],
      },
      {
        heading: "Bishops, Rooks, and Queens",
        paragraphs: [
          "Bishops move diagonally any distance and stay on their starting colour. Rooks move horizontally or vertically any distance. The queen combines both — she is the most powerful piece.",
          "Kings move one square in any direction and must never move into check.",
        ],
      },
    ],
    exampleFen: "rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3",
    exampleCaption: "Black has just played ...f7-f5. White's e5 pawn may capture it en passant with exf6.",
    keyPoints: ["Pawns capture diagonally but move straight.", "Knights jump in an L-shape.", "Bishops stay on one colour.", "The queen moves like a rook and a bishop combined."],
    quiz: [
      {
        question: "How does a knight move?",
        options: ["Like a bishop but only one square", "Two squares in one direction, then one perpendicular", "Any distance horizontally", "One square diagonally"],
        answer: 1,
        explanation: "Knights move in an L-shape: two squares in one direction and one square perpendicular.",
      },
      {
        question: "What happens when a pawn reaches the last rank?",
        options: ["It is removed", "It promotes to any piece except a king", "It stays a pawn", "It wins the game"],
        answer: 1,
        explanation: "The pawn promotes — usually to a queen — and keeps playing.",
      },
    ],
  },
  {
    id: "check-checkmate-1",
    level: "Beginner",
    title: "Check, Checkmate, and Stalemate",
    topic: "Check and Checkmate",
    minutes: 10,
    summary: "What check really means, and how to finish games with mate patterns.",
    sections: [
      {
        heading: "Check",
        paragraphs: [
          "Check is when the king is under attack. The player in check must get out of check on their next move — by moving the king, blocking the attack, or capturing the attacking piece.",
          "A move that gives check is written with a '+' sign. Checkmate is when the king is in check and has no legal way out — that wins the game.",
        ],
      },
      {
        heading: "Stalemate",
        paragraphs: [
          "Stalemate is when a player has no legal moves but is NOT in check. That is a draw — even if the other player is winning by a lot. Always check for stalemate before delivering a quiet move in a winning endgame.",
        ],
      },
      {
        heading: "Back-Rank Mates",
        paragraphs: [
          "The most common beginner mate: the enemy king is trapped on the back rank by its own pawns, and a rook or queen gives check along the rank. Always look for back-rank mates when the enemy king is uncastled or boxed in.",
        ],
      },
    ],
    exampleFen: "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1",
    exampleCaption: "White to move: 1.Ra8# — the king is trapped by its own pawns.",
    keyPoints: ["Check must be answered immediately.", "Checkmate wins the game.", "Stalemate is a draw, not a loss.", "Back-rank mates are the most common beginner pattern."],
    quiz: [
      {
        question: "What is stalemate?",
        options: ["A player is checkmated", "A player has no legal moves but is not in check — a draw", "A player captures the queen", "A player resigns"],
        answer: 1,
        explanation: "Stalemate is a draw: no legal moves, but the king is not in check.",
      },
      {
        question: "In the example position, what is White's winning move?",
        options: ["Ra1", "Ra8#", "Kg2", "Ra2"],
        answer: 1,
        explanation: "Ra8# — the rook checks along the back rank and the king's own pawns block every escape.",
      },
    ],
  },
  {
    id: "opening-principles-1",
    level: "Beginner",
    title: "Opening Principles",
    topic: "Opening Principles",
    minutes: 15,
    summary: "Control the centre, develop, castle — the three rules that win beginners games.",
    sections: [
      {
        heading: "Control the Centre",
        paragraphs: [
          "The centre — d4, e4, d5, e5 — is the most important area of the board. Pieces in the centre control more squares. Pawns in the centre open lines for bishops and rooks.",
        ],
      },
      {
        heading: "Develop Your Pieces",
        paragraphs: [
          "Bring knights and bishops out quickly and castle to get your king safe and your rook connected. Avoid moving the same piece twice in the opening, and avoid moving the queen early — she gets chased around and weakens your development.",
        ],
      },
      {
        heading: "Castle Early",
        paragraphs: [
          "Castling moves your king to safety behind a pawn shield and brings your rook to an active file. Castle kingside unless you have a special reason to castle queenside.",
        ],
      },
    ],
    exampleFen: "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3",
    exampleCaption: "After 1.e4 e5 2.Nf3 Nc6 3.Bb5 — White is developing and pressuring e5. Black should develop with ...Nf6.",
    keyPoints: ["Control the centre squares d4, e4, d5, e5.", "Develop knights and bishops before the queen.", "Castle early to protect the king.", "Don't move the same piece twice in the opening."],
    quiz: [
      {
        question: "What is the most important area of the board in the opening?",
        options: ["The kingside", "The centre", "The queenside", "The back rank"],
        answer: 1,
        explanation: "The centre squares d4, e4, d5 and e5 control the most squares and open lines for your pieces.",
      },
      {
        question: "Why should you avoid moving the queen early?",
        options: ["Queens cannot move in the opening", "She gets chased around and slows your development", "She loses material", "She cannot castle"],
        answer: 1,
        explanation: "Early queen moves get chased by minor pieces, delaying development and leaving your king exposed.",
      },
    ],
  },
  {
    id: "centre-1",
    level: "Elementary",
    title: "Centre Control",
    topic: "Center Control",
    minutes: 12,
    summary: "Why the centre matters, and how pawns and knights dominate the board.",
    sections: [
      {
        heading: "Why the Centre?",
        paragraphs: [
          "A piece in the centre controls more squares than the same piece on the edge. Pawns on d4 and e4 open diagonals for bishops and files for rooks. Controlling the centre restricts your opponent's pieces.",
        ],
      },
      {
        heading: "Knights in the Centre",
        paragraphs: [
          "A knight on d4, e4, f3 or c3 controls the centre from the side. Knights on the edge (a1, h8, etc.) control very few squares — always develop knights toward the centre.",
        ],
      },
      {
        heading: "Pawn Breaks",
        paragraphs: [
          "When you have a strong centre, break it open with pawn pushes like d4–d5 or e4–e5 to open lines for your pieces. When your opponent has a strong centre, challenge it with pawn pushes or pieces attacking the central pawns.",
        ],
      },
    ],
    exampleFen: "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 1",
    exampleCaption: "The Italian Game. White's pawn on d3 and bishop on c4 control the centre. Black's bishop on c5 contests it.",
    keyPoints: ["Central pieces control more squares than edge pieces.", "Knights belong near the centre.", "Break a strong centre with pawn pushes.", "Challenge an enemy centre with pawns or pieces."],
    quiz: [
      {
        question: "A knight on which square controls the most squares?",
        options: ["a1", "d4", "h8", "b3"],
        answer: 1,
        explanation: "A central knight controls up to eight squares; an edge knight controls only two or three.",
      },
    ],
  },
  {
    id: "development-1",
    level: "Elementary",
    title: "Piece Development",
    topic: "Piece Development",
    minutes: 12,
    summary: "Develop knights before bishops, castle, and connect your rooks.",
    sections: [
      {
        heading: "The Order of Development",
        paragraphs: [
          "Develop knights first — they are the most flexible pieces in the opening. Then bishops. Then castle. Finally, bring the rooks out and the queen to a useful square.",
          "A common rule of thumb: each move should develop a new piece or improve a piece's position. If a move does neither, it is probably a bad move.",
        ],
      },
      {
        heading: "Development Tempos",
        paragraphs: [
          "A 'tempo' is one move. Attacking a developed piece with an undeveloped piece wastes a tempo. In the opening, the player who develops fastest usually wins the initiative.",
        ],
      },
    ],
    exampleFen: "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 1",
    exampleCaption: "Both sides have developed two knights and one bishop. Next: castle.",
    keyPoints: ["Knights first, then bishops, then castle.", "Every move should develop or improve a piece.", "Do not attack developed pieces with undeveloped ones."],
    quiz: [
      {
        question: "Which piece should you develop first?",
        options: ["The queen", "The bishop", "The knight", "The rook"],
        answer: 2,
        explanation: "Knights are the most flexible opening pieces and should come out first.",
      },
    ],
  },
  {
    id: "king-safety-1",
    level: "Elementary",
    title: "King Safety",
    topic: "King Safety",
    minutes: 12,
    summary: "Castling, pawn shields, and recognising when your king is in danger.",
    sections: [
      {
        heading: "Castle and Keep the Shield",
        paragraphs: [
          "After castling, do not move the pawns in front of your king — f2, g2, h2 (for kingside castling). Moving those pawns opens lines for enemy rooks and queens.",
        ],
      },
      {
        heading: "Danger Signs",
        paragraphs: [
          "Your king is in danger when enemy pieces are active near it, pawns are advanced on the same side, and you have not castled. If you see these signs, castle immediately or counterattack.",
        ],
      },
    ],
    exampleFen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
    exampleCaption: "White has developed one knight. Next: develop the other knight and castle.",
    keyPoints: ["Castle early.", "Do not move pawns in front of a castled king.", "Counterattack when your king is attacked."],
    quiz: [
      {
        question: "After castling kingside, which pawns should you avoid moving?",
        options: ["a2 and b2", "f2, g2 and h2", "d2 and e2", "All of them"],
        answer: 1,
        explanation: "Moving f2, g2 or h2 opens lines toward the king and weakens the pawn shield.",
      },
    ],
  },
  {
    id: "tactics-1",
    level: "Elementary",
    title: "Tactics: Forks, Pins, and Skewers",
    topic: "Tactical Patterns",
    minutes: 18,
    summary: "The three most important tactical motifs every player must know.",
    sections: [
      {
        heading: "Forks",
        paragraphs: [
          "A fork is when one piece attacks two enemy pieces at once. The king is the easiest target — a knight fork of king and queen wins the queen. Always check: can a knight fork two pieces?",
        ],
      },
      {
        heading: "Pins",
        paragraphs: [
          "A pin is when a piece cannot move because it shields a more valuable piece behind it — usually the king. An absolute pin (against the king) cannot be broken at all. Pinned pieces are often free captures.",
        ],
      },
      {
        heading: "Skewers",
        paragraphs: [
          "A skewer is like a pin but reversed: attack a high-value piece, and if it moves, the lower-value piece behind it is attacked. The classic skewer attacks the king first, then captures the rook behind it.",
        ],
      },
    ],
    exampleFen: "2q1k3/8/8/8/2N5/8/8/4K3 w - - 0 1",
    exampleCaption: "White to move: 1.Nd6! forks the king on e8 and the queen on c8. The king moves, then Nxc8 wins the queen.",
    keyPoints: ["Forks attack two pieces at once.", "Pinned pieces cannot move if they shield the king.", "Skewers attack the king, then the piece behind it."],
    quiz: [
      {
        question: "In the example, what is White's winning move?",
        options: ["Nb5", "Nd6", "Na4", "Ne4"],
        answer: 1,
        explanation: "Nd6 forks the king on e8 and the queen on c8 — the king must move, then Nxc8 wins the queen.",
      },
      {
        question: "What is a pin?",
        options: ["A move that gives check", "A piece that cannot move because it shields a more valuable piece", "A sacrifice", "A draw offer"],
        answer: 1,
        explanation: "A pinned piece cannot move freely because moving would expose a more valuable piece behind it — usually the king.",
      },
    ],
  },
  {
    id: "calculation-1",
    level: "Intermediate",
    title: "Calculation and Candidate Moves",
    topic: "Calculation",
    minutes: 15,
    summary: "Generate candidate moves, calculate variations, and verify before playing.",
    sections: [
      {
        heading: "Candidate Moves",
        paragraphs: [
          "Before moving, generate three to five candidate moves: checks, captures, threats, and moves that improve a piece. Then calculate the consequences of each.",
          "Most players who lose tactics do not calculate badly — they never generate the right candidate in the first place.",
        ],
      },
      {
        heading: "Calculate to the End",
        paragraphs: [
          "A variation is only useful if you calculate to a position you can evaluate. Stop calculating at a position that is clearly winning, clearly drawn, or clearly bad — and only play the move if the variation supports it.",
        ],
      },
    ],
    exampleFen: "r1bq1rk1/pppp1pp1/8/4N2Q/2B1P3/8/PPPP1PP1/RNB1K1NR w KQkq - 0 1",
    exampleCaption: "Start with the checks: 1.Bxf7+ Rxf7 2.Qxf7 is checkmate.",
    keyPoints: ["Generate checks, captures, and threats first.", "Calculate variations to a position you can evaluate.", "If the variation fails, do not play the move."],
    quiz: [
      {
        question: "What should you generate before choosing a move?",
        options: ["Only the best-looking move", "Candidate moves: checks, captures, and threats", "Random moves", "Moves your opponent played last game"],
        answer: 1,
        explanation: "Generating several candidate moves — checks, captures, threats, and improvements — prevents missing tactics.",
      },
    ],
  },
  {
    id: "positional-1",
    level: "Intermediate",
    title: "Positional Understanding",
    topic: "Positional Understanding",
    minutes: 15,
    summary: "Space, piece activity, pawn structures, and outposts.",
    sections: [
      {
        heading: "Space and Activity",
        paragraphs: [
          "Controlling more space restricts the enemy's pieces. Active pieces — knights on outposts, bishops on open diagonals, rooks on open files — are worth more than passive ones.",
        ],
      },
      {
        heading: "Pawn Structures",
        paragraphs: [
          "Pawn structures are permanent. Isolated pawns (no friendly pawn on adjacent files) are weak. Doubled pawns are targets. Passed pawns (no enemy pawn ahead) are strong — especially in the endgame.",
        ],
      },
    ],
    exampleFen: "r1bqk2r/pp3ppp/2n2n2/3p4/8/5NP1/PP2PPBP/RNBQ1RK1 w kq - 0 1",
    exampleCaption: "Black's d5 pawn is isolated: there is no black pawn on the c or e file to defend it.",
    keyPoints: ["Active pieces are worth more than passive ones.", "Pawn structures are permanent weaknesses.", "Passed pawns are strong in the endgame."],
    quiz: [
      {
        question: "What is an isolated pawn?",
        options: ["A pawn on the a-file", "A pawn with no friendly pawn on adjacent files", "A pawn that has just moved two squares", "A pawn on the seventh rank"],
        answer: 1,
        explanation: "Isolated pawns have no pawn support on adjacent files, making them easier to attack.",
      },
    ],
  },
  {
    id: "planning-1",
    level: "Intermediate",
    title: "Planning in the Middlegame",
    topic: "Planning",
    minutes: 15,
    summary: "Set goals, identify weaknesses, and build a coherent plan.",
    sections: [
      {
        heading: "Find the Weakness",
        paragraphs: [
          "Every position has a weakness: a weak pawn, a bad bishop, a king that has not castled, an exposed piece. Your plan should attack that weakness.",
        ],
      },
      {
        heading: "A Plan Has Steps",
        paragraphs: [
          "Good plans have a sequence: 1) improve the worst piece, 2) attack the weakness, 3) convert the advantage. If you cannot state your plan in one sentence, you probably do not have one.",
        ],
      },
    ],
    exampleFen: "r1b1kb1r/pp2pppp/2n2n2/2p5/2B1P3/5N2/PPP2PPP/RNBQK2R w KQkq - 0 1",
    exampleCaption: "White's plan: develop, castle, then push d4 to attack Black's centre.",
    keyPoints: ["Every position has a weakness — find it.", "Improve the worst piece first.", "State your plan in one sentence."],
    quiz: [
      {
        question: "What is the first step of a middlegame plan?",
        options: ["Sacrifice a piece", "Identify the position's weakness", "Castle queenside", "Trade all pieces"],
        answer: 1,
        explanation: "Find the weakness — a weak pawn, bad piece, or exposed king — and build your plan around attacking it.",
      },
    ],
  },
  {
    id: "endgame-1",
    level: "Intermediate",
    title: "King and Pawn Endgames",
    topic: "Endgames",
    minutes: 18,
    summary: "The opposition, key squares, and the rule of the square.",
    sections: [
      {
        heading: "The Opposition",
        paragraphs: [
          "The opposition is when two kings face each other across one square. The player who does NOT have to move wins the opposition — they step toward the enemy king, and the enemy must step aside.",
          "In king-and-pawn endgames, the opposition decides who gets the king closer to the pawn.",
        ],
      },
      {
        heading: "Key Squares",
        paragraphs: [
          "A pawn promotes if its king can reach a key square before the enemy king. The rule of the square: if the enemy king is outside the square formed by the pawn's path to promotion, the pawn queens.",
        ],
      },
    ],
    exampleFen: "8/8/4k3/8/4K3/8/4P3/8 b - - 0 1",
    exampleCaption: "Black to move must give way. White has the opposition and wins.",
    keyPoints: ["The player who does not move wins the opposition.", "Key squares decide who reaches the pawn first.", "The rule of the square tells you if a pawn queens."],
    quiz: [
      {
        question: "Who wins the opposition?",
        options: ["The player who moves first", "The player who does not have to move", "The player with the pawn", "It is always a draw"],
        answer: 1,
        explanation: "The player who does not move wins the opposition — they step toward the king, and the enemy must give ground.",
      },
    ],
  },
  {
    id: "rook-endgames-1",
    level: "Advanced",
    title: "Rook Endgames: Lucena and Philidor",
    topic: "Endgames",
    minutes: 18,
    summary: "Winning with a pawn on the seventh, and drawing a pawn down.",
    sections: [
      {
        heading: "The Lucena position (winning)",
        paragraphs: [
          "Your king stands in front of your pawn on the seventh rank. First use a rook check to push the enemy king one more file away.",
          "Then place your rook on the fourth rank and walk your king out. When the side checks arrive, your rook blocks them. This is called building a bridge.",
        ],
      },
      {
        heading: "The Philidor position (drawing)",
        paragraphs: [
          "Keep your rook on your third rank so the enemy king cannot advance.",
          "As soon as the pawn steps onto that rank, move your rook to the far end of the board and check from behind. The enemy king has no shelter left.",
        ],
      },
    ],
    exampleFen: "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1",
    exampleCaption: "The Lucena position. White starts with 1.Rd1+ to drive the king further away.",
    keyPoints: ["Lucena: push the king away, then build a bridge on the fourth rank.", "Philidor: hold the third rank, then check from behind.", "Active rooks matter more than a pawn."],
    quiz: [
      {
        question: "What does 'building a bridge' mean?",
        options: ["Linking two pawns", "Using your rook to block checks against your king", "Trading rooks at once", "Moving the king to the corner"],
        answer: 1,
        explanation: "The rook on the fourth rank later steps between your king and the checking rook.",
      },
    ],
  },
  {
    id: "minor-endgames-1",
    level: "Advanced",
    title: "Minor-Piece Endgames",
    topic: "Endgames",
    minutes: 15,
    summary: "Bishop colour decides a lot, and knights struggle against distant passed pawns.",
    sections: [
      {
        heading: "Same-Coloured Bishops",
        paragraphs: [
          "With bishops on the same colour, an extra pawn is often enough to win, because the stronger side can challenge the defending bishop and force it off its diagonal.",
        ],
      },
      {
        heading: "Opposite-Coloured Bishops",
        paragraphs: [
          "With opposite-coloured bishops, the weaker side can often hold even with a pawn down by giving checks with the bishop. Endgames with opposite-coloured bishops are frequently drawn.",
        ],
      },
      {
        heading: "Knight Endgames",
        paragraphs: [
          "Knights are slow. A passed pawn far from the other pawns can pull a knight away. A lone knight cannot force mate.",
        ],
      },
    ],
    exampleFen: "8/8/8/4k3/8/8/8/4KB2 w - - 0 1",
    exampleCaption: "Bishop and king alone cannot checkmate — this is a draw no matter what White does.",
    keyPoints: ["Same-coloured bishops: an extra pawn often wins.", "Opposite-coloured bishops: draws are common.", "Distant passed pawns are hard for knights."],
    quiz: [
      {
        question: "Which bishop endgames are famous for being drawish?",
        options: ["Same-coloured bishops", "Opposite-coloured bishops", "Two bishops against none", "None of them"],
        answer: 1,
        explanation: "Each bishop controls squares the other cannot touch, so a blockade is hard to break.",
      },
    ],
  },
  {
    id: "advanced-1",
    level: "Expert",
    title: "Advanced Strategies: Prophylaxis and Restraint",
    topic: "Advanced Strategies",
    minutes: 18,
    summary: "Think about your opponent's threats, play restrained moves, and win without force.",
    sections: [
      {
        heading: "Prophylaxis",
        paragraphs: [
          "Prophylaxis means preventing your opponent's plans before they start. Instead of always improving your position, sometimes the best move is to prevent the opponent's best move.",
          "Ask before every move: 'What is my opponent threatening? Can I prevent it with a move that also improves my position?'",
        ],
      },
      {
        heading: "Restraint",
        paragraphs: [
          "In the endgame, restraint means not overpressing. A small advantage is enough — keep it, simplify, and convert. Greedy tactics often lose endgames that should be won.",
        ],
      },
    ],
    exampleFen: "r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/5NP1/PPP2P1P/R1BQKB1R w KQ - 0 1",
    exampleCaption: "A quiet position. The best move may be a prophylactic one — preventing ...d4 or improving the worst piece.",
    keyPoints: ["Prevent opponent threats before they happen.", "In endgames, keep small advantages instead of overpressing.", "Ask 'what is my opponent threatening?' before every move."],
    quiz: [
      {
        question: "What is prophylaxis?",
        options: ["A type of opening", "Preventing your opponent's plans before they start", "A sacrifice", "A draw offer"],
        answer: 1,
        explanation: "Prophylaxis is playing moves that prevent the opponent's threats while also improving your position.",
      },
    ],
  },
  {
    id: "exchanges-1",
    level: "Elementary",
    title: "Good and Bad Exchanges",
    topic: "Piece Values",
    minutes: 10,
    summary: "Know what each piece is worth before you trade.",
    sections: [{"heading": "Piece values", "paragraphs": ["A pawn is worth 1, knights and bishops about 3, a rook 5 and the queen 9. The king cannot be traded."]}, {"heading": "Count before you capture", "paragraphs": ["Count the attackers and defenders of the square. Then check the order of captures: start with the cheapest piece."]}],
    exampleFen: "4k3/2p5/3p4/4p3/8/5N2/8/4K3 w - - 0 1",
    exampleCaption: "Nxe5 would give up a knight (3) for a pawn (1), because d6 defends e5.",
    keyPoints: ["Trade when you gain value or improve your position.", "A defended pawn is not free."],
    quiz: [{ question: "How much is a rook worth?", options: ["3 pawns", "5 pawns", "9 pawns"], answer: 1, explanation: "A rook is worth about five pawns." }],
  },
  {
    id: "pawns-1",
    level: "Intermediate",
    title: "Pawn Structure",
    topic: "Pawn Structures",
    minutes: 10,
    summary: "Pawns cannot move backwards, so their weaknesses last.",
    sections: [{"heading": "Isolated pawns", "paragraphs": ["An isolated pawn has no friendly pawn on a neighbouring file. It must be defended by pieces."]}, {"heading": "Doubled pawns", "paragraphs": ["Two pawns on one file protect each other badly and block each other. Capture towards the centre when you can choose."]}],
    exampleFen: "4k3/ppp2ppp/8/3p4/8/8/PPP2PPP/4K3 w - - 0 1",
    exampleCaption: "Black's d5 pawn is isolated.",
    keyPoints: ["Every pawn move is permanent.", "Attack isolated pawns with pieces."],
    quiz: [{ question: "What makes a pawn isolated?", options: ["It is on the edge", "No friendly pawn on either neighbouring file", "It has not moved"], answer: 1, explanation: "Without neighbours, no pawn can ever defend it." }],
  },
  {
    id: "activity-1",
    level: "Intermediate",
    title: "Piece Activity",
    topic: "Positional Understanding",
    minutes: 10,
    summary: "Good pieces control many squares. Improve the worst one.",
    sections: [{"heading": "Activity", "paragraphs": ["A knight in the centre controls eight squares; in the corner only two."]}, {"heading": "Improve your worst piece", "paragraphs": ["When there is no tactic, find your least active piece and give it a better square. Avoid sending developed pieces back home."]}],
    exampleFen: "4k3/8/8/8/3N4/8/8/N3K3 w - - 0 1",
    exampleCaption: "The d4 knight covers eight squares; the a1 knight covers two.",
    keyPoints: ["Centralise your pieces.", "Retreat only for a reason."],
    quiz: [{ question: "Where is a knight usually strongest?", options: ["In a corner", "On the edge", "Near the centre"], answer: 2, explanation: "Central knights reach the most squares." }],
  },
  {
    id: "stalemate-1",
    level: "Beginner",
    title: "Avoiding Stalemate",
    topic: "Check and Checkmate",
    minutes: 10,
    summary: "Do not throw away a won game.",
    sections: [{"heading": "What goes wrong", "paragraphs": ["If your opponent is not in check and has no legal move, the game is a draw, even when you are a queen ahead."]}, {"heading": "The safety check", "paragraphs": ["Before each quiet move in a winning position, find at least one legal move your opponent will have, or make sure your move is checkmate."]}],
    exampleFen: "7k/5K2/8/8/8/8/8/6Q1 w - - 0 1",
    exampleCaption: "Qg6 would be stalemate. Qg7 is checkmate.",
    keyPoints: ["No check and no legal move is stalemate.", "Look for the king's squares before moving."],
    quiz: [{ question: "A player has no legal move and is not in check. The result is:", options: ["A win", "A loss", "A draw"], answer: 2, explanation: "That is stalemate, a draw." }],
  },
];

export function lessonsByLevel(level: string): Lesson[] {
  if (level === "All") return LESSONS;
  return LESSONS.filter((l) => l.level === level);
}

export const LESSON_TASKS: Record<string, { fen: string; prompt: string; answers: string[] }> = {
  "exchanges-1": { fen: "4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1", prompt: "Make the winning capture.", answers: ["Nxd5"] },
  "pawns-1": { fen: "rnbqkbnr/pp1ppppp/8/8/3p4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 0 3", prompt: "Recapture the d4 pawn while developing activity.", answers: ["Nxd4"] },
  "activity-1": { fen: "4k3/8/8/8/8/8/4P3/N3K3 w - - 0 1", prompt: "Bring the corner knight back into play.", answers: ["Nb3", "Nc2"] },
  "stalemate-1": { fen: "7k/5K2/8/8/8/8/8/6Q1 w - - 0 1", prompt: "Checkmate, without stalemating.", answers: ["Qg7#"] },
  "rules-1": { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", prompt: "Move a pawn two squares into the centre.", answers: ["e4", "d4"] },
  "pieces-1": { fen: "rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3", prompt: "Capture en passant.", answers: ["exf6"] },
  "check-checkmate-1": { fen: "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", prompt: "Deliver checkmate.", answers: ["Ra8#"] },
  "opening-principles-1": { fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", prompt: "Develop a knight toward the centre.", answers: ["Nf3", "Nc3"] },
  "centre-1": { fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2", prompt: "Black: defend e5 while developing.", answers: ["Nc6"] },
  "development-1": { fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 1", prompt: "Finish your kingside development.", answers: ["O-O"] },
  "king-safety-1": { fen: "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", prompt: "Make your king safe.", answers: ["O-O"] },
  "tactics-1": { fen: "2q1k3/8/8/8/2N5/8/8/4K3 w - - 0 1", prompt: "Fork the king and queen.", answers: ["Nd6+"] },
  "calculation-1": { fen: "r1bq1rk1/pppp1pp1/8/4N2Q/2B1P3/8/PPPP1PP1/RNB1K1NR w KQkq - 0 1", prompt: "Start the forced mate.", answers: ["Bxf7+"] },
  "positional-1": { fen: "r1bqk2r/pp3ppp/2n2n2/3p4/8/5NP1/PP2PPBP/RNBQ1RK1 w kq - 0 1", prompt: "Develop a piece that attacks the isolated pawn.", answers: ["Nc3"] },
  "planning-1": { fen: "r1b1kb1r/pp2pppp/2n2n2/2p5/2B1P3/5N2/PPP2PPP/RNBQK2R w KQkq - 0 1", prompt: "Secure your king before starting your plan.", answers: ["O-O"] },
  "endgame-1": { fen: "8/8/8/7k/P7/8/8/7K w - - 0 1", prompt: "The king is outside the square. Win.", answers: ["a5"] },
  "rook-endgames-1": { fen: "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1", prompt: "Push the black king further away.", answers: ["Rd1+"] },
  "minor-endgames-1": { fen: "7k/8/8/7P/8/3B4/8/6K1 b - - 0 1", prompt: "Black: stay near the corner and hold the draw.", answers: ["Kg7", "Kg8"] },
};

/** Step-through demonstrations. Each move list is legal from its position. */
export const LESSON_DEMOS: Record<string, { fen: string; moves: string[]; note: string }> = {
  "rules-1": { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"], note: "Watch both sides bring pieces into the game." },
  "check-checkmate-1": { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moves: ["f3", "e5", "g4", "Qh4#"], note: "The fastest possible checkmate." },
  "opening-principles-1": { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "O-O", "Nf6"], note: "Centre, development, castling." },
  "tactics-1": { fen: "2q1k3/8/8/8/2N5/8/8/4K3 w - - 0 1", moves: ["Nd6+", "Kd7", "Nxc8"], note: "The fork: check first, collect the queen next." },
  "calculation-1": { fen: "r1bq1rk1/pppp1pp1/8/4N2Q/2B1P3/8/PPPP1PP1/RNB1K1NR w KQkq - 0 1", moves: ["Bxf7+", "Rxf7", "Qxf7#"], note: "Calculate every check to the end." },
  "stalemate-1": { fen: "7k/5K2/8/8/8/8/8/6Q1 w - - 0 1", moves: ["Qg7#"], note: "One square makes the difference between a win and a draw." },
};

export const COURSES: { title: string; description: string; lessons: string[] }[] = [
  { title: "Start here", description: "Rules, pieces and checkmate.", lessons: ["rules-1", "pieces-1", "check-checkmate-1", "stalemate-1"] },
  { title: "Opening fundamentals", description: "Centre, development and king safety.", lessons: ["opening-principles-1", "centre-1", "development-1", "king-safety-1"] },
  { title: "Tactics and calculation", description: "Win material and see further.", lessons: ["tactics-1", "exchanges-1", "calculation-1"] },
  { title: "Strategy", description: "Pawns, piece activity and planning.", lessons: ["positional-1", "pawns-1", "activity-1", "planning-1", "advanced-1"] },
  { title: "Endgames", description: "Convert advantages and hold draws.", lessons: ["endgame-1", "rook-endgames-1", "minor-endgames-1"] },
];
