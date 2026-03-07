import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Monitor,
  Search,
  MapPin,
  Phone,
  Mail,
  ArrowRight,
  Thermometer,
  Droplets,
  Wind,
  Gauge,
  Zap,
  Calendar,
  Package,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronUp,
  Wifi,
  WifiOff,
} from "lucide-react";

interface GradeBreakdown {
  score: number;
  value: number | null;
  status: string;
}

interface MonitoringEntry {
  customer: {
    id: string;
    name: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    notes: string | null;
    createdAt: string;
  };
  equipment: Array<{
    id: string;
    unitType: string | null;
    make: string | null;
    model: string | null;
    serial: string | null;
    specs: any;
  }>;
  totalSessions: number;
  completedSessions: number;
  activeSessions: number;
  totalReports: number;
  lastServiceDate: string | null;
  latestReportStatus: string | null;
  operatingGrade: number | null;
  gradeBreakdown: Record<string, GradeBreakdown>;
  assumedConditions: Record<string, number | null>;
  connectionStatus: "online" | "low_wifi" | "offline";
  lastReadingAge: number | null;
}

function getGradeColor(grade: number): string {
  if (grade >= 8) return "text-emerald-500";
  if (grade >= 6) return "text-yellow-500";
  if (grade >= 4) return "text-orange-500";
  return "text-red-500";
}

function getGradeBg(grade: number): string {
  if (grade >= 8) return "bg-emerald-500/10 border-emerald-500/30";
  if (grade >= 6) return "bg-yellow-500/10 border-yellow-500/30";
  if (grade >= 4) return "bg-orange-500/10 border-orange-500/30";
  return "bg-red-500/10 border-red-500/30";
}

function getGradeLabel(grade: number): string {
  if (grade >= 9) return "Excellent";
  if (grade >= 7) return "Good";
  if (grade >= 5) return "Fair";
  if (grade >= 3) return "Poor";
  return "Critical";
}

function getStatusIcon(status: string) {
  if (status === "pass") return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />;
  if (status === "warning") return <AlertTriangle className="w-3.5 h-3.5 text-yellow-500" />;
  if (status === "fail") return <XCircle className="w-3.5 h-3.5 text-red-500" />;
  return <div className="w-3.5 h-3.5 rounded-full bg-muted" />;
}

function GradeRing({ grade, size = 64 }: { grade: number | null; size?: number }) {
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const displayGrade = grade ?? 0;
  const progress = (displayGrade / 10) * circumference;
  const strokeColor = grade === null ? "#6b7280" : grade >= 8 ? "#10b981" : grade >= 6 ? "#eab308" : grade >= 4 ? "#f97316" : "#ef4444";

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="transform -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          className="text-muted/30"
          strokeWidth={4}
        />
        {grade !== null && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={4}
            strokeDasharray={`${progress} ${circumference - progress}`}
            strokeLinecap="round"
          />
        )}
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className={`text-lg font-bold ${grade !== null ? getGradeColor(grade) : "text-muted-foreground"}`}>
          {grade !== null ? grade : "—"}
        </span>
      </div>
    </div>
  );
}

function DataPointRow({
  icon,
  label,
  value,
  unit,
  status,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | null;
  unit: string;
  status: string;
}) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <div className="flex items-center gap-2 text-sm">
        {icon}
        <span className="text-muted-foreground">{label}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium">
          {value !== null ? `${value}${unit}` : "N/A"}
        </span>
        {getStatusIcon(status)}
      </div>
    </div>
  );
}

function getProblems(entry: MonitoringEntry): Array<{ label: string; detail: string; severity: "fail" | "warning" | "missing" }> {
  const problems: Array<{ label: string; detail: string; severity: "fail" | "warning" | "missing" }> = [];
  const { operatingGrade, gradeBreakdown, totalReports, latestReportStatus } = entry;

  if (operatingGrade === null || totalReports === 0) {
    problems.push({ label: "No Reports", detail: "Complete a diagnostic session to generate baseline data", severity: "missing" });
    return problems;
  }

  const labelMap: Record<string, string> = {
    superheat: "Superheat",
    subcooling: "Subcooling",
    temperatureSplit: "Temp Split",
    staticPressure: "Static Pressure",
    efficiency: "Efficiency",
  };
  const unitMap: Record<string, string> = {
    superheat: "°F",
    subcooling: "°F",
    temperatureSplit: "°F",
    staticPressure: " inH₂O",
    efficiency: "",
  };

  for (const [key, data] of Object.entries(gradeBreakdown)) {
    if (data.status === "fail") {
      const val = data.value !== null ? `${data.value}${unitMap[key] || ""}` : "N/A";
      problems.push({ label: labelMap[key] || key, detail: `FAIL — ${val}`, severity: "fail" });
    } else if (data.status === "warning") {
      const val = data.value !== null ? `${data.value}${unitMap[key] || ""}` : "N/A";
      problems.push({ label: labelMap[key] || key, detail: `Warning — ${val}`, severity: "warning" });
    } else if (data.status === "unknown" && data.value === null) {
      problems.push({ label: labelMap[key] || key, detail: "Missing data", severity: "missing" });
    }
  }

  if (latestReportStatus === "fail") {
    problems.push({ label: "Latest Report", detail: "Overall status: FAIL", severity: "fail" });
  }

  return problems;
}

