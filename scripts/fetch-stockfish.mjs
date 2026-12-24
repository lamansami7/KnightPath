#!/usr/bin/env node
/**
 * Fetch (or verify) the Stockfish engine pair in public/engine/.
 *
 * KnightPath ships Stockfish 19.0.2 "lite-single" from nmrugg/stockfish.js
 * (GPLv3, see public/engine/Copying.txt): a single-threaded ~1.8 MB WASM
 * engine. The JS file derives the WASM URL from its own URL (.js → .wasm),
 * so the two files must always be present together with exactly these
 * names — shipping only the .js is what broke every engine feature.
 *
 *   npm run engine:fetch   download the pair from the npm registry and verify hashes
 *   npm run engine:check   verify the committed pair (used in tests/CI)
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ENGINE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "engine");
export const FILES = {
  "stockfish-19-lite-single.js": "2ecba87750dc4dbd47085c1975610980f0cedba87ebab2e47a91f43ba5c3404c",
  "stockfish-19-lite-single.wasm": "ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de",
};
const TARBALL = "https://registry.npmjs.org/stockfish/-/stockfish-19.0.2.tgz";

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

export function checkEngine(dir = ENGINE_DIR) {
  const problems = [];
  for (const [name, want] of Object.entries(FILES)) {
    const path = join(dir, name);
    if (!existsSync(path)) {
      problems.push(`missing ${name}`);
      continue;
    }
    const buf = readFileSync(path);
    if (sha256(buf) !== want) problems.push(`${name} has the wrong contents (sha256 mismatch — re-run: npm run engine:fetch)`);
    if (name.endsWith(".wasm") && !buf.subarray(0, 4).equals(Buffer.from([0x00, 0x61, 0x73, 0x6d]))) {
      problems.push(`${name} is not a WebAssembly file (bad magic bytes)`);
    }
  }
  return problems;
}

async function fetchEngine() {
  const dir = mkdtempSync(join(tmpdir(), "knightpath-stockfish-"));
  try {
    const tgz = join(dir, "stockfish.tgz");
    console.log(`Downloading ${TARBALL} …`);
    execFileSync("curl", ["-fsSL", "-o", tgz, TARBALL], { stdio: "inherit" });
    execFileSync("tar", ["xzf", tgz, "-C", dir, "package/bin/stockfish-19-lite-single.js", "package/bin/stockfish-19-lite-single.wasm"], { stdio: "inherit" });
    for (const name of Object.keys(FILES)) {
      copyFileSync(join(dir, "package/bin", name), join(ENGINE_DIR, name));
      console.log(`installed public/engine/${name}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
const checkOnly = process.argv.includes("--check");
async function main() {
if (checkOnly || !process.argv.includes("--fetch")) {
  const problems = checkEngine();
  if (problems.length) {
    for (const p of problems) console.error(`engine check: ${p}`);
    if (!checkOnly) {
      await fetchEngine();
      const after = checkEngine();
      if (after.length) throw new Error(after.join("; "));
      console.log("engine files verified");
    } else {
      process.exitCode = 1;
    }
  } else {
    console.log("engine files present and verified (public/engine/stockfish-19-lite-single.{js,wasm})");
  }
} else {
  await fetchEngine();
  const problems = checkEngine();
  if (problems.length) throw new Error(problems.join("; "));
  console.log("engine files verified");
}
}
if (isMain) await main();
