import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocation } from "wouter";
import { FileText, ArrowRight, CheckCircle, AlertTriangle, XCircle, ListFilter } from "lucide-react";
import type { Report } from "@shared/schema";
import { FadeIn, StaggeredList } from "@/components/ui-enhancements";

type StatusFilter = "all" | "pass" | "warning" | "fail";

export default function Reports() {
  const [, navigate] = useLocation();
  const [filter, setFilter] = useState<StatusFilter>("all");
  const { data: reports, isLoading } = useQuery<Report[]>({
    queryKey: ["/api/reports"],
  });

  const passCount = reports?.filter((r) => r.overallStatus === "pass").length || 0;
  const warnCount = reports?.filter((r) => r.overallStatus === "warning").length || 0;
  const failCount = reports?.filter((r) => r.overallStatus === "fail").length || 0;

  const filtered = reports?.filter((r) => {
    if (filter === "all") return true;
    return r.overallStatus === filter;
  }) || [];

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-5xl mx-auto space-y-5">
        <FadeIn>
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight" data-testid="text-reports-title">Reports</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {reports ? `${reports.length} diagnostic reports` : "Generated diagnostic reports"}
            </p>
          </div>
        </FadeIn>

        {!isLoading && reports && reports.length > 0 && (
          <FadeIn delay={50}>
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
              {([
                { key: "all" as StatusFilter, label: `All (${reports.length})`, icon: ListFilter, activeClass: "bg-primary text-primary-foreground shadow-md" },
                { key: "pass" as StatusFilter, label: `Pass (${passCount})`, icon: CheckCircle, activeClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-500/40 shadow-sm" },
                { key: "warning" as StatusFilter, label: `Warn (${warnCount})`, icon: AlertTriangle, activeClass: "bg-amber-500/15 text-amber-600 dark:text-amber-400 ring-1 ring-amber-500/40 shadow-sm" },
                { key: "fail" as StatusFilter, label: `Fail (${failCount})`, icon: XCircle, activeClass: "bg-red-500/15 text-red-600 dark:text-red-400 ring-1 ring-red-500/40 shadow-sm" },
              ]).map(({ key, label, icon: Icon, activeClass }) => (
                <button
                  key={key}
                  onClick={() => setFilter(filter === key && key !== "all" ? "all" : key)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                    filter === key ? activeClass : "bg-card text-muted-foreground hover:bg-muted card-3d"
                  }`}
                  data-testid={`filter-${key}`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </FadeIn>
        )}

        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-[72px] w-full rounded-2xl" />)}
          </div>
        ) : filtered.length > 0 ? (
          <div className="space-y-2.5">
            <StaggeredList staggerMs={40}>
              {filtered.map((report) => (
                <Card
                  key={report.id}
                  className="hover-elevate cursor-pointer"
                  onClick={() => navigate(`/reports/${report.id}`)}
                  data-testid={`card-report-${report.id}`}
                >
                  <CardContent className="p-3.5">
                    <div className="flex items-start gap-3">
                      <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-primary/10 shrink-0 mt-0.5 icon-3d">
                        <FileText className="w-5 h-5 text-primary" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold leading-snug line-clamp-2">{report.title}</p>
                          <div className="flex items-center gap-2 shrink-0 mt-0.5">
                            <StatusBadge status={report.overallStatus as any} size="sm" />
                            <ArrowRight className="w-3.5 h-3.5 text-muted-foreground/40" />
                          </div>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">
                          {report.summary || new Date(report.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </StaggeredList>
          </div>
        ) : reports && reports.length > 0 ? (
          <FadeIn>
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <FileText className="w-10 h-10 text-muted-foreground/20 mb-3" />
                <p className="text-sm text-muted-foreground">No matching reports</p>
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
                <FileText className="w-12 h-12 text-muted-foreground/30 mb-4" />
                <p className="text-lg font-medium text-muted-foreground">No reports generated</p>
                <p className="text-sm text-muted-foreground/70 mt-1">
                  Complete a test session and generate a report
                </p>
              </CardContent>
            </Card>
          </FadeIn>
        )}
      </div>
    </div>
  );
}
