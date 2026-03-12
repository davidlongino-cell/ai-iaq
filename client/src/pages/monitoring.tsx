import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Monitor,
  Wifi,
  WifiOff,
  Thermometer,
  Droplets,
  Wind,
  Zap,
  Activity,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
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
    remoteEnabled?: boolean;
  }>;
  hasRemoteMonitoring?: boolean;
}

function getGradeColor(grade: number): string {
  if (grade >= 8) return "text-emerald-400";
  if (grade >= 6) return "text-amber-400";
  if (grade >= 4) return "text-orange-400";
  return "text-red-400";
}

function getGradeLabel(grade: number): string {
  if (grade >= 9) return "Excellent";
  if (grade >= 7) return "Good";
  if (grade >= 5) return "Fair";
  if (grade >= 3) return "Poor";
  return "Critical";
}

function getGradeBorderClass(grade: number | null): string {
  if (grade === null) return "border-l-muted-foreground/30";
  if (grade >= 8) return "border-l-emerald-500";
  if (grade >= 6) return "border-l-amber-500";
  if (grade >= 4) return "border-l-orange-500";
  return "border-l-red-500";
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

const stateConfig: Record<string, { label: string; icon: typeof Wind; color: string }> = {
  cooling: { label: "Cooling", icon: Wind, color: "text-blue-400 bg-blue-500/10" },
  heating: { label: "Heating", icon: Zap, color: "text-orange-400 bg-orange-500/10" },
  off_or_fan_only: { label: "Idle", icon: Activity, color: "text-muted-foreground bg-muted/50" },
  unknown: { label: "Unknown", icon: Activity, color: "text-muted-foreground bg-muted/50" },
};

interface SensorReading {
  role: string;
  label: string;
  value: string;
  numValue: number | null;
  unit: string;
  icon: typeof Thermometer;
  colorClass: string;
}

function extractSensorData(devices: MonitoringEntry["shellyDevices"]): {
  sensors: SensorReading[];
  state: string | null;
  coolingSplit: number | null;
  anyOnline: boolean;
  voltage: number | null;
  power: number | null;
  healthScore: number | null;
} {
  if (!devices || devices.length === 0) {
    return { sensors: [], state: null, coolingSplit: null, anyOnline: false, voltage: null, power: null, healthScore: null };
  }

  const roleLabels: Record<string, string> = { supply: "Supply", return: "Return", suction: "Suction", liquid: "Liquid", humidity: "Humidity" };
  const roleColors: Record<string, string> = {
    supply: "text-cyan-400", return: "text-blue-400", suction: "text-purple-400", liquid: "text-teal-400", humidity: "text-emerald-400",
  };
  const roleIcons: Record<string, typeof Thermometer> = {
    supply: Thermometer, return: Thermometer, suction: Thermometer, liquid: Droplets, humidity: Droplets,
  };

  const allSensors: SensorReading[] = [];
  let anyOnline = false;
  let voltage: number | null = null;
  let power: number | null = null;
  let healthScore: number | null = null;

  for (const dev of devices) {
    if (dev.online) anyOnline = true;
    if (dev.voltage) voltage = dev.voltage;
    if (dev.apower) power = dev.apower;
    if (dev.healthScore != null) healthScore = dev.healthScore;
    if (!dev.online || dev.sensors.length === 0) continue;

    const roles = dev.sensorRoles || {};
    for (const s of dev.sensors) {
      const sensorKey = `${s.type === "temperature" ? "temperature" : "humidity"}:${s.id}`;
      const role = roles[sensorKey];
      if (!role) continue;
      const label = roleLabels[role] || s.label;
      const isTemp = s.type === "temperature";
      const numValue = isTemp ? (s.tF ?? (s.tC != null ? (s.tC * 9 / 5) + 32 : null)) : (s.rh ?? null);
      const value = numValue != null ? numValue.toFixed(1) : "—";
      const unit = isTemp ? "°F" : "%";
      allSensors.push({
        role,
        label,
        value,
        numValue,
        unit,
        icon: roleIcons[role] || Thermometer,
        colorClass: roleColors[role] || "text-muted-foreground",
      });
    }
  }

  let state: string | null = null;
  let coolingSplit: number | null = null;
  const supplyS = allSensors.find(s => s.role === "supply");
  const returnS = allSensors.find(s => s.role === "return");
  const suctionS = allSensors.find(s => s.role === "suction");

  if (supplyS?.numValue != null && returnS?.numValue != null) {
    state = inferStateFromTemps(supplyS.numValue, returnS.numValue, suctionS?.numValue);
    coolingSplit = returnS.numValue - supplyS.numValue;
  }

  return { sensors: allSensors, state, coolingSplit, anyOnline, voltage, power, healthScore };
}

function StatCard({ label, value, unit, icon: Icon, color, subtext }: {
  label: string;
  value: string;
  unit?: string;
  icon: typeof Thermometer;
  color: string;
  subtext?: string;
}) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <div className={`flex items-center justify-center w-9 h-9 rounded-lg ${color} shrink-0`}>
        <Icon className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium truncate">{label}</p>
        <p className="text-lg font-bold tabular-nums leading-tight">
          {value}<span className="text-xs text-muted-foreground font-normal">{unit}</span>
        </p>
        {subtext && <p className="text-[10px] text-muted-foreground truncate">{subtext}</p>}
      </div>
    </div>
  );
}

