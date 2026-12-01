import { Command, Search } from "lucide-react";

interface TopBarProps {
  // Retained so existing pages can keep passing the signed-in account; the
  // identity block was removed from the dashboard header.
  userName?: string;
  userEmail?: string;
  avatarUrl?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  hideSearch?: boolean;
  className?: string;
}

export default function TopBar({
  searchValue,
  onSearchChange,
  hideSearch = false,
  className = "",
}: TopBarProps) {
  if (hideSearch) return null;

  const hasSearch = typeof onSearchChange === "function";

  return (
    <div className={`flex items-center gap-4 ${className}`}>
      <div className="relative w-full max-w-md flex-1">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary-foreground" />
        <input
          value={searchValue}
          onChange={(e) => onSearchChange?.(e.target.value)}
          readOnly={!hasSearch}
          placeholder="Search users..."
          className="w-full rounded-2xl border border-border bg-white py-2.5 pl-11 pr-16 text-sm text-primary-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition placeholder:text-secondary-foreground focus:border-primary focus:ring-2 focus:ring-primary/10"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-lg bg-secondary px-1.5 py-0.5 text-[10px] font-semibold text-secondary-foreground">
          <Command className="h-2.5 w-2.5" />
          F
        </span>
      </div>
    </div>
  );
}
