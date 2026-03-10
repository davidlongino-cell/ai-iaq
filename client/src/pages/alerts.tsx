import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { PredictiveAlert } from "@shared/schema";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
  Info,
  Thermometer,
  Wind,
  Zap,
  Snowflake,
  Droplets,
  Gauge,
  CheckCircle,
  Clock,
  ArrowDownUp,
  Flame,
  Shield,
} from "lucide-react";

type Severity = "critical" | "high" | "medium" | "low";
type Category = "sensor" | "airflow" | "electric_heat" | "cooling" | "humidity" | "refrigeration" | "heating" | "safety";
type SortMode = "severity" | "time";

const severityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

const severityConfig: Record<string, { icon: typeof ShieldAlert; className: string; label: string }> = {
  critical: {
    icon: ShieldAlert,
    className: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
    label: "Critical",
  },
  high: {
    icon: AlertTriangle,
    className: "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20",
    label: "High",
  },
  medium: {
    icon: Info,
    className: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    label: "Medium",
  },
  low: {
    icon: Info,
    className: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    label: "Low",
  },
};

const categoryIcons: Record<string, typeof Thermometer> = {
  sensor: Thermometer,
  airflow: Wind,
  electric_heat: Zap,
  cooling: Snowflake,
  humidity: Droplets,
  refrigeration: Gauge,
  heating: Flame,
  safety: Shield,
};

const categoryLabels: Record<string, string> = {
  sensor: "Sensor",
  airflow: "Airflow",
  electric_heat: "Electric Heat",
  cooling: "Cooling",
  humidity: "Humidity",
  refrigeration: "Refrigeration",
  heating: "Heating",
  safety: "Safety",
};

