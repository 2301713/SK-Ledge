"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import CeilingHistoryList from "@/components/ceiling/CeilingHistoryList";

export default function CeilingHistoryModal({
  barangay,
  onClose,
}: {
  barangay: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-primary-foreground/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Ceiling history for ${barangay}`}
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-border bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border p-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
              Allocation ceiling
            </p>
            <h2 className="mt-1 text-lg font-black tracking-tight text-primary-foreground">
              Ceiling history
            </h2>
            <p className="mt-0.5 text-xs text-secondary-foreground">
              {barangay}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-secondary-foreground transition hover:bg-secondary"
            aria-label="Close ceiling history"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-2">
          <CeilingHistoryList barangay={barangay} />
        </div>
      </div>
    </div>
  );
}
