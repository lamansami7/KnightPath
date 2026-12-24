"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { postJson } from "@/lib/api-client";
import { safeNext } from "@/lib/redirect";

function LoginInner() {
  const next = safeNext(useSearchParams().get("next"));
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!identifier.trim()) return setError("Enter your KnightPath username or your account email.");
    if (!password) return setError("Enter your password.");
    setBusy(true);
    try {
      await postJson("/api/auth/login", { identifier: identifier.trim(), password });
      location.href = next;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto animate-fade-up">
      <div className="panel p-8">
        <h1 className="text-2xl font-bold">Welcome back</h1>
        <p className="text-muted text-sm mt-1">Log in to sync your games, analyses, and training.</p>
        <form className="space-y-3 mt-6" onSubmit={submit} noValidate>
          <div>
            <label htmlFor="login-id" className="text-sm font-bold">KnightPath username or email</label>
            <input id="login-id" value={identifier} onChange={(e) => setIdentifier(e.target.value)} type="text" placeholder="e.g. yourname or you@example.com" className="input mt-1" autoComplete="username" autoCapitalize="none" spellCheck={false} />
          </div>
          <div>
            <label htmlFor="login-pw" className="text-sm font-bold">Password</label>
            <input id="login-pw" value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Your password" className="input mt-1" autoComplete="current-password" />
          </div>
          {error && <p className="text-sm text-danger rounded-lg border border-danger/40 bg-danger/10 px-3 py-2" role="alert">{error}</p>}
          <button type="submit" disabled={busy} className="btn btn-gold btn-lg w-full">{busy ? "Logging in…" : "Log in"}</button>
        </form>
        <p className="text-sm text-muted mt-4 text-center">
          New to KnightPath?{" "}
          <Link href={next === "/" ? "/auth/signup" : `/auth/signup?next=${encodeURIComponent(next)}`} className="text-gold font-semibold">
            Create a free account
          </Link>
        </p>
        <p className="text-xs text-muted mt-3 text-center">Forgot your password? Log in with your account email after resetting — or create a new account. (Password reset emails are not sent automatically yet.)</p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<p className="text-muted text-center">Loading…</p>}>
      <LoginInner />
    </Suspense>
  );
}
