import { Badge } from "@/components/ui/badge";
import { CheckCircle, AlertTriangle, XCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

interface StatusBadgeProps {
  status: "pass" | "warning" | "fail" | "info";
  label?: string;
  size?: "sm" | "default";
}

const statusConfig = {
  pass: {
    icon: CheckCircle,
    label: "Pass",
    className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  },
  warning: {
    icon: AlertTriangle,
    label: "Warning",
    className: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25",
  },
  fail: {
    icon: XCircle,
    label: "Fail",
    className: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/25",
  },
  info: {
    icon: Info,
    label: "Info",
    className: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/25",
  },
};

export function StatusBadge({ status, label, size = "default" }: StatusBadgeProps) {
  const config = statusConfig[status] || statusConfig.info;
  const Icon = config.icon;

  return (
    <Badge
      variant="outline"
      className={cn(
        config.className,
        "no-default-active-elevate no-default-hover-elevate rounded-lg font-semibold",
        size === "sm" && "text-[10px] px-1.5 py-0"
      )}
      data-testid={`badge-status-${status}`}
    >
      <Icon className={cn("mr-1", size === "sm" ? "w-2.5 h-2.5" : "w-3 h-3")} />
      {label || config.label}
    </Badge>
  );
}
