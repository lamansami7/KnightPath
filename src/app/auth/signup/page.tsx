"use client";

import { Suspense, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { postJson } from "@/lib/api-client";
import { safeNext } from "@/lib/redirect";

function SignupInner() {
  const next = safeNext(useSearchParams().get("next"));
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const checks = useMemo(
    () => [
      { label: "At least 8 characters", ok: password.length >= 8 },
      { label: "At least one letter", ok: /[A-Za-z]/.test(password) },
      { label: "At least one number", ok: /\d/.test(password) },
    ],
    [password],
  );
  const strength = checks.every((c) => c.ok) ? (password.length >= 12 && /[^A-Za-z0-9]/.test(password) ? "Strong" : "Good") : password ? "Weak" : "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username.trim())) return setError("Usernames are 3–20 letters, numbers or underscores — no spaces.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Enter a valid email address.");
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    if (!/[A-Za-z]/.test(password)) return setError("Add at least one letter to your password.");
    if (!/\d/.test(password)) return setError("Add at least one number to your password.");
    if (confirm !== password) return setError("The two passwords do not match.");
    setBusy(true);
    try {
      await postJson("/api/auth/signup", { username: username.trim(), email: email.trim(), password, confirmPassword: confirm });
      location.href = next;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign up failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto animate-fade-up">
      <div className="panel p-8">
        <h1 className="text-2xl font-bold">Create your free account</h1>
        <p className="text-muted text-sm mt-1">Sync games, analyses, and training across devices. No premium, ever.</p>
        <form className="space-y-3 mt-6" onSubmit={submit} noValidate>
          <div>
            <label htmlFor="su-username" className="text-sm font-bold">KnightPath username</label>
            <input id="su-username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Letters, numbers, _ (3–20)" className="input mt-1" autoComplete="username" autoCapitalize="none" spellCheck={false} />
            <p className="text-xs text-muted mt-1">This is your KnightPath account name — different from any Chess.com username.</p>
          </div>
          <div>
            <label htmlFor="su-email" className="text-sm font-bold">Email address</label>
            <input id="su-email" value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="you@example.com" className="input mt-1" autoComplete="email" />
          </div>
          <div>
            <label htmlFor="su-pw" className="text-sm font-bold">Password</label>
            <input id="su-pw" value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="At least 8 characters, with a letter and a number" className="input mt-1" autoComplete="new-password" />
            {password && (
              <div className="mt-1.5" aria-live="polite">
                <ul className="text-xs space-y-0.5">
                  {checks.map((c) => (
                    <li key={c.label} className={c.ok ? "text-green" : "text-muted"}>{c.ok ? "✓" : "○"} {c.label}</li>
                  ))}
                </ul>
                <p className="text-xs text-muted mt-1">Strength: <b className="text-ink">{strength}</b></p>
              </div>
            )}
          </div>
          <div>
            <label htmlFor="su-pw2" className="text-sm font-bold">Confirm password</label>
            <input id="su-pw2" value={confirm} onChange={(e) => setConfirm(e.target.value)} type="password" placeholder="Repeat your password" className="input mt-1" autoComplete="new-password" />
            {confirm && confirm !== password && <p className="text-xs text-danger mt-1">Passwords don&apos;t match yet.</p>}
          </div>
          {error && <p className="text-sm text-danger rounded-lg border border-danger/40 bg-danger/10 px-3 py-2" role="alert">{error}</p>}
          <button type="submit" disabled={busy} className="btn btn-gold btn-lg w-full">{busy ? "Creating account…" : "Create account"}</button>
        </form>
        <p className="text-sm text-muted mt-4 text-center">
          Already have an account?{" "}
          <Link href={next === "/" ? "/auth/login" : `/auth/login?next=${encodeURIComponent(next)}`} className="text-gold font-semibold">
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={<p className="text-muted text-center">Loading…</p>}>
      <SignupInner />
    </Suspense>
  );
}