function CustomerMonitorCard({ entry, onNavigate }: { entry: MonitoringEntry; onNavigate: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const { customer, equipment, operatingGrade, gradeBreakdown, assumedConditions, totalSessions, completedSessions, activeSessions, totalReports, lastServiceDate, latestReportStatus, connectionStatus } = entry;

  const daysSinceService = lastServiceDate
    ? Math.floor((Date.now() - new Date(lastServiceDate).getTime()) / (1000 * 60 * 60 * 24))
    : null;

  const problems = getProblems(entry);
  const failCount = problems.filter(p => p.severity === "fail").length;
  const warnCount = problems.filter(p => p.severity === "warning").length;
  const missingCount = problems.filter(p => p.severity === "missing").length;

  return (
    <Card
      className={`transition-all duration-200 hover:shadow-md cursor-pointer ${
        failCount > 0 ? "border-red-500/30" : warnCount > 0 ? "border-yellow-500/30" : ""
      }`}
      data-testid={`card-monitor-${customer.id}`}
    >
      <CardContent className="p-4" onClick={() => setExpanded(!expanded)}>
        <div className="flex items-start gap-4">
          <GradeRing grade={operatingGrade} />

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-semibold truncate" data-testid={`text-customer-name-${customer.id}`}>
                {customer.name}
              </h3>
              <div className="flex items-center gap-2 shrink-0">
                {connectionStatus === "online" && (
                  <Badge variant="outline" className="text-xs bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400" data-testid={`badge-wifi-${customer.id}`}>
                    <Wifi className="w-3 h-3 mr-1" />
                    Online
                  </Badge>
                )}
                {connectionStatus === "low_wifi" && (
                  <Badge variant="outline" className="text-xs bg-orange-500/10 border-orange-500/30 text-orange-600 dark:text-orange-400 animate-pulse" data-testid={`badge-wifi-${customer.id}`}>
                    <Wifi className="w-3 h-3 mr-1" />
                    Low WiFi
                  </Badge>
                )}
                {connectionStatus === "offline" && activeSessions > 0 && (
                  <Badge variant="outline" className="text-xs bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400" data-testid={`badge-wifi-${customer.id}`}>
                    <WifiOff className="w-3 h-3 mr-1" />
                    Disconnected
                  </Badge>
                )}
                <Badge
                  variant="outline"
                  className={`text-xs ${operatingGrade !== null ? getGradeBg(operatingGrade) : "bg-muted/50 border-muted"}`}
                  data-testid={`badge-grade-${customer.id}`}
                >
                  {operatingGrade !== null ? getGradeLabel(operatingGrade) : "No Data"}
                </Badge>
                {expanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
              </div>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground mb-2">
              {customer.address && (
                <span className="flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> {customer.address}
                </span>
              )}
              {customer.phone && (
                <span className="flex items-center gap-1">
                  <Phone className="w-3 h-3" /> {customer.phone}
                </span>
              )}
              {customer.email && (
                <span className="flex items-center gap-1">
                  <Mail className="w-3 h-3" /> {customer.email}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-3 text-xs">
              <span className="flex items-center gap-1 text-muted-foreground">
                <Package className="w-3 h-3" />
                {equipment.length} unit{equipment.length !== 1 ? "s" : ""}
              </span>
              <span className="flex items-center gap-1 text-muted-foreground">
                <Calendar className="w-3 h-3" />
                {daysSinceService !== null ? `${daysSinceService}d ago` : "No service"}
              </span>
              <span className="flex items-center gap-1 text-muted-foreground">
                {completedSessions}/{totalSessions} sessions
              </span>
              {latestReportStatus && (
                <Badge variant={latestReportStatus === "pass" ? "default" : latestReportStatus === "warning" ? "secondary" : "destructive"} className="text-xs h-5">
                  {latestReportStatus === "pass" ? "Passing" : latestReportStatus === "warning" ? "Warning" : "Failing"}
                </Badge>
              )}
            </div>

            {problems.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5" data-testid={`problems-${customer.id}`}>
                {problems.map((p, i) => (
                  <span
                    key={i}
                    className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full ${
                      p.severity === "fail"
                        ? "bg-red-500/10 text-red-600 dark:text-red-400"
                        : p.severity === "warning"
                        ? "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400"
                        : "bg-muted text-muted-foreground"
                    }`}
                    data-testid={`problem-tag-${customer.id}-${i}`}
                  >
                    {p.severity === "fail" ? (
                      <XCircle className="w-3 h-3" />
                    ) : p.severity === "warning" ? (
                      <AlertTriangle className="w-3 h-3" />
                    ) : (
                      <AlertTriangle className="w-3 h-3 opacity-50" />
                    )}
                    {p.label}: {p.detail}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {expanded && (
          <div className="mt-4 pt-4 border-t space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <h4 className="text-sm font-medium mb-2 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4" />
                  Operating Data Points
                </h4>
                <div className="space-y-0.5">
                  <DataPointRow
                    icon={<Thermometer className="w-3.5 h-3.5 text-blue-500" />}
                    label="Superheat"
                    value={gradeBreakdown.superheat?.value ?? assumedConditions.superheat ?? null}
                    unit="°F"
                    status={gradeBreakdown.superheat?.status || "unknown"}
                  />
                  <DataPointRow
                    icon={<Droplets className="w-3.5 h-3.5 text-cyan-500" />}
                    label="Subcooling"
                    value={gradeBreakdown.subcooling?.value ?? assumedConditions.subcooling ?? null}
                    unit="°F"
                    status={gradeBreakdown.subcooling?.status || "unknown"}
                  />
                  <DataPointRow
                    icon={<TrendingDown className="w-3.5 h-3.5 text-purple-500" />}
                    label="Temp Split"
                    value={gradeBreakdown.temperatureSplit?.value ?? assumedConditions.temperatureSplit ?? null}
                    unit="°F"
                    status={gradeBreakdown.temperatureSplit?.status || "unknown"}
                  />
                  <DataPointRow
                    icon={<Wind className="w-3.5 h-3.5 text-green-500" />}
                    label="Static Pressure"
                    value={gradeBreakdown.staticPressure?.value ?? assumedConditions.staticPressure ?? null}
                    unit=" inH₂O"
                    status={gradeBreakdown.staticPressure?.status || "unknown"}
                  />
                  <DataPointRow
                    icon={<Zap className="w-3.5 h-3.5 text-amber-500" />}
                    label="Efficiency (SEER/EER)"
                    value={gradeBreakdown.efficiency?.value ?? assumedConditions.efficiency ?? null}
                    unit=""
                    status={gradeBreakdown.efficiency?.status || "unknown"}
                  />
                </div>
              </div>

              <div>
                <h4 className="text-sm font-medium mb-2 flex items-center gap-2">
                  <Gauge className="w-4 h-4" />
                  Equipment
                </h4>
                {equipment.length > 0 ? (
                  <div className="space-y-2">
                    {equipment.map((eq) => (
                      <div key={eq.id} className="p-2 rounded-md bg-muted/50 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-medium capitalize">{eq.unitType || "Unit"}</span>
                          {eq.specs?.refrigerant && (
                            <Badge variant="outline" className="text-xs h-5">{eq.specs.refrigerant}</Badge>
                          )}
                        </div>
                        <div className="text-muted-foreground mt-0.5">
                          {[eq.make, eq.model].filter(Boolean).join(" ") || "Unknown"}
                          {eq.serial && <span className="ml-2 opacity-70">S/N: {eq.serial}</span>}
                        </div>
                        {eq.specs?.tonnage && (
                          <div className="text-muted-foreground">{eq.specs.tonnage} Ton</div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No equipment registered</p>
                )}

                <div className="mt-3">
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={(e) => { e.stopPropagation(); onNavigate(); }}
                    data-testid={`button-view-customer-${customer.id}`}
                  >
                    View Full Details
                    <ArrowRight className="w-3.5 h-3.5 ml-2" />
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function Monitoring() {
  const [, navigate] = useLocation();
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"grade-asc" | "grade-desc" | "name" | "recent">("grade-asc");

  const { data: monitoringData, isLoading } = useQuery<MonitoringEntry[]>({
    queryKey: ["/api/customers/monitoring"],
  });

  const filtered = (monitoringData || []).filter((entry) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      entry.customer.name.toLowerCase().includes(q) ||
      (entry.customer.address || "").toLowerCase().includes(q) ||
      (entry.customer.phone || "").includes(q) ||
      (entry.customer.email || "").toLowerCase().includes(q) ||
      entry.equipment.some(
        (eq) =>
          (eq.make || "").toLowerCase().includes(q) ||
          (eq.model || "").toLowerCase().includes(q)
      )
    );
  });

  const sorted = [...filtered].sort((a, b) => {
    switch (sortBy) {
      case "grade-asc":
        return (a.operatingGrade ?? -1) - (b.operatingGrade ?? -1);
      case "grade-desc":
        return (b.operatingGrade ?? -1) - (a.operatingGrade ?? -1);
      case "name":
        return a.customer.name.localeCompare(b.customer.name);
      case "recent":
        return (
          new Date(b.lastServiceDate || 0).getTime() -
          new Date(a.lastServiceDate || 0).getTime()
        );
      default:
        return 0;
    }
  });

  const gradedEntries = (monitoringData || []).filter(e => e.operatingGrade !== null);
  const avgGrade = gradedEntries.length > 0
    ? Math.round((gradedEntries.reduce((sum, e) => sum + (e.operatingGrade ?? 0), 0) / gradedEntries.length) * 10) / 10
    : 0;
  const criticalCount = gradedEntries.filter(e => (e.operatingGrade ?? 0) <= 3).length;
  const warningCount = gradedEntries.filter(e => (e.operatingGrade ?? 0) > 3 && (e.operatingGrade ?? 0) <= 6).length;
  const healthyCount = gradedEntries.filter(e => (e.operatingGrade ?? 0) > 6).length;
  const noDataCount = (monitoringData || []).filter(e => e.operatingGrade === null).length;

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2" data-testid="text-monitoring-title">
            <Monitor className="w-6 h-6" />
            Live Monitoring
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Customer equipment health at a glance
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-3 text-center">
            <div className="text-2xl font-bold" data-testid="text-total-customers">{monitoringData?.length || 0}</div>
            <div className="text-xs text-muted-foreground">Total Customers</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 text-center">
            <div className={`text-2xl font-bold ${getGradeColor(avgGrade)}`} data-testid="text-avg-grade">{avgGrade || "—"}</div>
            <div className="text-xs text-muted-foreground">Avg. Grade</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 text-center">
            <div className="text-2xl font-bold text-emerald-500" data-testid="text-healthy-count">{healthyCount}</div>
            <div className="text-xs text-muted-foreground">Healthy</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 text-center">
            <div className="text-2xl font-bold text-red-500" data-testid="text-critical-count">{criticalCount + warningCount}</div>
            <div className="text-xs text-muted-foreground">Needs Attention</div>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search customers, equipment..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
            data-testid="input-monitoring-search"
          />
        </div>
        <div className="flex gap-2">
          <Button
            variant={sortBy === "grade-asc" ? "default" : "outline"}
            size="sm"
            onClick={() => setSortBy("grade-asc")}
            data-testid="button-sort-grade-asc"
          >
            Worst First
          </Button>
          <Button
            variant={sortBy === "grade-desc" ? "default" : "outline"}
            size="sm"
            onClick={() => setSortBy("grade-desc")}
            data-testid="button-sort-grade-desc"
          >
            Best First
          </Button>
          <Button
            variant={sortBy === "recent" ? "default" : "outline"}
            size="sm"
            onClick={() => setSortBy("recent")}
            data-testid="button-sort-recent"
          >
            Recent
          </Button>
          <Button
            variant={sortBy === "name" ? "default" : "outline"}
            size="sm"
            onClick={() => setSortBy("name")}
            data-testid="button-sort-name"
          >
            A-Z
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardContent className="p-4">
                <div className="flex items-start gap-4">
                  <Skeleton className="w-16 h-16 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-5 w-48" />
                    <Skeleton className="h-4 w-72" />
                    <Skeleton className="h-4 w-36" />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : sorted.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <Monitor className="w-12 h-12 mx-auto text-muted-foreground mb-3" />
            <h3 className="font-medium mb-1">No Customers Found</h3>
            <p className="text-sm text-muted-foreground">
              {search ? "No customers match your search." : "Complete test sessions and reports to see customer operating grades here."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {sorted.map((entry) => (
            <CustomerMonitorCard
              key={entry.customer.id}
              entry={entry}
              onNavigate={() => navigate(`/customers/${entry.customer.id}`)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
