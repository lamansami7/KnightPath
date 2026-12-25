"use client";

import { useId, type ReactNode } from "react";
import { useDialogFocus } from "./useDialogFocus";

export default function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const ref = useDialogFocus<HTMLDivElement>(true, onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 fade-in" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="panel p-5 w-full max-w-sm max-h-[90vh] overflow-y-auto pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center gap-3 mb-4">
          <h2 id={titleId} className="font-extrabold text-lg">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="min-w-10 min-h-10 -m-2 inline-flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-panel2">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
