import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { getPotentialCauses, type DiagnosticCheck } from "@/lib/hvac-diagnostics";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Monitor,
  Search,
  AlertTriangle,
  CheckCircle2,
  Wifi,
  WifiOff,
  Thermometer,
  ShieldAlert,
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
  latestDiagnostics: Array<{
    parameter: string;
    value: number | null;
    unit: string;
    status: string;
    message: string;
    category: string;
    targetMin?: number;
    targetMax?: number;
  }>;
  latestRecommendations: string[];
  shellyDevices?: Array<{
    deviceId: string;
    name: string;
    sensorRoles: Record<string, string>;
    sensors: Array<{ id: number; type: string; label: string; tF?: number; tC?: number; rh?: number }>;
    online: boolean;
    apower: number | null;
    voltage: number | null;
    healthScore?: number | null;
  }>;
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

function getHealthScoreColor(score: number): string {
  if (score >= 80) return "text-emerald-500";
  if (score >= 60) return "text-amber-500";
  if (score >= 40) return "text-orange-500";
  return "text-red-500";
}

function getHealthScoreStroke(score: number): string {
  if (score >= 80) return "#10b981";
  if (score >= 60) return "#f59e0b";
  if (score >= 40) return "#f97316";
  return "#ef4444";
}

function HealthScoreBadge({ score }: { score: number }) {
  const label = score >= 80 ? "Healthy" : score >= 60 ? "Fair" : score >= 40 ? "Degraded" : "Critical";
  const bg = score >= 80 ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400" :
    score >= 60 ? "bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400" :
    score >= 40 ? "bg-orange-500/10 border-orange-500/30 text-orange-600 dark:text-orange-400" :
    "bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400";
  return (
    <Badge variant="outline" className={`text-[10px] ${bg}`} data-testid="badge-health-score">
      <ShieldAlert className="w-3 h-3 mr-0.5" />
      {score} — {label}
    </Badge>
  );
}


interface Problem {
  label: string;
  value: string;
  detail: string;
  severity: "fail" | "warning" | "missing";
  causes: Array<{ cause: string; action: string }>;
}

function getProblems(entry: MonitoringEntry): Problem[] {
  const problems: Problem[] = [];
  const { operatingGrade, gradeBreakdown, totalReports, latestDiagnostics, latestRecommendations } = entry;

  if (operatingGrade === null || totalReports === 0) {
    problems.push({ label: "No Reports", value: "", detail: "Complete a diagnostic session to generate baseline data", severity: "missing", causes: [] });
    return problems;
  }

  const diagChecks: DiagnosticCheck[] = latestDiagnostics.map(d => ({
    parameter: d.parameter,
    value: d.value,
    unit: d.unit,
    status: d.status as "pass" | "warning" | "fail" | "info",
    message: d.message,
    category: d.category,
    targetMin: d.targetMin,
    targetMax: d.targetMax,
  }));

  const gradeKeyToParam: Record<string, string> = {
    superheat: "Superheat",
    subcooling: "Subcooling",
    temperatureSplit: "Temperature Split",
    staticPressure: "Total External Static Pressure",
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
    const paramName = gradeKeyToParam[key] || key;
    const diagCheck = diagChecks.find(c => c.parameter === paramName);

    if (data.status === "fail" || data.status === "warning") {
      const val = data.value !== null ? `${data.value}${unitMap[key] || ""}` : "N/A";
      const severity = data.status === "fail" ? "fail" as const : "warning" as const;
      let causes: Array<{ cause: string; action: string }> = [];

      if (diagCheck) {
        causes = getPotentialCauses(diagCheck, diagChecks);
      }

      if (causes.length === 0 && key === "efficiency") {
        causes = [{ cause: "No efficiency data recorded", action: "Ensure condenser amperage and voltage are recorded during diagnostics to calculate EER/SEER." }];
      }

      const labelName = key === "temperatureSplit" ? "Temp Split" : key === "staticPressure" ? "Static Pressure" : key.charAt(0).toUpperCase() + key.slice(1);

      problems.push({
        label: labelName,
        value: val,
        detail: causes.length > 0 ? causes[0].cause : (diagCheck?.message || "Check system"),
        severity,
        causes,
      });
    } else if (data.status === "unknown" && data.value === null) {
      const labelName = key === "temperatureSplit" ? "Temp Split" : key === "staticPressure" ? "Static Pressure" : key.charAt(0).toUpperCase() + key.slice(1);
      problems.push({
        label: labelName,
        value: "",
        detail: "Not measured — include in next diagnostic",
        severity: "missing",
        causes: [],
      });
    }
  }

  return problems;
}

