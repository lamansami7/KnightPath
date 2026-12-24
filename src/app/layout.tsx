import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: "KnightPath — Your personal chess coach. Your path to mastery.",
  description: "Sync your Chess.com games, review them with Stockfish, and train your weaknesses. Free.",
  icons: { icon: "/pieces/neo/wN.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
