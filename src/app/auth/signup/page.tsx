"use client";

import { useState } from "react";
import Link from "next/link";
import { postJson } from "@/lib/api-client";

export default function SignupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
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
    <div className="max-w-md mx-auto animate-fade-up">
      <div className="panel p-8">
        <h1 className="text-2xl font-bold">Create your free account</h1>
        <p className="text-muted text-sm mt-1">Sync games, analyses, and training across devices. No premium, ever.</p>
        <div className="space-y-3 mt-6">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name" className="input" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Email" className="input" />
          <input value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} type="password" placeholder="Password (min. 8 characters)" className="input" />
          {error && <p className="text-sm text-danger">{error}</p>}
          <button onClick={submit} disabled={busy} className="btn btn-gold btn-lg w-full">{busy ? "Creating account…" : "Create account"}</button>
        </div>
        <p className="text-sm text-muted mt-4 text-center">
          Already have an account? <Link href="/auth/login" className="text-gold font-semibold">Log in</Link>
        </p>
      </div>
    </div>
  );
}
