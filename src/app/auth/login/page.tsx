"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { postJson } from "@/lib/api-client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError("");
    try {
      await postJson("/api/auth/login", { email, password });
      location.replace("/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto rise">
      <div className="panel p-5 sm:p-8">
        <h1 className="text-2xl font-extrabold">Welcome back</h1>
        <p className="text-muted text-sm mt-1">Log in to sync your games, analyses, and training.</p>
        <form className="space-y-4 mt-6" onSubmit={(e) => void submit(e)}>
          <label className="block text-sm font-bold">Email<input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" required placeholder="you@example.com" className="input mt-1" /></label>
          <label className="block text-sm font-bold">Password<input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="current-password" required placeholder="Your password" className="input mt-1" /></label>
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}
          <button type="submit" disabled={busy} className="btn btn-gold btn-lg w-full">{busy ? "Logging in…" : "Log in"}</button>
        </form>
        <p className="text-sm text-muted mt-4 text-center">
          New to KnightPath? <Link href="/auth/signup" className="text-gold font-semibold">Create a free account</Link>
        </p>
        <div className="mt-4 border-t border-line pt-4">
          <Link href="/" className="btn btn-gray w-full">Continue as guest</Link>
          <p className="text-xs text-muted mt-2 text-center">Everything works without an account, and you can sign up later without losing progress.</p>
        </div>
      </div>
    </div>
  );
}
