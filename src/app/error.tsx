"use client";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="panel max-w-md mx-auto mt-16 p-8 text-center" role="alert">
      <h1 className="text-xl font-extrabold">Something went wrong</h1>
      <p className="text-sm text-muted mt-2">{error.message || "An unexpected error occurred."} Your saved games are safe.</p>
      <button className="btn btn-gold mt-5" onClick={reset}>Try again</button>
    </div>
  );
}
