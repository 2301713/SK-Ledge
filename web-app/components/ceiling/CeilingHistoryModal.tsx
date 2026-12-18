"use client";

import { X } from "lucide-react";
import Modal from "@/components/ui/Modal";
import CeilingHistoryList from "@/components/ceiling/CeilingHistoryList";

export default function CeilingHistoryModal({
  barangay,
  onClose,
}: {
  barangay: string;
  onClose: () => void;
}) {
  return (
    <Modal
      onClose={onClose}
      labelledBy="ceiling-history-title"
      size="lg"
      zIndexClassName="z-[60]"
    >
      {(close) => (
        <>
          <div className="flex items-start justify-between gap-4 border-b border-border p-5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                Allocation ceiling
              </p>
              <h2
                id="ceiling-history-title"
                className="mt-1 text-lg font-black tracking-tight text-primary-foreground"
              >
                Ceiling history
              </h2>
              <p className="mt-0.5 text-xs text-secondary-foreground">
                {barangay}
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              className="rounded-xl p-2 text-secondary-foreground transition hover:bg-secondary"
              aria-label="Close ceiling history"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="px-5 py-2">
            <CeilingHistoryList barangay={barangay} />
          </div>
        </>
      )}
    </Modal>
  );
}
