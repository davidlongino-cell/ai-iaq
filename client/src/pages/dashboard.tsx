import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status-badge";
import { Link, useLocation } from "wouter";
import {
  ClipboardList,
  Gauge,
  FileText,
  Plus,
  ArrowRight,
  Thermometer,
  Droplets,
  Wind,
  TrendingUp,
  AlertTriangle,
} from "lucide-react";
import { AnimatedNumber, FadeIn, StaggeredList, PulseIndicator, SkeletonCard, FloatingActionButton, UpdateDot, useFeatureDot } from "@/components/ui-enhancements";

interface DashboardSummary {
  activeSessions: number;
  completedSessions: number;
  warnings: number;
  failures: number;
  recentSessions: {
    id: string;
    name: string;
    status: string;
    systemType: string;
    refrigerantType: string;
  }[];
  recentDiagnostics: {
    id: string;
    sessionId: string;
    parameter: string;
    category: string;
    value: number | null;
    unit: string | null;
    status: string;
  }[];
}

export default function Dashboard() {
  const [, navigate] = useLocation();
  const activeDot = useFeatureDot("dashboard-active");
  const completedDot = useFeatureDot("dashboard-completed");
  const warningsDot = useFeatureDot("dashboard-warnings");
  const failuresDot = useFeatureDot("dashboard-failures");
  const recentDot = useFeatureDot("dashboard-recent");
  const { data, isLoading, isError, error, refetch } = useQuery<DashboardSummary>({
    queryKey: ["/api/dashboard/summary"],
  });

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-7xl mx-auto space-y-6">
        <FadeIn>
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight" data-testid="text-page-title">Dashboard</h1>
              <p className="text-sm text-muted-foreground mt-1.5">
                HVAC system diagnostics overview
              </p>
            </div>
            <Link href="/sessions">
              <Button className="gradient-primary text-white border-0 shadow-md px-5" data-testid="button-new-session">
                <Plus className="w-4 h-4 mr-2" />
                New Test Session
              </Button>
            </Link>
          </div>
        </FadeIn>

        {isError && (
          <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-sm" data-testid="dashboard-error">
            <p className="font-medium text-destructive">Failed to load dashboard data</p>
            <p className="text-muted-foreground mt-1">{(error as Error)?.message || "Network error"}</p>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <FadeIn delay={50}>
            <Card className="hover-elevate cursor-pointer relative" onClick={() => { activeDot.markSeen(); navigate("/sessions?status=active"); }} data-testid="card-active-sessions">
              <UpdateDot show={activeDot.show} />
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-11 h-11 rounded-xl bg-primary/10 icon-3d">
                      <ClipboardList className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground font-medium">Active Sessions</p>
                      {isLoading ? (
                        <div className="h-7 w-12 mt-0.5 bg-muted animate-pulse rounded" />
                      ) : (
                        <div className="flex items-center gap-2">
                          <p className="text-2xl font-bold tabular-nums" data-testid="text-active-sessions">
                            <AnimatedNumber value={data?.activeSessions ?? 0} />
                          </p>
                          <PulseIndicator active={(data?.activeSessions ?? 0) > 0} color="primary" />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </FadeIn>

          <FadeIn delay={100}>
            <Card className="hover-elevate cursor-pointer relative" onClick={() => { completedDot.markSeen(); navigate("/sessions?status=completed"); }} data-testid="card-completed-sessions">
              <UpdateDot show={completedDot.show} />
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-11 h-11 rounded-xl bg-emerald-500/10 icon-3d">
                      <Gauge className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground font-medium">Completed</p>
                      {isLoading ? (
                        <div className="h-7 w-12 mt-0.5 bg-muted animate-pulse rounded" />
                      ) : (
                        <p className="text-2xl font-bold tabular-nums" data-testid="text-completed-sessions">
                          <AnimatedNumber value={data?.completedSessions ?? 0} />
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </FadeIn>

          <FadeIn delay={150}>
            <Card className="hover-elevate cursor-pointer relative" onClick={() => { warningsDot.markSeen(); navigate("/diagnostics?status=warning"); }} data-testid="card-warnings">
              <UpdateDot show={warningsDot.show} />
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-11 h-11 rounded-xl bg-amber-500/10 icon-3d">
                      <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground font-medium">Warnings</p>
                      {isLoading ? (
                        <div className="h-7 w-12 mt-0.5 bg-muted animate-pulse rounded" />
                      ) : (
                        <div className="flex items-center gap-2">
                          <p className="text-2xl font-bold tabular-nums" data-testid="text-warnings">
                            <AnimatedNumber value={data?.warnings ?? 0} />
                          </p>
                          <PulseIndicator active={(data?.warnings ?? 0) > 0} color="amber" />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </FadeIn>

          <FadeIn delay={200}>
            <Card className="hover-elevate cursor-pointer relative" onClick={() => { failuresDot.markSeen(); navigate("/diagnostics?status=fail"); }} data-testid="card-failures">
              <UpdateDot show={failuresDot.show} />
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-11 h-11 rounded-xl bg-red-500/10 icon-3d">
                      <FileText className="w-5 h-5 text-red-600 dark:text-red-400" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground font-medium">Failures</p>
                      {isLoading ? (
                        <div className="h-7 w-12 mt-0.5 bg-muted animate-pulse rounded" />
                      ) : (
                        <div className="flex items-center gap-2">
                          <p className="text-2xl font-bold tabular-nums" data-testid="text-failures">
                            <AnimatedNumber value={data?.failures ?? 0} />
                          </p>
                          <PulseIndicator active={(data?.failures ?? 0) > 0} color="red" />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </FadeIn>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <FadeIn delay={250}>
            <Card className="relative" onClick={() => recentDot.markSeen()}>
              <UpdateDot show={recentDot.show} />
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-1">
                  <CardTitle className="text-base">Recent Test Sessions</CardTitle>
                  <Link href="/sessions">
                    <Button variant="ghost" size="sm" data-testid="button-view-all-sessions">
                      View All
                      <ArrowRight className="w-3 h-3 ml-1" />
                    </Button>
                  </Link>
                </div>
              </CardHeader>
              <CardContent className="px-4 pb-4">
                {isLoading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <SkeletonCard key={i} lines={2} />
                    ))}
                  </div>
                ) : data?.recentSessions && data.recentSessions.length > 0 ? (
                  <div className="space-y-2">
                    <StaggeredList staggerMs={80}>
                      {data.recentSessions.map((session) => (
                        <div
                          key={session.id}
                          className="flex items-center justify-between gap-2 p-3 rounded-xl hover-elevate cursor-pointer bg-muted/40 inset-3d"
                          data-testid={`card-session-${session.id}`}
                          onClick={() => navigate(`/sessions/${session.id}`)}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-primary/10 shrink-0">
                              <Thermometer className="w-4 h-4 text-primary" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-medium truncate">{session.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {session.systemType} - {session.refrigerantType}
                              </p>
                            </div>
                          </div>
                          <StatusBadge
                            status={session.status === "active" ? "info" : session.status === "completed" ? "pass" : "warning"}
                            label={session.status}
                            size="sm"
                          />
                        </div>
                      ))}
                    </StaggeredList>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <ClipboardList className="w-10 h-10 text-muted-foreground/40 mb-3" />
                    <p className="text-sm text-muted-foreground">No test sessions yet</p>
                    <p className="text-xs text-muted-foreground/70 mt-1">
                      Create your first session to start diagnosing
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </FadeIn>

          <FadeIn delay={300}>
            <Card className="relative" onClick={() => recentDot.markSeen()}>
              <UpdateDot show={recentDot.show} />
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-1">
                  <CardTitle className="text-base">Recent Diagnostics</CardTitle>
                  <Link href="/diagnostics">
                    <Button variant="ghost" size="sm" data-testid="button-view-diagnostics">
                      View All
                      <ArrowRight className="w-3 h-3 ml-1" />
                    </Button>
                  </Link>
                </div>
              </CardHeader>
              <CardContent className="px-4 pb-4">
                {isLoading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <SkeletonCard key={i} lines={2} />
                    ))}
                  </div>
                ) : data?.recentDiagnostics && data.recentDiagnostics.length > 0 ? (
                  <div className="space-y-2">
                    <StaggeredList staggerMs={80}>
                      {data.recentDiagnostics.map((diag) => (
                        <div
                          key={diag.id}
                          className="flex items-center justify-between gap-2 p-3 rounded-xl hover-elevate cursor-pointer bg-muted/40 inset-3d"
                          data-testid={`card-diagnostic-${diag.id}`}
                          onClick={() => navigate(`/sessions/${diag.sessionId}`)}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{diag.parameter}</p>
                            <p className="text-xs text-muted-foreground truncate">
                              {diag.category} {diag.value != null ? `- ${diag.value} ${diag.unit || ""}` : ""}
                            </p>
                          </div>
                          <StatusBadge status={diag.status as any} size="sm" />
                        </div>
                      ))}
                    </StaggeredList>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <TrendingUp className="w-10 h-10 text-muted-foreground/40 mb-3" />
                    <p className="text-sm text-muted-foreground">No diagnostics yet</p>
                    <p className="text-xs text-muted-foreground/70 mt-1">
                      Add readings to see diagnostic results
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </FadeIn>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <FadeIn delay={350}>
            <Card className="hover-elevate cursor-pointer" onClick={() => navigate("/gauges")} data-testid="card-temperature">
              <CardContent className="p-5 flex items-center gap-4">
                <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-blue-500/10 icon-3d shrink-0">
                  <Thermometer className="w-6 h-6 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <p className="text-sm font-semibold">Temperature</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Suction, discharge, liquid, ambient readings
                  </p>
                </div>
              </CardContent>
            </Card>
          </FadeIn>

          <FadeIn delay={400}>
            <Card className="hover-elevate cursor-pointer" onClick={() => navigate("/gauges")} data-testid="card-refrigerant">
              <CardContent className="p-5 flex items-center gap-4">
                <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-violet-500/10 icon-3d shrink-0">
                  <Droplets className="w-6 h-6 text-violet-600 dark:text-violet-400" />
                </div>
                <div>
                  <p className="text-sm font-semibold">Refrigerant</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Superheat, subcooling, charge analysis
                  </p>
                </div>
              </CardContent>
            </Card>
          </FadeIn>

          <FadeIn delay={450}>
            <Card className="hover-elevate cursor-pointer" onClick={() => navigate("/readings")} data-testid="card-airflow">
              <CardContent className="p-5 flex items-center gap-4">
                <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-teal-500/10 icon-3d shrink-0">
                  <Wind className="w-6 h-6 text-teal-600 dark:text-teal-400" />
                </div>
                <div>
                  <p className="text-sm font-semibold">Airflow</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Static pressure, temp split, CFM
                  </p>
                </div>
              </CardContent>
            </Card>
          </FadeIn>
        </div>
      </div>

      <FloatingActionButton
        onClick={() => navigate("/sessions")}
        icon={<Plus className="w-5 h-5" />}
        label="New Session"
      />
    </div>
  );
}