function inferStateFromTemps(supplyF: number, returnF: number, suctionF?: number | null): string {
  const coolingSplit = returnF - supplyF;
  const heatingSplit = supplyF - returnF;
  if (Math.abs(supplyF - returnF) < 3) return "off_or_fan_only";
  if (coolingSplit >= 8) return "cooling";
  if (heatingSplit >= 15) return "heating";
  if (suctionF != null && suctionF < (returnF - 8)) return "cooling";
  return "unknown";
}

const stateLabels: Record<string, string> = {
  off: "Off", off_or_fan_only: "Off / Fan Only", fan_only: "Fan Only",
  cooling: "Cooling", heating: "Heating", aux_heat: "Aux Heat",
  heatpump_heating: "Heat Pump", aux_heat_expected: "Aux Heat Expected",
  defrost_or_mixed_heat: "Defrost/Mixed", electric_heat_or_aux: "Electric Heat",
  fault_unknown: "Unknown Fault", unknown: "Unknown",
};

const stateColors: Record<string, string> = {
  cooling: "bg-blue-500/10 text-blue-600 border-blue-500/30",
  heating: "bg-orange-500/10 text-orange-600 border-orange-500/30",
  aux_heat: "bg-orange-500/10 text-orange-600 border-orange-500/30",
  heatpump_heating: "bg-orange-500/10 text-orange-600 border-orange-500/30",
  electric_heat_or_aux: "bg-orange-500/10 text-orange-600 border-orange-500/30",
  off: "bg-muted/50 text-muted-foreground border-muted",
  off_or_fan_only: "bg-muted/50 text-muted-foreground border-muted",
  fan_only: "bg-muted/50 text-muted-foreground border-muted",
};

