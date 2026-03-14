import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

export default function Diagnostics() {
  const { data: diagnostics, isLoading } = useQuery<DiagnosticResult[]>({
    queryKey: ["/api/diagnostics/recent"],
  });

  const categories = diagnostics
    ? [...new Set(diagnostics.map((d) => d.category))]
    : [];

  const failCount = diagnostics?.filter((d) => d.status === "fail").length || 0;
  const warnCount = diagnostics?.filter((d) => d.status === "warning").length || 0;
  const passCount = diagnostics?.filter((d) => d.status === "pass").length || 0;
  const total = (diagnostics?.length || 0);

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

        <div className="grid grid-cols-3 gap-4">
          <FadeIn delay={50}>
            <Card className="relative">
              <UpdateDot />
              <CardContent className="p-4 flex items-center gap-3">
                <div className="flex items-center justify-center w-10 h-10 rounded-md bg-emerald-500/10">
                  <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Passing</p>
                  {isLoading ? <div className="h-7 w-10 bg-muted animate-pulse rounded" /> : (
                    <p className="text-2xl font-bold tabular-nums" data-testid="text-pass-count">
                      <AnimatedNumber value={passCount} />
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </FadeIn>
          <FadeIn delay={100}>
            <Card className="relative">
              <UpdateDot />
              <CardContent className="p-4 flex items-center gap-3">
                <div className="flex items-center justify-center w-10 h-10 rounded-md bg-amber-500/10">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Warnings</p>
                  {isLoading ? <div className="h-7 w-10 bg-muted animate-pulse rounded" /> : (
                    <p className="text-2xl font-bold tabular-nums" data-testid="text-warn-count">
                      <AnimatedNumber value={warnCount} />
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </FadeIn>
          <FadeIn delay={150}>
            <Card className="relative">
              <UpdateDot />
              <CardContent className="p-4 flex items-center gap-3">
                <div className="flex items-center justify-center w-10 h-10 rounded-md bg-red-500/10">
                  <XCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Failures</p>
                  {isLoading ? <div className="h-7 w-10 bg-muted animate-pulse rounded" /> : (
                    <p className="text-2xl font-bold tabular-nums" data-testid="text-fail-count">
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
        ) : diagnostics && diagnostics.length > 0 ? (
          <Tabs defaultValue="all">
            <div className="overflow-x-auto -mx-1 px-1 pb-1 scrollbar-hide">
              <TabsList className="w-max" data-testid="tabs-diagnostics">
                <TabsTrigger value="all">All ({diagnostics.length})</TabsTrigger>
                {categories.map((cat) => (
                  <TabsTrigger key={cat} value={cat}>
                    {cat} ({diagnostics.filter((d) => d.category === cat).length})
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>

            <TabsContent value="all" className="mt-4 space-y-3">
              <StaggeredList staggerMs={50}>
                {diagnostics.map((diag) => {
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
            </TabsContent>

            {categories.map((cat) => (
              <TabsContent key={cat} value={cat} className="mt-4 space-y-3">
                {diagnostics
                  .filter((d) => d.category === cat)
                  .map((diag) => {
                    const Icon = categoryIcons[diag.category] || Activity;
                    return (
                      <Card key={diag.id}>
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
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
              </TabsContent>
            ))}
          </Tabs>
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
