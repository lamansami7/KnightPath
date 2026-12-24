import Link from "next/link";

export default function NotFound() {
  return (
    <div className="panel max-w-md mx-auto mt-16 p-8 text-center">
      <h1 className="text-xl font-extrabold">Page not found</h1>
      <p className="text-sm text-muted mt-2">That square is off the board.</p>
      <Link href="/" className="btn btn-gold mt-5">Back to the dashboard</Link>
    </div>
  );
}
