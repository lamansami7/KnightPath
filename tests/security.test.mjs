// Run: node --experimental-transform-types --import ./tests/loader.mjs --test tests/security.test.mjs
// Focused regression tests for the auth/account-security audit fixes.
// These are pure unit tests: no database or Next.js runtime is contacted.
// The password helpers live in @/lib/server/passwords precisely so they can
// be exercised here without importing next/headers or the pg pool.
import test from "node:test";
import assert from "node:assert/strict";
import { scryptSync, randomBytes } from "node:crypto";

const { verifyPassword, formatPasswordHash, verifyPasswordDummy } = await import("@/lib/server/passwords");
const { sameOrigin, readJsonLimited } = await import("@/lib/server/validate");

test("new password hashes are v2 scrypt with recorded parameters", () => {
  const stored = formatPasswordHash("correct horse battery staple");
  assert.match(stored, /^v2:32768:8:1:[0-9a-f]{32}:[0-9a-f]{128}$/);
  assert.equal(verifyPassword("correct horse battery staple", stored), true);
  assert.equal(verifyPassword("wrong password", stored), false);
});

test("legacy salt:hash passwords still verify (Node default scrypt params)", () => {
  const salt = randomBytes(16).toString("hex");
  const legacy = `${salt}:${scryptSync("hunter2-hunter2", salt, 64).toString("hex")}`;
  assert.equal(verifyPassword("hunter2-hunter2", legacy), true);
  assert.equal(verifyPassword("hunter3-hunter3", legacy), false);
});

test("malformed or tampered stored hashes fail closed without throwing", () => {
  const good = formatPasswordHash("s3cret-s3cret");
  const [, , , , salt, hash] = good.split(":");
  assert.equal(verifyPassword("s3cret-s3cret", ""), false);
  assert.equal(verifyPassword("s3cret-s3cret", "nocolon"), false);
  assert.equal(verifyPassword("s3cret-s3cret", `v2:notanumber:8:1:${salt}:${hash}`), false);
  // Non-power-of-two N and absurd N must be rejected, not executed.
  assert.equal(verifyPassword("s3cret-s3cret", `v2:1000:8:1:${salt}:${hash}`), false);
  assert.equal(verifyPassword("s3cret-s3cret", `v2:${2 ** 30}:8:1:${salt}:${hash}`), false);
  // Flipped hash byte must not verify.
  const tampered = hash.slice(0, -2) + (hash.endsWith("00") ? "01" : "00");
  assert.equal(verifyPassword("s3cret-s3cret", `v2:32768:8:1:${salt}:${tampered}`), false);
});

test("dummy verification always fails (timing equalization for unknown accounts)", () => {
  assert.equal(verifyPasswordDummy("anything at all"), false);
  assert.equal(verifyPasswordDummy(""), false);
});

test("sameOrigin requires an explicit matching Origin", () => {
  assert.equal(sameOrigin("https://app.test", ["app.test"]), true);
  assert.equal(sameOrigin("https://sub.app.test", ["app.test", "app.test"]), false);
  assert.equal(sameOrigin("https://app.test.evil.test", ["app.test"]), false);
  // Host may arrive as a forwarded list; the first entry is the public host.
  assert.equal(sameOrigin("https://app.test", ["app.test, internal"]), true);
  assert.equal(sameOrigin("https://evil.test", ["app.test, internal"]), false);
  assert.equal(sameOrigin(null, ["app.test"]), false);
  assert.equal(sameOrigin("null", ["app.test"]), false);
});

test("readJsonLimited parses small bodies and rejects oversized/invalid ones", async () => {
  const small = new Request("https://app.test/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "a@b.co", password: "password123" }),
  });
  assert.deepEqual(await readJsonLimited(small), { email: "a@b.co", password: "password123" });

  const oversized = new Request("https://app.test/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: "x".repeat(5000) }),
  });
  assert.equal(await readJsonLimited(oversized, 1024), null);

  const invalid = new Request("https://app.test/api/auth/login", {
    method: "POST",
    body: "{not json",
  });
  assert.equal(await readJsonLimited(invalid), null);

  const empty = new Request("https://app.test/api/auth/login", { method: "POST" });
  assert.equal(await readJsonLimited(empty), null);
});
