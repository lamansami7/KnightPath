// Original KnightPath piece artwork. Run: node scripts/pieces.mjs
import { writeFileSync, mkdirSync } from "fs";

const P = (d) => `<path d="${d}"/>`;
const C = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const base = (l, r, top = 117) =>
  P(`M${l + 9} ${top} H${r - 9} C${r - 3} ${top + 3} ${r} ${top + 8} ${r} ${top + 13} V${top + 15} Q${r} 139 ${r - 7} 139 H${l + 7} Q${l} 139 ${l} ${top + 15} V${top + 13} C${l} ${top + 8} ${l + 3} ${top + 3} ${l + 9} ${top}Z`);
const band = (l, r, y) => P(`M${l + 6} ${y} H${r - 6} Q${r} ${y} ${r} ${y + 6} Q${r} ${y + 12} ${r - 6} ${y + 12} H${l + 6} Q${l} ${y + 12} ${l} ${y + 6} Q${l} ${y} ${l + 6} ${y}Z`);

const SHAPES = {
  P: {
    parts: [base(34, 116), P("M62 80 C62 98 56 108 43 118 H107 C94 108 88 98 88 80Z"), P("M57 69 H93 Q99 69 99 75 Q99 83 90 84 H60 Q51 83 51 75 Q51 69 57 69Z"), C(75, 53, 20.5)],
  },
  R: {
    parts: [
      base(30, 120, 118),
      P("M44 108 H106 Q112 108 112 114 V121 H38 V114 Q38 108 44 108Z"),
      P("M51 64 H99 C99 82 101 96 106 109 H44 C49 96 51 82 51 64Z"),
      P("M39 30 Q39 27 42 27 H55 Q58 27 58 30 V39 H65 V30 Q65 27 68 27 H82 Q85 27 85 30 V39 H92 V30 Q92 27 95 27 H108 Q111 27 111 30 V55 Q111 59 107 61 L99 68 H51 L43 61 Q39 59 39 55Z"),
    ],
  },
  N: {
    parts: [
      base(33, 119),
      P("M66 29 L70 13 Q73 10 76 14 L84 27 C106 33 118 56 118 80 C118 98 111 107 110 119 H48 C47 102 56 95 66 87 C71 83 74 78 73 72 C67 82 58 82 52 86 C46 90 46 98 38 98 C33 98 31 94 30 91 C25 90 23 84 26 79 C32 69 37 62 40 52 C43 41 51 34 58 32 C60 25 63 20 66 19Z"),
    ],
    detail: (c) =>
      `<path d="M50 52 Q55 45 64 46 Q62 55 52 56 Q49 55 50 52Z" fill="${c.line}"/><circle cx="33.5" cy="82" r="3" fill="${c.line}"/><path d="M31 92 Q40 90 46 84" fill="none" stroke="${c.line}" stroke-width="2.6" stroke-linecap="round"/><path d="M86 34 C100 46 104 62 103 80 C102 94 97 103 95 112" fill="none" stroke="${c.shade}" stroke-width="5" stroke-linecap="round"/>`,
  },
  B: {
    parts: [
      base(32, 118),
      P("M60 100 H90 C91 108 98 114 108 119 H42 C52 114 59 108 60 100Z"),
      band(48, 102, 93),
      P("M75 27 C88 35 106 54 106 73 C106 85 99 92 93 96 H57 C51 92 44 85 44 73 C44 54 62 35 75 27Z"),
      C(75, 21, 9),
    ],
    detail: (c) => `<path d="M88 45 L73 68" fill="none" stroke="${c.line}" stroke-width="6" stroke-linecap="round"/>`,
  },
  Q: {
    parts: [
      base(30, 120, 118),
      P("M52 106 H98 C99 111 103 115 110 120 H40 C47 115 51 111 52 106Z"),
      P("M42 100 L27 48 L51 72 L51 34 L66 69 L75 28 L84 69 L99 34 L99 72 L123 48 L108 100Z"),
      band(40, 110, 97),
      C(26, 45, 8.5), C(50, 30, 8.5), C(75, 22, 9), C(100, 30, 8.5), C(124, 45, 8.5),
    ],
  },
  K: {
    parts: [
      base(30, 120, 118),
      P("M50 106 H100 C101 111 105 115 112 120 H38 C45 115 49 111 50 106Z"),
      P("M75 46 C82 36 97 34 108 39 C121 46 126 61 119 73 C114 82 106 88 103 101 H47 C44 88 36 82 31 73 C24 61 29 46 42 39 C53 34 68 36 75 46Z"),
      band(42, 108, 97),
      P("M70 11 Q70 9 72 9 H78 Q80 9 80 11 V18 H88 Q90 18 90 20 V26 Q90 28 88 28 H80 V45 Q75 49 70 45 V28 H62 Q60 28 60 26 V20 Q60 18 62 18 H70Z"),
    ],
    detail: (c) => `<path d="M75 50 C74 66 72 80 71 95" fill="none" stroke="${c.shade}" stroke-width="3.5" stroke-linecap="round"/>`,
  },
};

const COLORS = {
  w: { fill: "#f9f9f9", shade: "#d5d3d1", line: "#43413e", light: "#ffffff" },
  b: { fill: "#575452", shade: "#403d3c", line: "#1f1e1c", light: "#73706c" },
};

// [x0, x1, y0, y1] of each drawing, and where it should sit in the 150 box.
const FIT = {
  P: [[34, 116, 32.5, 139], [34.5, 115.5, 31, 134.5]],
  R: [[30, 120, 27, 139], [31, 119, 26, 134.5]],
  N: [[23, 119, 10, 139], [27, 122, 18, 134.5]],
  B: [[32, 118, 12, 139], [29, 121, 13, 134.5]],
  Q: [[17.5, 132.5, 13, 139], [15, 135, 16, 134.5]],
  K: [[27, 123, 9, 139], [17, 133, 12, 134.5]],
};

mkdirSync("public/pieces/neo", { recursive: true });
for (const [colour, c] of Object.entries(COLORS)) {
  for (const [type, { parts, detail }] of Object.entries(SHAPES)) {
    const all = parts.join("");
    const [[x0, x1, y0, y1], [a0, a1, b0, b1]] = FIT[type];
    const sx = (a1 - a0) / (x1 - x0);
    const sy = (b1 - b0) / (y1 - y0);
    const fit = `translate(${(a0 - x0 * sx).toFixed(2)} ${(b0 - y0 * sy).toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 150">
<defs><mask id="m" maskUnits="userSpaceOnUse" x="-20" y="-20" width="190" height="190"><g fill="#fff">${all}</g><g fill="#000" transform="translate(-14 -3)">${all}</g></mask></defs>
<g transform="${fit}">
<g fill="${c.line}" stroke="${c.line}" stroke-width="6" stroke-linejoin="round">${all}</g>
<g fill="${c.fill}" stroke="${c.line}" stroke-opacity=".3" stroke-width="2.2" stroke-linejoin="round">${all}</g>
<rect x="-20" y="-20" width="190" height="190" fill="${c.shade}" mask="url(#m)"/>
${detail ? detail(c) : ""}
<path d="M46 133 H92" stroke="${c.light}" stroke-width="3.5" stroke-linecap="round" opacity=".8"/>
</g>
</svg>`;
    writeFileSync(`public/pieces/neo/${colour}${type}.svg`, svg);
  }
}
