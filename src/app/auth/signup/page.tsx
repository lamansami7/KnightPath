"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { postJson } from "@/lib/api-client";

export default function SignupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError("");
    try {
      await postJson("/api/auth/signup", { name, email, password });
      location.replace("/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign up failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto rise">
      <div className="panel p-5 sm:p-8">
        <h1 className="text-2xl font-extrabold">Create your free account</h1>
        <p className="text-muted text-sm mt-1">Sync games, analyses, and training across devices. No premium, ever.</p>
        <form className="space-y-4 mt-6" onSubmit={(e) => void submit(e)}>
          <label className="block text-sm font-bold">Display name<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" required placeholder="Your display name" className="input mt-1" /></label>
          <label className="block text-sm font-bold">Email<input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" required placeholder="you@example.com" className="input mt-1" /></label>
          <label className="block text-sm font-bold">Password<input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="new-password" minLength={8} required placeholder="At least 8 characters" className="input mt-1" /></label>
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}
          <button type="submit" disabled={busy} className="btn btn-gold btn-lg w-full">{busy ? "Creating account…" : "Create account"}</button>
        </form>
        <p className="text-sm text-muted mt-4 text-center">
          Already have an account? <Link href="/auth/login" className="text-gold font-semibold">Log in</Link>
        </p>
      </div>
    </div>
  );
}
