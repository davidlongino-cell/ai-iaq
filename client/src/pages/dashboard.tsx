import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "wouter";
import {
  ClipboardList,
  Gauge,
  FileText,
  Plus,
  ArrowRight,
  Thermometer,
  Droplets,
  Wind,
  Zap,
  TrendingUp,
  AlertTriangle,
} from "lucide-react";
import type { TestSession, DiagnosticResult, Report } from "@shared/schema";

export default function Dashboard() {
  const { data: sessions, isLoading: loadingSessions } = useQuery<TestSession[]>({
    queryKey: ["/api/sessions"],
  });

  const { data: recentDiagnostics, isLoading: loadingDiagnostics } = useQuery<DiagnosticResult[]>({
    queryKey: ["/api/diagnostics/recent"],
  });

  const { data: reports, isLoading: loadingReports } = useQuery<Report[]>({
    queryKey: ["/api/reports"],
  });

  const activeSessions = sessions?.filter((s) => s.status === "active") || [];
  const completedSessions = sessions?.filter((s) => s.status === "completed") || [];
  const failCount = recentDiagnostics?.filter((d) => d.status === "fail").length || 0;
  const warningCount = recentDiagnostics?.filter((d) => d.status === "warning").length || 0;

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-7xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold tracking-tight" data-testid="text-page-title">Dashboard</h1>
            <p className="text-sm text-muted-foreground mt-1">
              HVAC system diagnostics overview
            </p>
          </div>
          <Link href="/sessions">
            <Button data-testid="button-new-session">
              <Plus className="w-4 h-4 mr-2" />
              New Test Session
            </Button>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Link href="/sessions">
            <Card className="hover-elevate cursor-pointer">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-10 h-10 rounded-md bg-primary/10">
                      <ClipboardList className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground font-medium">Active Sessions</p>
                      {loadingSessions ? (
                        <Skeleton className="h-7 w-12 mt-0.5" />
                      ) : (
                        <p className="text-2xl font-bold tabular-nums" data-testid="text-active-sessions">
                          {activeSessions.length}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/sessions">
            <Card className="hover-elevate cursor-pointer">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-10 h-10 rounded-md bg-emerald-500/10">
                      <Gauge className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground font-medium">Completed</p>
                      {loadingSessions ? (
                        <Skeleton className="h-7 w-12 mt-0.5" />
                      ) : (
                        <p className="text-2xl font-bold tabular-nums" data-testid="text-completed-sessions">
                          {completedSessions.length}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/diagnostics">
            <Card className="hover-elevate cursor-pointer">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-10 h-10 rounded-md bg-amber-500/10">
                      <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground font-medium">Warnings</p>
                      {loadingDiagnostics ? (
                        <Skeleton className="h-7 w-12 mt-0.5" />
                      ) : (
                        <p className="text-2xl font-bold tabular-nums" data-testid="text-warnings">
                          {warningCount}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>

          <Link href="/diagnostics">
            <Card className="hover-elevate cursor-pointer">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-10 h-10 rounded-md bg-red-500/10">
                      <FileText className="w-5 h-5 text-red-600 dark:text-red-400" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground font-medium">Failures</p>
                      {loadingDiagnostics ? (
                        <Skeleton className="h-7 w-12 mt-0.5" />
                      ) : (
                        <p className="text-2xl font-bold tabular-nums" data-testid="text-failures">
                          {failCount}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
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
              {loadingSessions ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-16 w-full" />
                  ))}
                </div>
              ) : sessions && sessions.length > 0 ? (
                <div className="space-y-2">
                  {sessions.slice(0, 5).map((session) => (
                    <Link
                      key={session.id}
                      href={`/sessions/${session.id}`}
                    >
                      <div
                        className="flex items-center justify-between gap-2 p-3 rounded-md hover-elevate cursor-pointer bg-muted/30"
                        data-testid={`card-session-${session.id}`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex items-center justify-center w-8 h-8 rounded-md bg-primary/10 shrink-0">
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
                    </Link>
                  ))}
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

          <Card>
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
              {loadingDiagnostics ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-14 w-full" />
                  ))}
                </div>
              ) : recentDiagnostics && recentDiagnostics.length > 0 ? (
                <div className="space-y-2">
                  {recentDiagnostics.slice(0, 6).map((diag) => (
                    <div
                      key={diag.id}
                      className="flex items-center justify-between gap-2 p-3 rounded-md bg-muted/30"
                      data-testid={`card-diagnostic-${diag.id}`}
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
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Link href="/gauges">
            <Card className="hover-elevate cursor-pointer">
              <CardContent className="p-5 flex items-center gap-4">
                <div className="flex items-center justify-center w-12 h-12 rounded-md bg-blue-500/10 shrink-0">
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
          </Link>

          <Link href="/gauges">
            <Card className="hover-elevate cursor-pointer">
              <CardContent className="p-5 flex items-center gap-4">
                <div className="flex items-center justify-center w-12 h-12 rounded-md bg-violet-500/10 shrink-0">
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
          </Link>

          <Link href="/readings">
            <Card className="hover-elevate cursor-pointer">
              <CardContent className="p-5 flex items-center gap-4">
                <div className="flex items-center justify-center w-12 h-12 rounded-md bg-teal-500/10 shrink-0">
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
          </Link>
        </div>
      </div>
    </div>
  );
}
