"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

type Kind = "success" | "error";
type ToastItem = { id: number; text: string; kind: Kind };
const Ctx = createContext<(text: string, kind?: Kind) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const push = useCallback((text: string, kind: Kind = "success") => {
    const id = Date.now() + Math.random();
    setItems((list) => [...list.slice(-2), { id, text, kind }]);
    timers.current.push(setTimeout(() => dismiss(id), 4500));
  }, [dismiss]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="fixed bottom-20 lg:bottom-5 left-4 right-4 sm:left-auto sm:right-4 z-[70] space-y-2 pointer-events-none" aria-live="polite" aria-atomic="false">
        {items.map((t) => (
          <div key={t.id} role={t.kind === "error" ? "alert" : "status"} className={`pop pointer-events-auto max-w-sm rounded-lg border-l-4 bg-panel px-4 py-3 text-sm font-bold shadow-2xl ${t.kind === "error" ? "border-danger" : "border-success"}`}>
            <div className="flex items-start gap-2"><span className="flex-1 break-words">{t.text}</span><button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss notification" className="min-w-8 min-h-8 -m-1 inline-flex shrink-0 items-center justify-center rounded text-muted hover:text-ink">✕</button></div>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
