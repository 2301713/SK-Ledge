import React from "react";

interface PageHeaderBadge {
  label: string;
  value: string;
  icon?: React.ReactNode;
}

interface PageHeaderProps {
  eyebrow?: React.ReactNode;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  className?: string;
  /** "hero" renders the dark navy overview banner used on role dashboards. */
  variant?: "default" | "hero";
  badge?: PageHeaderBadge;
}

export default function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  className = "",
  variant = "default",
  badge,
}: PageHeaderProps) {
  if (variant === "hero") {
    return (
      <section
        className={`relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#012B80] via-primary to-[#0B48BE] p-5 text-white shadow-[0_18px_45px_-25px_rgba(1,56,168,0.8)] sm:p-6 ${className}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-tertiary/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 right-1/3 h-48 w-48 rounded-full bg-white/10 blur-3xl"
        />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            {eyebrow && (
              <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white/90">
                <span className="h-1.5 w-1.5 rounded-full bg-tertiary" />
                {eyebrow}
              </p>
            )}
            <h1 className="mt-3 text-2xl font-black tracking-tight sm:text-3xl">
              {title}
            </h1>
            {subtitle && (
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/75">
                {subtitle}
              </p>
            )}
          </div>
          {badge && (
            <div className="flex items-center gap-3 self-start rounded-xl border border-white/15 bg-white/10 p-2.5 pr-4 backdrop-blur-sm lg:self-auto">
              {badge.icon && (
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-tertiary text-primary shadow-[0_6px_18px_-8px_rgba(251,210,25,0.8)]">
                  {badge.icon}
                </div>
              )}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-tertiary">
                  {badge.label}
                </p>
                <p className="text-sm font-bold text-white">{badge.value}</p>
              </div>
            </div>
          )}
          {actions && (
            <div className="flex flex-wrap items-center gap-3">{actions}</div>
          )}
        </div>
      </section>
    );
  }

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-primary/10 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-20px_rgba(1,56,168,0.25)] sm:p-5 ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-tertiary/15 blur-3xl"
      />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          {eyebrow && (
            <p className="inline-flex items-center gap-2 rounded-full border border-primary/10 bg-primary/5 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-tertiary" />
              {eyebrow}
            </p>
          )}
          <h1 className="mt-2.5 text-2xl font-black tracking-tight text-primary-foreground lg:text-3xl">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-1.5 max-w-3xl text-sm text-secondary-foreground">
              {subtitle}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-3">{actions}</div>
        )}
      </div>
    </div>
  );
}