function ShellyLiveSensors({ devices }: { devices: MonitoringEntry["shellyDevices"] }) {
  if (!devices || devices.length === 0) return null;
  const roleLabels: Record<string, string> = {
    supply: "Supply", return: "Return", suction: "Suction", liquid: "Liquid", humidity: "Humidity",
  };
  const roleColors: Record<string, string> = {
    supply: "text-orange-600", return: "text-blue-600", suction: "text-purple-600", liquid: "text-cyan-600", humidity: "text-teal-600",
  };

  const allSensors: { role: string; label: string; value: string; colorClass: string }[] = [];
  for (const dev of devices) {
    if (!dev.online || dev.sensors.length === 0) continue;
    const roles = dev.sensorRoles || {};
    for (const s of dev.sensors) {
      const sensorKey = `${s.type === "temperature" ? "temperature" : "humidity"}:${s.id}`;
      const role = roles[sensorKey];
      const label = role ? roleLabels[role] || s.label : s.label;
      const value = s.type === "temperature"
        ? `${s.tF?.toFixed(1) ?? (s.tC != null ? ((s.tC * 9/5) + 32).toFixed(1) : "—")}°F`
        : `${s.rh ?? "—"}%`;
      const colorClass = role ? roleColors[role] || "text-foreground" : "text-muted-foreground";
      allSensors.push({ role: role || "", label, value, colorClass });
    }
  }
  if (allSensors.length === 0) return null;

  const assigned = allSensors.filter(s => s.role);
  const unassigned = allSensors.filter(s => !s.role);
  const display = [...assigned, ...unassigned];

  const supplyTemp = assigned.find(s => s.role === "supply");
  const returnTemp = assigned.find(s => s.role === "return");
  const suctionSensor = assigned.find(s => s.role === "suction");
  let supplyF: number | null = null;
  let returnF: number | null = null;
  let suctionF: number | null = null;
  if (supplyTemp) supplyF = parseFloat(supplyTemp.value);
  if (returnTemp) returnF = parseFloat(returnTemp.value);
  if (suctionSensor) suctionF = parseFloat(suctionSensor.value);
  if (supplyF != null && isNaN(supplyF)) supplyF = null;
  if (returnF != null && isNaN(returnF)) returnF = null;
  if (suctionF != null && isNaN(suctionF)) suctionF = null;

  let inferredState: string | null = null;
  let coolingSplit: number | null = null;
  let heatingSplit: number | null = null;
  if (supplyF != null && returnF != null) {
    inferredState = inferStateFromTemps(supplyF, returnF, suctionF);
    coolingSplit = returnF - supplyF;
    heatingSplit = supplyF - returnF;
  }

  const isCooling = inferredState === "cooling";
  const isHeating = inferredState === "heating" || inferredState === "aux_heat" || inferredState === "heatpump_heating" || inferredState === "electric_heat_or_aux";
  const activeSplit = isCooling ? coolingSplit : isHeating ? heatingSplit : null;
  const splitLabel = isCooling ? "Cooling Split" : isHeating ? "Heating Split" : "Delta-T";

  let splitColor = "text-muted-foreground";
  if (activeSplit != null) {
    if (isCooling) {
      splitColor = activeSplit >= 16 && activeSplit <= 22 ? "text-emerald-600" :
                   activeSplit >= 10 && activeSplit <= 25 ? "text-amber-600" : "text-red-600";
    } else if (isHeating) {
      splitColor = activeSplit >= 25 && activeSplit <= 60 ? "text-emerald-600" :
                   activeSplit >= 15 ? "text-amber-600" : "text-red-600";
    }
  }

  let splitInterpretation = "";
  if (isCooling && activeSplit != null) {
    splitInterpretation = activeSplit < 14 ? " — Low split (airflow/charge issue)" :
                          activeSplit > 22 ? " — High split (low airflow)" : " — Normal";
  } else if (isHeating && activeSplit != null) {
    splitInterpretation = activeSplit < 15 ? " — Weak heating output" :
                          activeSplit > 60 ? " — High rise (low airflow)" : " — Normal";
  }

  return (
    <div className="mt-2 pt-2 border-t border-muted/50">
      <div className="flex items-center gap-1.5 mb-1">
        <Thermometer className="w-3 h-3 text-muted-foreground" />
        <span className="text-[9px] uppercase tracking-wider text-muted-foreground font-medium">Live Temps</span>
        {inferredState && inferredState !== "unknown" && (
          <span className={`text-[9px] px-1.5 py-0.5 rounded border font-medium ${stateColors[inferredState] || "bg-muted/50 text-muted-foreground border-muted"}`} data-testid="badge-inferred-state">
            {stateLabels[inferredState] || inferredState.replace(/_/g, " ")}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5">
        {display.map((s, i) => (
          <span key={i} className={`text-xs font-medium ${s.colorClass}`} data-testid={`live-temp-${i}`}>
            {s.label}: <span className="font-bold">{s.value}</span>
          </span>
        ))}
      </div>
      {activeSplit != null && (
        <div className={`text-[10px] mt-1 font-medium ${splitColor}`} data-testid="text-split-value">
          {splitLabel}: {activeSplit.toFixed(1)}°F{splitInterpretation}
        </div>
      )}
      {activeSplit == null && coolingSplit != null && (
        <div className={`text-[10px] mt-1 font-medium text-muted-foreground`}>
          Delta-T: {coolingSplit.toFixed(1)}°F
        </div>
      )}
    </div>
  );
}

function CustomerMonitorCard({ entry, onNavigate }: { entry: MonitoringEntry; onNavigate: () => void }) {
  const { customer, operatingGrade, activeSessions, connectionStatus } = entry;

  const problems = getProblems(entry);
  const failCount = problems.filter(p => p.severity === "fail").length;
  const warnCount = problems.filter(p => p.severity === "warning").length;

  return (
    <Card
      className={`transition-all duration-200 hover:shadow-md cursor-pointer ${
        failCount > 0 ? "border-red-500/30" : warnCount > 0 ? "border-yellow-500/30" : ""
      }`}
      data-testid={`card-monitor-${customer.id}`}
      onClick={() => onNavigate()}
    >
      <CardContent className="p-4">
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
              </div>
            </div>

            {problems.length > 0 && (
              <div className="mt-1 space-y-1" data-testid={`problems-${customer.id}`}>
                {problems.filter(p => p.severity !== "missing").map((p, i) => (
                  <div key={i} className={`text-xs px-2 py-1 rounded-md ${
                    p.severity === "fail"
                      ? "bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20"
                      : "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border border-yellow-500/20"
                  }`} data-testid={`problem-tag-${customer.id}-${i}`}>
                    <span className="font-medium">{p.label}: {p.value}</span> — {p.causes.length > 0 ? p.causes[0].cause : "Check system"}
                  </div>
                ))}
                {problems.every(p => p.severity === "missing") && (
                  <div className="text-xs text-muted-foreground px-2 py-1 rounded-md bg-muted border border-muted" data-testid={`problem-tag-${customer.id}-missing`}>
                    No diagnostic data — run a session to get readings
                  </div>
                )}
              </div>
            )}

            {problems.length === 0 && operatingGrade !== null && (
              <div className="mt-1">
                <div className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1" data-testid={`status-ok-${customer.id}`}>
                  <CheckCircle2 className="w-3 h-3" />
                  All parameters within normal range
                </div>
              </div>
            )}

            {entry.shellyDevices && entry.shellyDevices.some(d => d.healthScore != null) && (
              <div className="mt-1 flex flex-wrap gap-1.5" data-testid={`health-scores-${customer.id}`}>
                {entry.shellyDevices.filter(d => d.healthScore != null).map(d => (
                  <HealthScoreBadge key={d.deviceId} score={d.healthScore!} />
                ))}
              </div>
            )}

            <ShellyLiveSensors devices={entry.shellyDevices} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

type FilterCategory = "all" | "good" | "fair" | "warning" | "critical" | "noData";

function getGradeCounts(data: MonitoringEntry[]) {
  const counts: Record<FilterCategory, number> = {
    all: data.length,
    good: 0,
    fair: 0,
    warning: 0,
    critical: 0,
    noData: 0,
  };

  for (const entry of data) {
    const g = entry.operatingGrade;
    if (g === null) { counts.noData++; continue; }
    if (g >= 7) counts.good++;
    else if (g >= 5) counts.fair++;
    else if (g >= 3) counts.warning++;
    else counts.critical++;
  }

  return counts;
}

function matchesFilter(entry: MonitoringEntry, filter: FilterCategory): boolean {
  if (filter === "all") return true;
  const g = entry.operatingGrade;
  if (filter === "noData") return g === null;
  if (g === null) return false;
  if (filter === "good") return g >= 7;
  if (filter === "fair") return g >= 5 && g < 7;
  if (filter === "warning") return g >= 3 && g < 5;
  if (filter === "critical") return g < 3;
  return true;
}

export default function Monitoring() {
  const [, navigate] = useLocation();
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"grade-asc" | "grade-desc" | "name" | "recent">("grade-asc");
  const [activeFilter, setActiveFilter] = useState<FilterCategory>("all");

  const { data: monitoringData, isLoading } = useQuery<MonitoringEntry[]>({
    queryKey: ["/api/customers/monitoring"],
    refetchInterval: 15000,
  });

  const gradeCounts = getGradeCounts(monitoringData || []);

  const filtered = (monitoringData || []).filter((entry) => {
    if (!matchesFilter(entry, activeFilter)) return false;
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

      <div className="flex flex-wrap gap-2" data-testid="filter-badges">
        {([
          { key: "all" as FilterCategory, label: "All", count: gradeCounts.all, color: "bg-primary/10 border-primary/30 text-primary hover:bg-primary/20" },
          { key: "good" as FilterCategory, label: "Good", count: gradeCounts.good, color: "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20" },
          { key: "fair" as FilterCategory, label: "Fair", count: gradeCounts.fair, color: "bg-yellow-500/10 border-yellow-500/30 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/20" },
          { key: "warning" as FilterCategory, label: "Warning", count: gradeCounts.warning, color: "bg-orange-500/10 border-orange-500/30 text-orange-600 dark:text-orange-400 hover:bg-orange-500/20" },
          { key: "critical" as FilterCategory, label: "Critical", count: gradeCounts.critical, color: "bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/20" },
          { key: "noData" as FilterCategory, label: "No Data", count: gradeCounts.noData, color: "bg-gray-500/10 border-gray-500/30 text-gray-600 dark:text-gray-400 hover:bg-gray-500/20" },
        ]).map(({ key, label, count, color }) => (
          <button
            key={key}
            onClick={() => setActiveFilter(activeFilter === key ? "all" : key)}
            className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full border transition-all cursor-pointer ${
              activeFilter === key
                ? `${color} ring-2 ring-offset-1 ring-current`
                : key === "all"
                ? "bg-muted/50 border-muted text-muted-foreground hover:bg-muted"
                : count > 0
                ? color
                : "bg-muted/30 border-muted/50 text-muted-foreground/50"
            }`}
            data-testid={`filter-badge-${key}`}
          >
            {label}
            <span className={`inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full text-[10px] font-bold px-1 ${
              activeFilter === key
                ? "bg-foreground/10"
                : count > 0
                ? "bg-foreground/5"
                : "bg-transparent"
            }`}>
              {count}
            </span>
          </button>
        ))}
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
