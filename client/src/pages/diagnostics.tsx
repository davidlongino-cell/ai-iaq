import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { Activity, Thermometer, Wind, Zap, Gauge, AlertTriangle, CheckCircle, XCircle } from "lucide-react";
import type { DiagnosticResult } from "@shared/schema";
import { AnimatedNumber, FadeIn, StaggeredList, SkeletonCard, UpdateDot } from "@/components/ui-enhancements";

const categoryIcons: Record<string, any> = {
  "Refrigerant Charge": Thermometer,
  "Compressor": Gauge,
  "Air Distribution": Wind,
  "Electrical System": Zap,
  "Environment": Activity,
};

type StatusFilter = "all" | "pass" | "warning" | "fail";

export default function Diagnostics() {
  const urlParams = new URLSearchParams(window.location.search);
  const initialFilter = urlParams.get("status") as StatusFilter | null;
  const [filter, setFilter] = useState<StatusFilter>(initialFilter && ["pass", "warning", "fail"].includes(initialFilter) ? initialFilter : "all");
  const { data: diagnostics, isLoading } = useQuery<DiagnosticResult[]>({
    queryKey: ["/api/diagnostics/recent"],
  });

  const failCount = diagnostics?.filter((d) => d.status === "fail").length || 0;
  const warnCount = diagnostics?.filter((d) => d.status === "warning").length || 0;
  const passCount = diagnostics?.filter((d) => d.status === "pass").length || 0;
  const total = diagnostics?.length || 0;

  const filtered = diagnostics?.filter((d) => {
    if (filter === "all") return true;
    return d.status === filter;
  }) || [];

  const filterLabel = filter === "all" ? "All" : filter === "pass" ? "Passing" : filter === "warning" ? "Warnings" : "Failures";

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-5xl mx-auto space-y-6">
        <FadeIn>
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight" data-testid="text-diagnostics-title">
              Diagnostics
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              System diagnostic results across all sessions
            </p>
          </div>
        </FadeIn>

        <div className="grid grid-cols-3 gap-3">
          <FadeIn delay={50}>
            <Card
              className={`relative cursor-pointer transition-all ${filter === "pass" ? "ring-2 ring-emerald-500 shadow-lg" : "hover:shadow-md"}`}
              onClick={() => setFilter(filter === "pass" ? "all" : "pass")}
              data-testid="card-filter-pass"
            >
              <UpdateDot />
              <CardContent className="p-3 flex items-center gap-2.5">
                <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-emerald-500/10">
                  <CheckCircle className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Passing</p>
                  {isLoading ? <div className="h-6 w-8 bg-muted animate-pulse rounded" /> : (
                    <p className="text-xl font-bold tabular-nums leading-tight" data-testid="text-pass-count">
                      <AnimatedNumber value={passCount} />
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </FadeIn>
          <FadeIn delay={100}>
            <Card
              className={`relative cursor-pointer transition-all ${filter === "warning" ? "ring-2 ring-amber-500 shadow-lg" : "hover:shadow-md"}`}
              onClick={() => setFilter(filter === "warning" ? "all" : "warning")}
              data-testid="card-filter-warn"
            >
              <UpdateDot />
              <CardContent className="p-3 flex items-center gap-2.5">
                <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-amber-500/10">
                  <AlertTriangle className="w-4.5 h-4.5 text-amber-600 dark:text-amber-400" />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Warnings</p>
                  {isLoading ? <div className="h-6 w-8 bg-muted animate-pulse rounded" /> : (
                    <p className="text-xl font-bold tabular-nums leading-tight" data-testid="text-warn-count">
                      <AnimatedNumber value={warnCount} />
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </FadeIn>
          <FadeIn delay={150}>
            <Card
              className={`relative cursor-pointer transition-all ${filter === "fail" ? "ring-2 ring-red-500 shadow-lg" : "hover:shadow-md"}`}
              onClick={() => setFilter(filter === "fail" ? "all" : "fail")}
              data-testid="card-filter-fail"
            >
              <UpdateDot />
              <CardContent className="p-3 flex items-center gap-2.5">
                <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-red-500/10">
                  <XCircle className="w-4.5 h-4.5 text-red-600 dark:text-red-400" />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Failures</p>
                  {isLoading ? <div className="h-6 w-8 bg-muted animate-pulse rounded" /> : (
                    <p className="text-xl font-bold tabular-nums leading-tight" data-testid="text-fail-count">
                      <AnimatedNumber value={failCount} />
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </FadeIn>
        </div>

        {!isLoading && total > 0 && (
          <FadeIn delay={200}>
            <Card className="relative">
              <UpdateDot />
              <CardContent className="p-4">
                <div className="flex gap-1 h-3 rounded-full overflow-hidden bg-muted">
                  {passCount > 0 && (
                    <div className="bg-emerald-500 transition-all duration-700 rounded-l-full" style={{ width: `${(passCount / total) * 100}%` }} />
                  )}
                  {warnCount > 0 && (
                    <div className="bg-amber-500 transition-all duration-700" style={{ width: `${(warnCount / total) * 100}%` }} />
                  )}
                  {failCount > 0 && (
                    <div className="bg-red-500 transition-all duration-700 rounded-r-full" style={{ width: `${(failCount / total) * 100}%` }} />
                  )}
                </div>
                <div className="flex items-center gap-4 text-[11px] mt-2">
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">{Math.round((passCount / total) * 100)}% pass</span>
                  <span className="text-amber-600 dark:text-amber-400 font-medium">{Math.round((warnCount / total) * 100)}% warn</span>
                  <span className="text-red-600 dark:text-red-400 font-medium">{Math.round((failCount / total) * 100)}% fail</span>
                </div>
              </CardContent>
            </Card>
          </FadeIn>
        )}

        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => <SkeletonCard key={i} lines={3} />)}
          </div>
        ) : filtered.length > 0 ? (
          <div>
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-muted-foreground">
                {filterLabel} ({filtered.length})
              </p>
              {filter !== "all" && (
                <button
                  onClick={() => setFilter("all")}
                  className="text-xs text-primary font-medium hover:underline"
                  data-testid="button-clear-filter"
                >
                  Show All
                </button>
              )}
            </div>
            <div className="space-y-3">
              <StaggeredList staggerMs={50}>
                {filtered.map((diag) => {
                  const Icon = categoryIcons[diag.category] || Activity;
                  return (
                    <Card key={diag.id} data-testid={`card-diag-${diag.id}`}>
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="flex items-center justify-center w-8 h-8 rounded-md bg-primary/10 shrink-0 mt-0.5">
                              <Icon className="w-4 h-4 text-primary" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-sm font-semibold">{diag.parameter}</p>
                                <StatusBadge status={diag.status as any} size="sm" />
                              </div>
                              <p className="text-xs text-muted-foreground mt-0.5">{diag.category}</p>
                              {diag.message && (
                                <p className="text-sm text-muted-foreground mt-1.5">{diag.message}</p>
                              )}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            {diag.value != null && (
                              <p className="text-lg font-bold tabular-nums">
                                {diag.value}
                                <span className="text-xs text-muted-foreground ml-1">{diag.unit}</span>
                              </p>
                            )}
                            {(diag.targetMin != null || diag.targetMax != null) && (
                              <p className="text-[10px] text-muted-foreground mt-0.5">
                                Target: {diag.targetMin ?? "--"} - {diag.targetMax ?? "--"}
                              </p>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </StaggeredList>
            </div>
          </div>
        ) : diagnostics && diagnostics.length > 0 ? (
          <FadeIn>
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <p className="text-sm text-muted-foreground">No {filterLabel.toLowerCase()} diagnostics</p>
                <button
                  onClick={() => setFilter("all")}
                  className="text-xs text-primary font-medium hover:underline mt-2"
                  data-testid="button-show-all"
                >
                  Show All
                </button>
              </CardContent>
            </Card>
          </FadeIn>
        ) : (
          <FadeIn>
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16">
                <Activity className="w-12 h-12 text-muted-foreground/30 mb-4" />
                <p className="text-lg font-medium text-muted-foreground">No diagnostics yet</p>
                <p className="text-sm text-muted-foreground/70 mt-1">
                  Add readings to a test session to generate diagnostics
                </p>
              </CardContent>
            </Card>
          </FadeIn>
        )}
      </div>
    </div>
  );
}