function CustomerStatCard({ entry, onNavigate }: { entry: MonitoringEntry; onNavigate: () => void }) {
  const { customer, operatingGrade, equipment } = entry;
  const { sensors, state, coolingSplit, anyOnline, voltage, power, healthScore } = extractSensorData(entry.shellyDevices);

  const isCooling = state === "cooling";
  const isHeating = state === "heating";
  const activeSplit = coolingSplit != null ? (isCooling ? coolingSplit : isHeating ? -coolingSplit : null) : null;

  let splitStatus: "good" | "warn" | "bad" | null = null;
  if (isCooling && activeSplit != null) {
    splitStatus = activeSplit >= 16 && activeSplit <= 22 ? "good" : activeSplit >= 10 && activeSplit <= 25 ? "warn" : "bad";
  } else if (isHeating && activeSplit != null) {
    const heatSplit = Math.abs(activeSplit);
    splitStatus = heatSplit >= 25 && heatSplit <= 60 ? "good" : heatSplit >= 15 ? "warn" : "bad";
  }

  const splitColor = splitStatus === "good" ? "text-emerald-400" : splitStatus === "warn" ? "text-amber-400" : splitStatus === "bad" ? "text-red-400" : "text-muted-foreground";
  const SplitIcon = isCooling ? TrendingDown : isHeating ? TrendingUp : Activity;
  const stateInfo = state ? stateConfig[state] || stateConfig.unknown : null;
  const StateIcon = stateInfo?.icon || Activity;

  const equipDesc = equipment.length > 0
    ? [equipment[0].make, equipment[0].model].filter(Boolean).join(" ") || equipment[0].unitType || "HVAC Unit"
    : "No Equipment";

  return (
    <Card
      className={`border-l-4 ${getGradeBorderClass(operatingGrade)} hover:bg-accent/50 transition-colors cursor-pointer group`}
      data-testid={`card-monitor-${customer.id}`}
      onClick={onNavigate}
    >
      <CardContent className="p-4">
        <div className="flex items-start justify-between mb-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-0.5">
              <h3 className="font-semibold text-base truncate" data-testid={`text-customer-name-${customer.id}`}>
                {customer.name}
              </h3>
              <ChevronRight className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </div>
            <p className="text-xs text-muted-foreground truncate">{equipDesc}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0 ml-2">
            {anyOnline ? (
              <Badge variant="outline" className="text-[10px] bg-emerald-500/10 border-emerald-500/30 text-emerald-400 px-1.5 py-0.5" data-testid={`badge-online-${customer.id}`}>
                <Wifi className="w-3 h-3 mr-0.5" /> Online
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[10px] bg-muted/50 border-muted text-muted-foreground px-1.5 py-0.5" data-testid={`badge-offline-${customer.id}`}>
                <WifiOff className="w-3 h-3 mr-0.5" /> Offline
              </Badge>
            )}
            {operatingGrade !== null && (
              <div className={`flex items-center gap-1 text-sm font-bold ${getGradeColor(operatingGrade)}`} data-testid={`text-grade-${customer.id}`}>
                {operatingGrade}/10
              </div>
            )}
          </div>
        </div>

        {stateInfo && (
          <div className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded-md mb-3 ${stateInfo.color}`} data-testid={`badge-state-${customer.id}`}>
            <StateIcon className="w-3.5 h-3.5" />
            {stateInfo.label}
            {coolingSplit != null && (
              <span className="ml-1 opacity-80">
                ({isCooling ? "Δ" : "Δ"}{Math.abs(coolingSplit).toFixed(1)}°F)
              </span>
            )}
          </div>
        )}

        {sensors.length > 0 && (
          <div className="grid grid-cols-2 gap-3 mb-3" data-testid={`sensor-grid-${customer.id}`}>
            {sensors.slice(0, 4).map((s, i) => (
              <StatCard
                key={i}
                label={s.label}
                value={s.value}
                unit={s.unit}
                icon={s.icon}
                color={`${s.colorClass.replace("text-", "bg-").replace("-400", "-500/10")} ${s.colorClass}`}
              />
            ))}
          </div>
        )}

        {sensors.length > 4 && (
          <div className="grid grid-cols-2 gap-3 mb-3">
            {sensors.slice(4).map((s, i) => (
              <StatCard
                key={i + 4}
                label={s.label}
                value={s.value}
                unit={s.unit}
                icon={s.icon}
                color={`${s.colorClass.replace("text-", "bg-").replace("-400", "-500/10")} ${s.colorClass}`}
              />
            ))}
          </div>
        )}

        <div className="flex items-center gap-3 pt-2 border-t border-border/50 flex-wrap">
          {coolingSplit != null && (
            <div className={`flex items-center gap-1 text-xs font-medium ${splitColor}`} data-testid={`text-split-${customer.id}`}>
              <SplitIcon className="w-3.5 h-3.5" />
              {isCooling ? "Cool" : isHeating ? "Heat" : ""} Split: {Math.abs(coolingSplit).toFixed(1)}°F
            </div>
          )}
          {voltage != null && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground" data-testid={`text-voltage-${customer.id}`}>
              <Zap className="w-3 h-3" />
              {voltage.toFixed(1)}V
            </div>
          )}
          {healthScore != null && (
            <div className={`flex items-center gap-1 text-xs font-medium ${healthScore >= 80 ? "text-emerald-400" : healthScore >= 60 ? "text-amber-400" : "text-red-400"}`} data-testid={`text-health-${customer.id}`}>
              {healthScore >= 80 ? <ShieldCheck className="w-3 h-3" /> : <ShieldAlert className="w-3 h-3" />}
              Health: {healthScore}%
            </div>
          )}
          {operatingGrade !== null && (
            <div className={`flex items-center gap-1 text-xs font-medium ml-auto ${getGradeColor(operatingGrade)}`}>
              {operatingGrade >= 7 ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
              {getGradeLabel(operatingGrade)}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function DashboardStats({ data }: { data: MonitoringEntry[] }) {
  const total = data.length;
  const online = data.filter(e => {
    const { anyOnline } = extractSensorData(e.shellyDevices);
    return anyOnline;
  }).length;
  const warnings = data.filter(e => e.operatingGrade != null && e.operatingGrade < 5).length;
  const good = data.filter(e => e.operatingGrade != null && e.operatingGrade >= 7).length;

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="dashboard-stats">
      <Card>
        <CardContent className="p-3">
          <div className="flex items-center gap-2">
            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary/10 text-primary">
              <Monitor className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Systems</p>
              <p className="text-xl font-bold" data-testid="stat-total">{total}</p>
            </div>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-3">
          <div className="flex items-center gap-2">
            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400">
              <Wifi className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Online</p>
              <p className="text-xl font-bold text-emerald-400" data-testid="stat-online">{online}</p>
            </div>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-3">
          <div className="flex items-center gap-2">
            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Good</p>
              <p className="text-xl font-bold text-emerald-400" data-testid="stat-good">{good}</p>
            </div>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-3">
          <div className="flex items-center gap-2">
            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-orange-500/10 text-orange-400">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Alerts</p>
              <p className="text-xl font-bold text-orange-400" data-testid="stat-warnings">{warnings}</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function Monitoring() {
  const [, navigate] = useLocation();
  const [search, setSearch] = useState("");

  const { data: monitoringData, isLoading } = useQuery<MonitoringEntry[]>({
    queryKey: ["/api/customers/monitoring"],
    refetchInterval: 10000,
  });

  const monitoredCustomers = (monitoringData || []).filter(entry => entry.hasRemoteMonitoring);

  const filtered = monitoredCustomers.filter((entry) => {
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

  const sorted = [...filtered].sort((a, b) => (a.operatingGrade ?? -1) - (b.operatingGrade ?? -1));

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div>
        <h1 className="text-xl font-bold flex items-center gap-2" data-testid="text-monitoring-title">
          <Monitor className="w-5 h-5" />
          Live Monitoring
        </h1>
        <p className="text-xs text-muted-foreground mt-0.5">Real-time equipment status</p>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-16 rounded-lg" />)}
          </div>
          {[1, 2].map(i => <Skeleton key={i} className="h-48 rounded-lg" />)}
        </div>
      ) : (
        <>
          <DashboardStats data={monitoredCustomers} />

          {monitoredCustomers.length > 3 && (
            <div className="relative">
              <input
                type="text"
                placeholder="Search customers..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                data-testid="input-search-monitoring"
              />
            </div>
          )}

          <div className="space-y-3" data-testid="customer-cards">
            {sorted.map(entry => (
              <CustomerStatCard
                key={entry.customer.id}
                entry={entry}
                onNavigate={() => {
                  const firstDevice = entry.shellyDevices?.[0];
                  if (firstDevice) {
                    navigate(`/monitoring/${firstDevice.deviceId}`);
                  }
                }}
              />
            ))}
          </div>

          {sorted.length === 0 && (
            <Card>
              <CardContent className="p-8 text-center text-muted-foreground">
                <Monitor className="w-8 h-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm">No monitored systems found</p>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
