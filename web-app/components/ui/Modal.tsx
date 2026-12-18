"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

const SIZE_CLASSES = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-xl",
  xl: "max-w-2xl",
  "2xl": "max-w-3xl",
  "3xl": "max-w-4xl",
  "4xl": "max-w-5xl",
} as const;

export type ModalSize = keyof typeof SIZE_CLASSES;

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function getFocusable(panel: HTMLElement | null): HTMLElement[] {
  if (!panel) return [];
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-hidden") !== "true",
  );
}

/**
 * Shared web dialog shell.
 *
 * Handles portal rendering, focus entry/trapping/restoration, Escape and
 * backdrop dismissal, body scroll lock, responsive max-height with internal
 * scrolling, and reduced-motion-aware enter/exit transitions. Consumers keep
 * their own content and actions.
 */
export default function Modal({
  open = true,
  onClose,
  labelledBy,
  label,
  children,
  size = "lg",
  zIndexClassName = "z-50",
  panelClassName = "",
  dismissible = true,
  closeOnBackdrop = true,
}: {
  /** Controls visibility when the parent keeps the modal mounted. */
  open?: boolean;
  onClose: () => void;
  labelledBy?: string;
  label?: string;
  children: ReactNode | ((requestClose: () => void) => ReactNode);
  size?: ModalSize;
  zIndexClassName?: string;
  panelClassName?: string;
  /** Set false while an irreversible action is busy. */
  dismissible?: boolean;
  closeOnBackdrop?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const [closedInternally, setClosedInternally] = useState(false);
  const [pendingClose, setPendingClose] = useState(false);
  const requestCloseRef = useRef<() => void>(() => {});
  const panelRef = useRef<HTMLDivElement>(null);

  const shown = open && !closedInternally;

  useEffect(() => {
    if (!open) return;
    // Reopening an always-mounted dialog starts a fresh presence cycle.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setClosedInternally(false);
    setPendingClose(false);
  }, [open]);

  const requestClose = useCallback(() => {
    if (!dismissible || closedInternally || !open) return;
    setPendingClose(true);
    setClosedInternally(true);
  }, [closedInternally, dismissible, open]);

  useEffect(() => {
    requestCloseRef.current = requestClose;
  }, [requestClose]);

  const handleExitComplete = useCallback(() => {
    if (!pendingClose) return;
    setPendingClose(false);
    onClose();
  }, [onClose, pendingClose]);

  useEffect(() => {
    if (!open) return;

    const panel = panelRef.current;
    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    if (panel && !panel.contains(document.activeElement)) {
      panel.focus({ preventScroll: true });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestCloseRef.current();
        return;
      }

      if (event.key !== "Tab") return;
      const focusable = getFocusable(panelRef.current);
      if (focusable.length === 0) {
        event.preventDefault();
        panelRef.current?.focus({ preventScroll: true });
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && (active === first || !panelRef.current?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panelRef.current?.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousActive?.isConnected) {
        previousActive.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (typeof document === "undefined") return null;

  const duration = reduceMotion ? 0 : 0.18;

  return createPortal(
    <AnimatePresence onExitComplete={handleExitComplete}>
      {shown ? (
        <motion.div
          key="modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.15 }}
          className={`fixed inset-0 ${zIndexClassName} flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm sm:p-4`}
          style={{
            paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
            paddingTop: "max(0.75rem, env(safe-area-inset-top))",
          }}
          onMouseDown={(event) => {
            if (closeOnBackdrop && event.target === event.currentTarget) {
              requestClose();
            }
          }}
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            aria-label={label}
            tabIndex={-1}
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 10, scale: 0.985 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 6, scale: 0.985 }
            }
            transition={{ duration, ease: [0.22, 1, 0.36, 1] }}
            className={[
              "modal-scrollbar relative flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-y-auto overscroll-contain rounded-3xl border border-border bg-white shadow-2xl outline-none sm:max-h-[calc(100dvh-2rem)]",
              SIZE_CLASSES[size],
              panelClassName,
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {typeof children === "function"
              ? children(requestClose)
              : children}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
