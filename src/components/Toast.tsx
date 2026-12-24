"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

type Kind = "success" | "error";
const Ctx = createContext<(text: string, kind?: Kind) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; text: string; kind: Kind }[]>([]);
  const push = useCallback((text: string, kind: Kind = "success") => {
    const id = Date.now() + Math.random();
    setItems((list) => [...list.slice(-2), { id, text, kind }]);
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 4500);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="fixed bottom-20 lg:bottom-5 right-4 z-[70] space-y-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`pop max-w-xs rounded-lg border-l-4 bg-panel px-4 py-3 text-sm font-bold shadow-2xl ${t.kind === "error" ? "border-danger" : "border-gold"}`}>{t.text}</div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
