import { cn } from "@/lib/utils";

interface GaugeDisplayProps {
  value: number | null | undefined;
  unit: string;
  label: string;
  min?: number;
  max?: number;
  targetMin?: number;
  targetMax?: number;
  status?: "pass" | "warning" | "fail" | "info";
  size?: "sm" | "md" | "lg";
}

export function GaugeDisplay({
  value,
  unit,
  label,
  status = "info",
  size = "md",
}: GaugeDisplayProps) {
  const statusColors = {
    pass: "text-emerald-600 dark:text-emerald-400",
    warning: "text-amber-600 dark:text-amber-400",
    fail: "text-red-600 dark:text-red-400",
    info: "text-foreground",
  };

  const statusBgColors = {
    pass: "bg-emerald-500/5 dark:bg-emerald-500/10",
    warning: "bg-amber-500/5 dark:bg-amber-500/10",
    fail: "bg-red-500/5 dark:bg-red-500/10",
    info: "bg-muted/50",
  };

  const statusRingColors = {
    pass: "ring-emerald-500/30 shadow-emerald-500/10",
    warning: "ring-amber-500/30 shadow-amber-500/10",
    fail: "ring-red-500/30 shadow-red-500/10",
    info: "ring-border shadow-transparent",
  };

  const sizes = {
    sm: { wrapper: "w-20 h-20", value: "text-lg", unit: "text-[9px]", label: "text-[9px]" },
    md: { wrapper: "w-28 h-28", value: "text-2xl", unit: "text-[10px]", label: "text-[10px]" },
    lg: { wrapper: "w-36 h-36", value: "text-3xl", unit: "text-xs", label: "text-xs" },
  };

  const s = sizes[size];

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className={cn(
          s.wrapper,
          "rounded-full flex flex-col items-center justify-center",
          "ring-2 shadow-md transition-all duration-300",
          statusBgColors[status],
          statusRingColors[status]
        )}
        data-testid={`gauge-${label.toLowerCase().replace(/\s+/g, '-')}`}
      >
        <span className={cn("font-bold tabular-nums tracking-tight", s.value, statusColors[status])}>
          {value != null ? value.toFixed(1) : "--"}
        </span>
        <span className={cn("text-muted-foreground font-medium", s.unit)}>{unit}</span>
      </div>
      <span className={cn("text-muted-foreground font-semibold text-center max-w-[8rem]", s.label)}>
        {label}
      </span>
    </div>
  );
}