export default function Alerts() {
  const { toast } = useToast();
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [sortMode, setSortMode] = useState<SortMode>("severity");

  const { data: alerts, isLoading: alertsLoading } = useQuery<PredictiveAlert[]>({
    queryKey: ["/api/predictive/alerts"],
  });

  const { data: summary, isLoading: summaryLoading } = useQuery<{
    critical: number;
    high: number;
    medium: number;
    low: number;
    total: number;
  }>({
    queryKey: ["/api/predictive/alerts/summary"],
  });

  const resolveMutation = useMutation({
    mutationFn: async (alertId: string) => {
      await apiRequest("PATCH", `/api/predictive/alerts/${alertId}/resolve`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/predictive/alerts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/predictive/alerts/summary"] });
      toast({ title: "Alert resolved" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to resolve alert", description: err.message, variant: "destructive" });
    },
  });

  const activeAlerts = (alerts || []).filter((a) => a.resolved === "false");

  const filteredAlerts = activeAlerts
    .filter((a) => severityFilter === "all" || a.severity === severityFilter)
    .filter((a) => categoryFilter === "all" || a.category === categoryFilter)
    .sort((a, b) => {
      if (sortMode === "severity") {
        const diff = (severityOrder[a.severity] ?? 4) - (severityOrder[b.severity] ?? 4);
        if (diff !== 0) return diff;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  return (
    <div className="p-4 space-y-4" data-testid="page-alerts">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-xl font-semibold" data-testid="text-alerts-title">Predictive Alerts</h1>
      </div>

      {summaryLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-16 rounded-md" />
          ))}
        </div>
      ) : summary ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="section-alert-summary">
          <SummaryCard severity="critical" count={summary.critical} />
          <SummaryCard severity="high" count={summary.high} />
          <SummaryCard severity="medium" count={summary.medium} />
          <SummaryCard severity="low" count={summary.low} />
        </div>
      ) : null}

      <div className="flex items-center gap-2 flex-wrap">
        <Select value={severityFilter} onValueChange={setSeverityFilter}>
          <SelectTrigger className="w-36" data-testid="select-severity-filter">
            <SelectValue placeholder="Severity" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Severities</SelectItem>
            <SelectItem value="critical">Critical</SelectItem>
            <SelectItem value="high">High</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="low">Low</SelectItem>
          </SelectContent>
        </Select>

        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-40" data-testid="select-category-filter">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            <SelectItem value="sensor">Sensor</SelectItem>
            <SelectItem value="airflow">Airflow</SelectItem>
            <SelectItem value="electric_heat">Electric Heat</SelectItem>
            <SelectItem value="cooling">Cooling</SelectItem>
            <SelectItem value="heating">Heating</SelectItem>
            <SelectItem value="humidity">Humidity</SelectItem>
            <SelectItem value="refrigeration">Refrigeration</SelectItem>
            <SelectItem value="safety">Safety</SelectItem>
          </SelectContent>
        </Select>

        <Button
          variant="outline"
          size="default"
          onClick={() => setSortMode(sortMode === "severity" ? "time" : "severity")}
          data-testid="button-toggle-sort"
        >
          <ArrowDownUp className="w-4 h-4 mr-2" />
          {sortMode === "severity" ? "By Severity" : "By Time"}
        </Button>
      </div>

      {alertsLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 rounded-md" />
          ))}
        </div>
      ) : filteredAlerts.length === 0 ? (
        <Card className="p-8">
          <div className="text-center">
            <ShieldCheck className="w-10 h-10 mx-auto mb-2 text-emerald-500" />
            <p className="text-sm text-muted-foreground" data-testid="text-no-alerts">
              No active alerts matching your filters
            </p>
          </div>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredAlerts.map((alert) => (
            <AlertCard
              key={alert.id}
              alert={alert}
              onResolve={() => resolveMutation.mutate(alert.id)}
              isResolving={resolveMutation.isPending}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function SummaryCard({ severity, count }: { severity: Severity; count: number }) {
  const config = severityConfig[severity];
  const Icon = config.icon;
  return (
    <Card className="p-3 flex items-center gap-3" data-testid={`card-summary-${severity}`}>
      <div className={`flex items-center justify-center w-8 h-8 rounded-md ${config.className}`}>
        <Icon className="w-4 h-4" />
      </div>
      <div>
        <p className="text-xl font-semibold leading-none" data-testid={`text-count-${severity}`}>{count}</p>
        <p className="text-xs text-muted-foreground">{config.label}</p>
      </div>
    </Card>
  );
}

function AlertCard({
  alert,
  onResolve,
  isResolving,
}: {
  alert: PredictiveAlert;
  onResolve: () => void;
  isResolving: boolean;
}) {
  const sevConfig = severityConfig[alert.severity] || severityConfig.low;
  const SevIcon = sevConfig.icon;
  const CatIcon = categoryIcons[alert.category] || Thermometer;
  const catLabel = categoryLabels[alert.category] || alert.category;
  const timeAgo = formatTimeAgo(new Date(alert.createdAt));

  return (
    <Card className="p-4 space-y-2" data-testid={`card-alert-${alert.id}`}>
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge
            variant="outline"
            className={`${sevConfig.className} no-default-active-elevate no-default-hover-elevate`}
            data-testid={`badge-severity-${alert.id}`}
          >
            <SevIcon className="w-3 h-3 mr-1" />
            {sevConfig.label}
          </Badge>
          <Badge
            variant="outline"
            className="no-default-active-elevate no-default-hover-elevate"
            data-testid={`badge-category-${alert.id}`}
          >
            <CatIcon className="w-3 h-3 mr-1" />
            {catLabel}
          </Badge>
          <span className="text-xs text-muted-foreground flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {timeAgo}
          </span>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onResolve}
          disabled={isResolving}
          data-testid={`button-resolve-${alert.id}`}
        >
          <CheckCircle className="w-3.5 h-3.5 mr-1" />
          Resolve
        </Button>
      </div>
      <div>
        <h3 className="text-sm font-medium" data-testid={`text-alert-title-${alert.id}`}>{alert.title}</h3>
        <p className="text-sm text-muted-foreground mt-0.5" data-testid={`text-alert-message-${alert.id}`}>{alert.message}</p>
      </div>
      {alert.recommendedAction && (
        <p className="text-xs text-muted-foreground" data-testid={`text-action-${alert.id}`}>
          <span className="font-medium">Action:</span> {alert.recommendedAction}
        </p>
      )}
    </Card>
  );
}

function formatTimeAgo(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}
