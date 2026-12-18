import React from "react";
import type { LucideIcon } from "lucide-react";

type StatAccent =
  | "primary"
  | "gold"
  | "success"
  | "pending"
  | "danger"
  | "information";

const ACCENT_STYLES: Record<StatAccent, string> = {
  primary: "bg-primary/10 text-primary",
  gold: "bg-tertiary/25 text-[#7A5B00]",
  success: "bg-success/10 text-success",
  pending: "bg-pending/10 text-pending",
  danger: "bg-danger/10 text-danger",
  information: "bg-information/10 text-information",
};

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  icon: LucideIcon;
  trend?: string;
  trendIcon?: LucideIcon;
  variant?: "default" | "brand";
  /** Optional color accent for white cards; omitted cards keep the neutral look. */
  accent?: StatAccent;
  className?: string;
}

export default function StatCard({
  label,
  value,
  icon: Icon,
  trend,
  trendIcon: TrendIcon,
  variant = "default",
  accent,
  className = "",
}: StatCardProps) {
  const isBrand = variant === "brand";
  const accentStyle = accent ? ACCENT_STYLES[accent] : null;

  return (
    <div
      className={`stat-card flex min-w-0 flex-col gap-3 rounded-2xl p-5 ${
        isBrand
          ? "bg-primary text-white shadow-[0_8px_28px_-10px_rgba(1,56,168,0.45)]"
          : "border border-border bg-white text-primary-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-16px_rgba(15,23,42,0.10)]"
      } ${className}`}
    >
      <div className="flex min-w-0 items-center justify-between gap-3">
        <p
          className={`min-w-0 text-[11px] font-semibold uppercase tracking-wider ${
            isBrand ? "text-white/70" : "text-secondary-foreground"
          }`}
        >
          {label}
        </p>
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
            isBrand
              ? "bg-white/10 text-white"
              : accentStyle
                ? accentStyle
                : "bg-secondary text-primary-foreground"
          }`}
        >
          <Icon className="h-4 w-4" />
        </div>
      </div>

      <div
        className={`stat-card-value font-bold tracking-tight ${
          isBrand ? "text-white" : "text-primary-foreground"
        }`}
      >
        {value}
      </div>

      {trend && (
        <div
          className={`flex min-w-0 items-center gap-1.5 text-[11px] font-medium ${
            isBrand ? "text-white/75" : "text-secondary-foreground"
          }`}
        >
          {TrendIcon && <TrendIcon className="h-3.5 w-3.5" />}
          {trend}
        </div>
      )}
    </div>
  );
}
