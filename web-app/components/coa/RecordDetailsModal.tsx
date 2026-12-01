"use client";

import { useEffect } from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";

export interface DetailRow {
  label: string;
  value: ReactNode;
}

export default function RecordDetailsModal({
  eyebrow,
  title,
  subtitle,
  rows,
  actions,
  onClose,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  rows: DetailRow[];
  actions?: ReactNode;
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
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-border bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border p-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
              {eyebrow}
            </p>
            <h2 className="mt-1 text-lg font-black tracking-tight text-primary-foreground">
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-secondary-foreground">
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-secondary-foreground transition hover:bg-secondary"
            aria-label="Close details"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <dl className="divide-y divide-border px-5">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex flex-col gap-1 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
            >
              <dt className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                {row.label}
              </dt>
              <dd className="min-w-0 text-sm font-medium text-primary-foreground sm:max-w-[65%] sm:text-right">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>

        {actions ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border p-5">
            {actions}
          </div>
        ) : null}
      </div>
    </div>
  );
}
