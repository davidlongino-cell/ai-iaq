import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocation } from "wouter";
import { FileText, ArrowRight, Calendar, CheckCircle, AlertTriangle, XCircle, ListFilter } from "lucide-react";
import type { Report } from "@shared/schema";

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
      <div className="p-6 max-w-5xl mx-auto space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight" data-testid="text-reports-title">Reports</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {reports ? `${reports.length} diagnostic reports` : "Generated diagnostic reports"}
            </p>
          </div>
        </div>

        {!isLoading && reports && reports.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide">
            <button
              onClick={() => setFilter("all")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                filter === "all"
                  ? "bg-foreground text-background shadow-sm"
                  : "bg-muted text-muted-foreground hover:bg-muted-foreground/10"
              }`}
              data-testid="filter-all"
            >
              <ListFilter className="w-3 h-3" />
              All ({reports.length})
            </button>
            <button
              onClick={() => setFilter(filter === "pass" ? "all" : "pass")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                filter === "pass"
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-500/30"
                  : "bg-muted text-muted-foreground hover:bg-muted-foreground/10"
              }`}
              data-testid="filter-pass"
            >
              <CheckCircle className="w-3 h-3" />
              Pass ({passCount})
            </button>
            <button
              onClick={() => setFilter(filter === "warning" ? "all" : "warning")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                filter === "warning"
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 ring-1 ring-amber-500/30"
                  : "bg-muted text-muted-foreground hover:bg-muted-foreground/10"
              }`}
              data-testid="filter-warn"
            >
              <AlertTriangle className="w-3 h-3" />
              Warn ({warnCount})
            </button>
            <button
              onClick={() => setFilter(filter === "fail" ? "all" : "fail")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                filter === "fail"
                  ? "bg-red-500/15 text-red-700 dark:text-red-400 ring-1 ring-red-500/30"
                  : "bg-muted text-muted-foreground hover:bg-muted-foreground/10"
              }`}
              data-testid="filter-fail"
            >
              <XCircle className="w-3 h-3" />
              Fail ({failCount})
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}
          </div>
        ) : filtered.length > 0 ? (
          <Card>
            <CardContent className="p-0 divide-y divide-border/50">
              {filtered.map((report) => (
                <button
                  key={report.id}
                  className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition-colors text-left"
                  onClick={() => navigate(`/reports/${report.id}`)}
                  data-testid={`card-report-${report.id}`}
                >
                  <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary/8 shrink-0">
                    <FileText className="w-4 h-4 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{report.title}</p>
                    {report.summary && (
                      <p className="text-[11px] text-muted-foreground truncate">{report.summary}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-muted-foreground tabular-nums hidden sm:inline">
                      {new Date(report.createdAt).toLocaleDateString()}
                    </span>
                    <StatusBadge status={report.overallStatus as any} size="sm" />
                    <ArrowRight className="w-3.5 h-3.5 text-muted-foreground/50" />
                  </div>
                </button>
              ))}
            </CardContent>
          </Card>
        ) : reports && reports.length > 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-10">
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
        ) : (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16">
              <FileText className="w-12 h-12 text-muted-foreground/30 mb-4" />
              <p className="text-lg font-medium text-muted-foreground">No reports generated</p>
              <p className="text-sm text-muted-foreground/70 mt-1">
                Complete a test session and generate a report
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
