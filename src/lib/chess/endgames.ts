export interface Endgame {
  id: string;
  category: string;
  title: string;
  fen: string;
  player: "w" | "b";
  goal: "win" | "draw";
  hint: string;
  explanation: string;
}

export const CATEGORIES = ["Basic checkmates", "King and pawn", "Rook", "Minor piece", "Queen"];

const e = (id: string, category: string, title: string, fen: string, player: "w" | "b", goal: "win" | "draw", hint: string, explanation: string): Endgame => ({ id, category, title, fen, player, goal, hint, explanation });

export const ENDGAMES: Endgame[] = [
  e("kq", "Basic checkmates", "King and queen vs king", "4k3/8/8/8/8/8/8/3QK3 w - - 0 1", "w", "win", "Use the queen to shrink the king's box, then bring your king up.", "Keep the queen a knight's move from the enemy king until it reaches the edge. Then walk your king over. Watch for stalemate."),
  e("kr", "Basic checkmates", "King and rook vs king", "4k3/8/8/8/8/8/8/R3K3 w - - 0 1", "w", "win", "Cut the king off with the rook, then take the opposition.", "The rook fences the king in. When the kings face each other, a rook check pushes the defender back a rank."),
  e("rr", "Basic checkmates", "Two rooks vs king", "4k3/8/8/8/8/8/8/R3K2R w - - 0 1", "w", "win", "Alternate the rooks like climbing a ladder.", "One rook holds a rank while the other checks on the next. If the king approaches a rook, move it far away on the same rank."),
  e("bb", "Basic checkmates", "Two bishops vs king", "4k3/8/8/8/8/8/8/2B1KB2 w - - 0 1", "w", "win", "Keep the bishops side by side and drive the king to a corner.", "Adjacent bishops form a wall. Your king must help push the defender into a corner."),
  e("kp-front", "King and pawn", "King in front of the pawn", "4k3/8/4K3/8/4P3/8/8/8 w - - 0 1", "w", "win", "Your king is on the sixth rank. Step aside and escort the pawn.", "A king on the sixth rank in front of its pawn always wins (except with a rook pawn)."),
  e("opposition", "King and pawn", "Defend with the opposition", "4k3/8/8/4K3/4P3/8/8/8 b - - 0 1", "b", "draw", "Stand directly facing the white king with one square between.", "Take the opposition with ...Ke7. Whenever the king is forced back, go straight back so you can answer the next advance."),
  e("key", "King and pawn", "Key squares", "8/8/4k3/8/4K3/8/4P3/8 b - - 0 1", "w", "win", "Black must give way. Advance your king before your pawn.", "Get your king to a key square two ranks ahead of the pawn, and only then push."),
  e("square", "King and pawn", "Rule of the square", "8/8/8/7k/P7/8/8/7K w - - 0 1", "w", "win", "Can the black king step into the pawn's square?", "Draw a square from the pawn to the promotion rank. The king is outside it, so simply push."),
  e("break", "King and pawn", "Pawn breakthrough", "7k/ppp5/8/PPP5/8/8/8/7K w - - 0 1", "w", "win", "Sacrifice two pawns. Start in the middle.", "1.b6! If ...axb6 then 2.c6!, and if ...cxb6 then 2.a6! One pawn must get through."),
  e("lucena", "Rook", "Lucena position: build a bridge", "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1", "w", "win", "Check the king further away, then bring your rook to the fourth rank.", "After forcing the black king away, Rc4 prepares to block the side checks once your king steps out. This is called building a bridge."),
  e("philidor", "Rook", "Philidor position: hold the draw", "4k3/7R/r7/4PK2/8/8/8/8 b - - 0 1", "b", "draw", "Keep your rook on the sixth rank until the pawn advances.", "Waiting on the sixth rank keeps the white king out. Once the pawn moves to e6, go to the first rank and check from behind."),
  e("behind", "Rook", "Convert the extra pawns", "6k1/8/8/P7/8/r7/5PPP/R5K1 w - - 0 1", "w", "win", "Your rook belongs behind the passed pawn.", "The rook behind the passer gains space as the pawn advances, while the defending rook is stuck in front of it."),
  e("wrong-bishop", "Minor piece", "The wrong-colored bishop", "7k/8/8/7P/8/3B4/8/6K1 b - - 0 1", "b", "draw", "Never leave the corner.", "The bishop cannot attack h8, so your king cannot be forced out. It is a draw however many moves White tries."),
  e("opposite", "Minor piece", "Opposite-colored bishops", "8/4k3/4b3/8/3PPB2/4K3/8/8 b - - 0 1", "b", "draw", "Blockade the pawns on squares their bishop cannot touch.", "With opposite-colored bishops a firm blockade is often enough, even two pawns down."),
  e("bishop-pawn", "Minor piece", "Bishop and pawn: convert", "4k3/8/4K3/4P3/8/8/8/5B2 w - - 0 1", "w", "win", "Your king is well placed. Use the bishop to take squares away.", "The bishop controls queening or escape squares while the king escorts the pawn."),
  e("q-pawn", "Queen", "Queen vs pawn on the seventh", "8/4K3/8/8/8/8/3pk3/7Q w - - 0 1", "w", "win", "Check until the king must stand in front of its pawn, then bring your king closer.", "Each time the king blocks its own pawn you gain a tempo for your king. Repeat until your king arrives."),
  e("perpetual", "Queen", "Save the game by perpetual check", "6k1/5p1p/6p1/8/8/1q6/5PPP/4Q1K1 w - - 0 1", "w", "draw", "You are a pawn down. The black king has holes around it.", "Give checks from e8 and e5 so the king can never escape them."),
  e("back-rank", "Basic checkmates", "Back-rank mating pattern", "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "w", "win", "Which squares can the black king reach?", "The king's own pawns take away every escape, so one check on the last rank is mate. Give your own king an escape square to avoid the same fate."),
  e("outside", "King and pawn", "Use the distant passed pawn", "8/5pp1/4k3/8/P3K3/8/5PP1/8 w - - 0 1", "w", "win", "The a-pawn drags the black king away.", "An outside passed pawn is a decoy. While the defender chases it, your king collects the pawns on the other side."),
  e("promotion", "King and pawn", "Escort the pawn to promotion", "8/8/8/1P1k4/8/1K6/8/8 w - - 0 1", "w", "win", "The king goes first, the pawn follows.", "Bring your king in front of the pawn to take the key squares, then advance."),
  e("active-rook", "Rook", "Defend with an active rook", "R7/6k1/P7/8/8/8/r7/6K1 b - - 0 1", "b", "draw", "Keep your rook behind the passed pawn.", "With your rook behind the pawn and your king on g7 or h7, White's rook is stuck in front of its own pawn."),
  e("knight-ending", "Minor piece", "Knight ending: convert the extra pawn", "6k1/5ppp/8/8/8/8/PN3PPP/6K1 w - - 0 1", "w", "win", "Activate the king, then create a passed pawn.", "Knight endings behave like pawn endings: the extra pawn, supported by an active king, decides."),
  e("knight-pawn", "Minor piece", "Knight holds a passed pawn", "8/8/8/8/8/1k6/1p6/1N2K3 w - - 0 1", "w", "draw", "Do not let the knight be driven away from the queening square.", "A knight and nearby king can blockade a far advanced pawn. Look for the squares where the black king cannot gain time."),
  e("bishop-knight", "Minor piece", "Bishop against knight and pawn", "8/8/4k3/8/3n4/5B2/3p4/3K4 w - - 0 1", "w", "draw", "Keep your king in front of the pawn.", "The king blockades the pawn while the bishop controls the knight's useful squares. A blockade is often enough to draw."),
  e("same-bishops", "Minor piece", "Same-colored bishops: win with two pawns", "8/2k5/8/2b5/8/4BK2/5PP1/8 w - - 0 1", "w", "win", "Offer a bishop trade when it leaves a won pawn ending.", "With bishops on the same color you can challenge and exchange the defender. The pawn ending with two extra pawns is winning."),
];
