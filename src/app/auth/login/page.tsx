"use client";

import { useState } from "react";
import Link from "next/link";
import { postJson } from "@/lib/api-client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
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
    <div className="max-w-md mx-auto animate-fade-up">
      <div className="panel p-8">
        <h1 className="text-2xl font-bold">Welcome back</h1>
        <p className="text-muted text-sm mt-1">Log in to sync your games, analyses, and training.</p>
        <div className="space-y-3 mt-6">
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Email" className="input" />
          <input value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} type="password" placeholder="Password" className="input" />
          {error && <p className="text-sm text-danger">{error}</p>}
          <button onClick={submit} disabled={busy} className="btn btn-gold btn-lg w-full">{busy ? "Logging in…" : "Log in"}</button>
        </div>
        <p className="text-sm text-muted mt-4 text-center">
          New to KnightPath? <Link href="/auth/signup" className="text-gold font-semibold">Create a free account</Link>
        </p>
        <p className="text-xs text-muted mt-3 text-center">Or keep using guest mode — everything works without an account.</p>
      </div>
    </div>
  );
}
