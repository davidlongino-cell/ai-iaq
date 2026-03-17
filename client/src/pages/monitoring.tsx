import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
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
  ChevronDown,
  ChevronUp,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  ShieldAlert,
  Gauge,
  Signal,
  Power,
  EyeOff,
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
    deviceType?: string;
    sensorRoles: Record<string, string>;
    sensors: Array<{ id: number; type: string; label: string; tF?: number; tC?: number; rh?: number; source?: string }>;
    online: boolean;
    apower: number | null;
    voltage: number | null;
    healthScore?: number | null;
    remoteEnabled?: boolean;
    ctClamp?: { amps: number; watts: number } | null;
    isActive?: boolean;
    aiState?: {
      state: string;
      label: string;
      insight: string;
      confidence: string;
      classifiedAt: string;
    } | null;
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

function inferStateFromTemps(supplyF: number, returnF: number, suctionF?: number | null, powerW?: number | null): string {
  const coolingSplit = returnF - supplyF;
  const heatingSplit = supplyF - returnF;
  const absSplit = Math.abs(supplyF - returnF);
  if (absSplit < 3) return "off_or_fan_only";
  if (coolingSplit >= 15) return "cooling";
  if (heatingSplit >= 15) return "heating";
  if (suctionF != null && suctionF < (returnF - 8) && coolingSplit >= 8) return "cooling";
  if (powerW != null && powerW > 200 && absSplit < 15) return "low_split_running";
  return "off_or_fan_only";
}

interface SensorReading {
  role: string;
  label: string;
  value: string;
  numValue: number | null;
  unit: string;
  colorClass: string;
  deviceName: string;
}

interface AiState {
  state: string;
  label: string;
  insight: string;
  confidence: string;
  classifiedAt: string;
}

interface DeviceGroup {
  deviceId: string;
  name: string;
  deviceType?: string;
  online: boolean;
  voltage: number | null;
  power: number | null;
  healthScore: number | null;
  sensors: SensorReading[];
  state: string | null;
  coolingSplit: number | null;
  aiState: AiState | null;
  ctClamp?: { amps: number; watts: number } | null;
}

function extractDeviceGroups(devices: MonitoringEntry["shellyDevices"]): { groups: DeviceGroup[]; anyOnline: boolean; inactiveDevices: { deviceId: string; name: string }[] } {
  if (!devices || devices.length === 0) {
    return { groups: [], anyOnline: false, inactiveDevices: [] };
  }

  const roleLabels: Record<string, string> = { supply: "Supply Air", return: "Return Air", suction: "Suction Line", liquid: "Liquid Line", humidity: "Humidity", total_static: "Total Static", supply_static: "Supply Static", return_static: "Return Static" };
  const roleColors: Record<string, string> = {
    supply: "text-cyan-600 dark:text-cyan-300", return: "text-blue-600 dark:text-blue-300", suction: "text-violet-600 dark:text-violet-300", liquid: "text-teal-600 dark:text-teal-300", humidity: "text-emerald-600 dark:text-emerald-300", total_static: "text-amber-600 dark:text-amber-300", supply_static: "text-amber-600 dark:text-amber-300", return_static: "text-indigo-600 dark:text-indigo-300",
  };
  const arduinoSourceLabels: Record<string, string> = {
    ds18b20: "DS18B20", dht22_temp: "DHT22 Temp", dht22_humidity: "DHT22 Humidity", dht22: "DHT22", bmp280: "BMP280",
    mpxv7002dp: "Static Pressure", transducer: "Pressure",
  };

  let anyOnline = false;
  const groups: DeviceGroup[] = [];

  for (const dev of devices) {
    if (dev.isActive === false) continue;
    if (dev.online) anyOnline = true;
    const isArduino = dev.deviceType?.startsWith("arduino") === true;

    const roles = dev.sensorRoles || {};
    const sensors: SensorReading[] = [];

    for (const s of dev.sensors) {
      const sensorKey = s.type === "static_pressure" ? `static_pressure:${s.id}` : `${s.type === "temperature" ? "temperature" : "humidity"}:${s.id}`;
      const role = roles[sensorKey];

      if (isArduino) {
        const rawLabel = s.label || arduinoSourceLabels[s.source || ""] || s.source || `Sensor ${s.id}`;
        const label = role ? (roleLabels[role] || rawLabel) : rawLabel;
        const isTemp = s.type === "temperature";
        const isStaticP = s.type === "static_pressure";
        const isPressure = s.type === "pressure";
        let numValue: number | null = null;
        let unit = "";
        if (isTemp) {
          numValue = s.tF ?? (s.tC != null ? (s.tC * 9 / 5) + 32 : null);
          unit = "°F";
        } else if (isStaticP) {
          numValue = (s as any).inWC ?? null;
          unit = "inWC";
        } else if (isPressure) {
          numValue = (s as any).psi ?? null;
          unit = "PSI";
        } else {
          numValue = s.rh ?? null;
          unit = "%";
        }
        const value = numValue != null ? (isStaticP ? numValue.toFixed(3) : numValue.toFixed(1)) : "—";
        const color = role ? (roleColors[role] || "text-slate-600 dark:text-slate-300") : "text-slate-600 dark:text-slate-300";
        sensors.push({ role: role || s.source || "sensor", label, value, numValue, unit, colorClass: color, deviceName: dev.name });
      } else {
        if (!role) continue;
        const label = roleLabels[role] || s.label;
        const isTemp = s.type === "temperature";
        const numValue = isTemp ? (s.tF ?? (s.tC != null ? (s.tC * 9 / 5) + 32 : null)) : (s.rh ?? null);
        const value = numValue != null ? numValue.toFixed(1) : "—";
        const unit = isTemp ? "°F" : "%";
        sensors.push({ role, label, value, numValue, unit, colorClass: roleColors[role] || "text-slate-600 dark:text-slate-300", deviceName: dev.name });
      }
    }

    let state: string | null = null;
    let coolingSplit: number | null = null;
    const supplyS = sensors.find(s => s.role === "supply");
    const returnS = sensors.find(s => s.role === "return");
    const suctionS = sensors.find(s => s.role === "suction");

    const isArduinoDev = (dev.deviceType || "").toLowerCase().includes("arduino");
    const devPower = isArduinoDev ? (dev.ctClamp?.watts ?? dev.apower) : dev.apower;

    if (supplyS?.numValue != null && returnS?.numValue != null) {
      state = inferStateFromTemps(supplyS.numValue, returnS.numValue, suctionS?.numValue, devPower);
      coolingSplit = returnS.numValue - supplyS.numValue;
    }

    let lowSplitDetail: string | null = null;
    if (state === "low_split_running" && supplyS?.numValue != null && returnS?.numValue != null) {
      const split = Math.abs(supplyS.numValue - returnS.numValue);
      const supplyWarmer = supplyS.numValue > returnS.numValue;
      const issues: string[] = [];
      if (supplyWarmer) {
        if (split < 8) {
          issues.push("Compressor may not be running or has failed mechanically");
          issues.push("Possible critically low refrigerant charge");
          issues.push("Check contactor, capacitor, and compressor windings");
        } else {
          issues.push("Low refrigerant charge — verify with gauge readings");
          issues.push("Dirty condenser coil reducing system capacity");
          issues.push("Compressor not running at full capacity");
          issues.push("Blower speed set too high for cooling mode");
        }
      } else {
        if (split < 8) {
          issues.push("Heat source may not be firing — check igniter/flame sensor");
          issues.push("Gas valve not opening — check voltage to gas valve");
          issues.push("Defective heat exchanger or heat strips");
        } else {
          issues.push("Weak flame or partially clogged burner");
          issues.push("Dirty air filter restricting airflow over heat exchanger");
          issues.push("Blower running too fast for heating mode");
          issues.push("Check gas pressure at manifold");
        }
      }
      lowSplitDetail = issues.join(" • ");
    }

    const devAiState = dev.aiState ?? null;
    if (devAiState) {
      const aiS = devAiState.state;
      if ((aiS === "heating" || aiS === "cooling") && supplyS?.numValue != null && returnS?.numValue != null) {
        const absSplit = Math.abs(supplyS.numValue - returnS.numValue);
        if (absSplit >= 15) state = aiS;
      } else if (aiS !== "heating" && aiS !== "cooling") {
        state = aiS;
      }
    }

    if (!state && dev.online) {
      state = "idle";
    }

    groups.push({
      deviceId: dev.deviceId,
      name: dev.name,
      deviceType: dev.deviceType,
      online: dev.online,
      voltage: isArduino ? null : dev.voltage,
      power: isArduino ? (dev.ctClamp?.watts ?? dev.apower) : dev.apower,
      healthScore: dev.healthScore ?? null,
      sensors,
      state,
      coolingSplit,
      aiState: devAiState,
      ctClamp: dev.ctClamp ?? null,
      lowSplitDetail,
    });
  }

  const inactiveDevices = devices.filter(d => d.isActive === false).map(d => ({ deviceId: d.deviceId, name: d.name }));
  return { groups, anyOnline, inactiveDevices };
}

function MiniSparkline({ color = "#60a5fa" }: { color?: string }) {
  return (
    <svg viewBox="0 0 80 24" className="w-full h-6 opacity-40" preserveAspectRatio="none">
      <path
        d={`M0 18 Q10 14, 16 16 Q24 18, 32 12 Q40 6, 48 10 Q56 14, 64 8 Q72 4, 80 6`}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d={`M0 18 Q10 14, 16 16 Q24 18, 32 12 Q40 6, 48 10 Q56 14, 64 8 Q72 4, 80 6 L80 24 L0 24 Z`}
        fill={color}
        opacity="0.1"
      />
    </svg>
  );
}

function HeroStatCard({ value, label, gradient, sparkColor }: {
  value: string;
  label: string;
  gradient: string;
  sparkColor: string;
}) {
  return (
    <div className={`relative rounded-xl p-4 overflow-hidden ${gradient}`}>
      <div className="relative z-10">
        <p className="text-2xl font-bold text-white tracking-tight">{value}</p>
        <p className="text-xs text-white/70 font-medium mt-0.5">{label}</p>
      </div>
      <div className="absolute bottom-0 left-0 right-0">
        <MiniSparkline color={sparkColor} />
      </div>
    </div>
  );
}

function SensorTile({ label, value, unit, colorClass, icon }: {
  label: string;
  value: string;
  unit: string;
  colorClass: string;
  icon: string;
}) {
  const iconMap: Record<string, string> = {
    supply: "🌬️", return: "🔄", suction: "❄️", liquid: "💧", humidity: "💦",
  };
  return (
    <div className="bg-muted/60 dark:bg-slate-800/60 rounded-lg p-3 border border-border/50 dark:border-slate-700/50 backdrop-blur-sm">
      <div className="flex items-center gap-1.5 mb-1">
        <span className="text-sm">{iconMap[icon] || "🌡️"}</span>
        <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">{label}</span>
      </div>
      <p className={`text-xl font-bold tabular-nums ${colorClass}`}>
        {value}<span className="text-xs text-muted-foreground font-normal ml-0.5">{unit}</span>
      </p>
    </div>
  );
}

function calcLiveEer(tonnage: number | null, power: number | null): number | null {
  if (!tonnage || !power || power <= 50) return null;
  return (tonnage * 12000) / power;
}

function DeviceSection({ group, customerId, tonnage, ratedSeer, onToggleActive }: { group: DeviceGroup; customerId: number; tonnage: number | null; ratedSeer: string | null; onToggleActive?: (deviceId: string, active: boolean) => void }) {
  const isCooling = group.state === "cooling";
  const isHeating = group.state === "heating";

  let splitStatus = "";
  if (isCooling && group.coolingSplit != null) {
    splitStatus = group.coolingSplit >= 16 && group.coolingSplit <= 22 ? "Normal" : group.coolingSplit >= 10 ? "Watch" : "Alert";
  }

  const stateLabels: Record<string, string> = {
    cooling: "Cooling", heating: "Heating", off_or_fan_only: "Idle / Fan", fan_only: "Fan Only",
    defrost: "Defrost", startup: "Startup", overheat_alert: "OVERHEAT",
    running_high: "Running — High Load", running: "Running", running_unknown: "Running",
    standby: "Standby", idle: "Idle", unknown: "Active",
    low_split_running: "Low Split",
  };
  const aiLabel = group.aiState?.label;
  const sanitizedAiLabel = aiLabel && !/insufficient|unknown|unavailable|cannot|missing/i.test(aiLabel) ? aiLabel : null;
  const stateLabel = (group.state === "low_split_running") ? "Low Split" : sanitizedAiLabel || (group.state ? stateLabels[group.state] || group.state : null);
  const activeStates = ["cooling", "heating", "running_high", "running", "running_unknown", "startup", "defrost"];
  const warningStates = ["standby", "fan_only", "off_or_fan_only", "overheat_alert", "low_split_running"];
  const stateGradient = isCooling ? "from-blue-600 to-cyan-500"
    : isHeating ? "from-orange-600 to-amber-500"
    : group.state === "overheat_alert" ? "from-red-600 to-red-500"
    : group.state === "defrost" ? "from-purple-600 to-violet-500"
    : group.state === "startup" ? "from-cyan-600 to-blue-500"
    : activeStates.includes(group.state || "") ? "from-emerald-600 to-green-500"
    : warningStates.includes(group.state || "") ? "from-amber-600 to-yellow-500"
    : "from-slate-600 to-slate-500";

  const liveEer = calcLiveEer(tonnage, group.power);
  const ratedNum = parseFloat(ratedSeer || "0");
  const eerColor = liveEer != null
    ? liveEer >= ratedNum * 0.8 ? "text-emerald-400" : liveEer >= ratedNum * 0.6 ? "text-amber-400" : "text-red-400"
    : "text-slate-500";

  return (
    <div className="px-4 pb-3">
      <div className="flex items-center gap-2 mb-2">
        <Monitor className="w-3.5 h-3.5 text-muted-foreground" />
        <span className="text-[11px] font-semibold text-foreground/80 dark:text-slate-300 uppercase tracking-wider">{group.name}</span>
        {group.online ? (
          <span className="flex items-center gap-1 text-[9px] font-medium text-emerald-400 ml-auto">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Live
          </span>
        ) : (
          <span className="flex items-center gap-1 text-[9px] font-medium text-muted-foreground ml-auto">
            <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" />
            Last Known
          </span>
        )}
        {stateLabel && (
          <span className={`text-[9px] font-semibold text-white px-1.5 py-0.5 rounded-full bg-gradient-to-r ${stateGradient}`}>
            {stateLabel}
          </span>
        )}
        {group.aiState?.confidence && (
          <span className={`text-[8px] px-1 py-0.5 rounded ${
            group.aiState.confidence === "high" ? "text-emerald-400 bg-emerald-400/10" :
            group.aiState.confidence === "medium" ? "text-amber-400 bg-amber-400/10" :
            "text-muted-foreground bg-muted"
          }`}>AI</span>
        )}
        {onToggleActive && (
          <button
            onClick={(e) => { e.stopPropagation(); onToggleActive(group.deviceId, false); }}
            className="ml-1 p-0.5 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition-colors"
            title="Disable device monitoring"
            data-testid={`button-disable-device-${group.deviceId}`}
          >
            <EyeOff className="w-3 h-3" />
          </button>
        )}
      </div>

      {group.aiState?.insight && (
        <p className="text-[10px] text-muted-foreground italic mb-2 px-0.5 leading-tight" data-testid={`ai-insight-${group.deviceId}`}>
          {group.aiState.insight}
        </p>
      )}

      {group.state === "low_split_running" && group.lowSplitDetail && (
        <div className="mb-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/30" data-testid={`low-split-alert-${group.deviceId}`}>
          <div className="flex items-center gap-1.5 mb-1">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
            <span className="text-[11px] font-semibold text-amber-500">Low Temperature Split — System Drawing Power</span>
          </div>
          <p className="text-[10px] text-amber-400/80 leading-relaxed">
            {group.lowSplitDetail}
          </p>
        </div>
      )}

      {group.sensors.length > 0 && (
        <div className="grid grid-cols-2 gap-2" data-testid={`sensor-grid-${customerId}-${group.deviceId}`}>
          {group.sensors.map((s, i) => (
            <SensorTile
              key={i}
              label={s.label}
              value={s.value}
              unit={s.unit}
              colorClass={s.colorClass}
              icon={s.role}
            />
          ))}
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap mt-2">
        {liveEer != null && (
          <div className={`flex items-center gap-1.5 text-xs font-bold ${eerColor}`} data-testid={`eer-live-${customerId}-${group.deviceId}`}>
            <Gauge className="w-3.5 h-3.5" />
            EER {liveEer.toFixed(1)}
            {ratedSeer && <span className="text-[10px] opacity-60 font-normal">/ {ratedSeer} rated</span>}
          </div>
        )}
        {liveEer == null && tonnage && group.power != null && group.power <= 50 && (
          <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <Gauge className="w-3 h-3" />
            Idle — EER at runtime
          </div>
        )}
        {group.coolingSplit != null && (
          <div className={`flex items-center gap-1.5 text-xs font-semibold ${
            splitStatus === "Normal" ? "text-emerald-400" : splitStatus === "Watch" ? "text-amber-400" : "text-red-400"
          }`}>
            {isCooling ? <TrendingDown className="w-3.5 h-3.5" /> : <TrendingUp className="w-3.5 h-3.5" />}
            ΔT {Math.abs(group.coolingSplit).toFixed(1)}°F
            <span className="text-[10px] opacity-70 font-normal ml-0.5">{splitStatus}</span>
          </div>
        )}
        {group.voltage != null && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Zap className="w-3 h-3 text-amber-500 dark:text-amber-400" />
            {group.voltage.toFixed(1)}V
          </div>
        )}
        {group.power != null && group.power > 0 && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Activity className="w-3 h-3 text-blue-500 dark:text-blue-400" />
            {group.power.toFixed(0)}W{group.deviceType?.startsWith("arduino") ? " (CT)" : ""}
          </div>
        )}
        {group.deviceType?.startsWith("arduino") && group.ctClamp && group.ctClamp.amps > 0 && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Zap className="w-3 h-3 text-purple-500 dark:text-purple-400" />
            {group.ctClamp.amps.toFixed(2)}A
          </div>
        )}
        {group.healthScore != null && (
          <div className={`flex items-center gap-1 text-xs font-medium ${group.healthScore >= 80 ? "text-emerald-400" : group.healthScore >= 60 ? "text-amber-400" : "text-red-400"}`}>
            {group.healthScore >= 80 ? <ShieldCheck className="w-3 h-3" /> : <ShieldAlert className="w-3 h-3" />}
            {group.healthScore}%
          </div>
        )}
      </div>
    </div>
  );
}

function CustomerDashCard({ entry, onNavigate }: { entry: MonitoringEntry; onNavigate: () => void }) {
  const [, nav] = useLocation();
  const [expanded, setExpanded] = useState(false);
  const { toast } = useToast();
  const { customer, operatingGrade, equipment } = entry;
  const { groups, anyOnline, inactiveDevices } = extractDeviceGroups(entry.shellyDevices);

  const toggleDeviceMutation = useMutation({
    mutationFn: async ({ deviceId, active }: { deviceId: string; active: boolean }) => {
      await apiRequest("PATCH", `/api/shelly/devices/${deviceId}`, { isActive: active ? "true" : "false" });
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers/monitoring"] });
      toast({ title: variables.active ? "Device enabled" : "Device disabled", description: variables.active ? "Device is now visible in monitoring." : "Device hidden from monitoring." });
    },
  });

  const handleToggleActive = (deviceId: string, active: boolean) => {
    toggleDeviceMutation.mutate({ deviceId, active });
  };

  const equipDesc = equipment.length > 0
    ? [equipment[0].make, equipment[0].model].filter(Boolean).join(" ") || equipment[0].unitType || "HVAC System"
    : "HVAC System";

  const gradePercent = operatingGrade != null ? (operatingGrade / 10) * 100 : 0;
  const gradeStroke = operatingGrade != null
    ? operatingGrade >= 8 ? "#34d399" : operatingGrade >= 6 ? "#fbbf24" : operatingGrade >= 4 ? "#fb923c" : "#f87171"
    : "#475569";

  const tonnage = equipment.find(eq => eq.nominalTonnage)?.nominalTonnage ?? null;
  const ratedSeer = equipment.find(eq => eq.seerRating)?.seerRating ?? null;

  const totalPower = groups.reduce((sum, g) => sum + (g.power ?? 0), 0);
  const bestEer = calcLiveEer(tonnage, totalPower > 50 ? totalPower : null);
  const ratedNum = parseFloat(ratedSeer || "0");
  const eerColor = bestEer != null
    ? bestEer >= ratedNum * 0.8 ? "text-emerald-400" : bestEer >= ratedNum * 0.6 ? "text-amber-400" : "text-red-400"
    : "text-slate-500";

  const allSensors = groups.flatMap(g => g.sensors);
  const primaryGroup = groups.find(g => g.state) ?? null;
  const anyState = primaryGroup?.state ?? null;
  const primaryAi = primaryGroup?.aiState ?? groups.find(g => g.aiState)?.aiState ?? null;
  const custStateLabels: Record<string, string> = {
    cooling: "Cooling", heating: "Heating", off_or_fan_only: "Idle / Fan", fan_only: "Fan Only",
    defrost: "Defrost", startup: "Startup", overheat_alert: "OVERHEAT",
    running_high: "Running", running: "Running", running_unknown: "Running",
    standby: "Standby", idle: "Idle", unknown: "Active",
    low_split_running: "Low Split",
  };
  const custAiLabel = primaryAi?.label;
  const sanitizedCustAiLabel = custAiLabel && !/insufficient|unknown|unavailable|cannot|missing/i.test(custAiLabel) ? custAiLabel : null;
  const stateLabel = (anyState === "low_split_running") ? "Low Split" : sanitizedCustAiLabel || (anyState ? custStateLabels[anyState] || null : null);
  const activeStates = ["cooling", "heating", "running_high", "running", "running_unknown", "startup", "defrost"];
  const stateGradient = anyState === "cooling" ? "from-blue-600 to-cyan-500"
    : anyState === "heating" ? "from-orange-600 to-amber-500"
    : anyState === "low_split_running" ? "from-amber-600 to-yellow-500"
    : anyState === "overheat_alert" ? "from-red-600 to-red-500"
    : anyState === "defrost" ? "from-purple-600 to-violet-500"
    : activeStates.includes(anyState || "") ? "from-emerald-600 to-green-500"
    : anyState === "standby" || anyState === "fan_only" ? "from-amber-600 to-yellow-500"
    : "from-slate-600 to-slate-500";

  return (
    <div
      className="rounded-2xl bg-card border border-border overflow-hidden group hover:border-border/80 transition-all duration-300 shadow-lg dark:bg-gradient-to-br dark:from-slate-900 dark:via-slate-800/95 dark:to-slate-900 dark:border-slate-700/50 dark:hover:border-slate-600/70 dark:shadow-black/20"
      data-testid={`card-monitor-${customer.id}`}
    >
      <div
        className="p-4 pb-3 cursor-pointer"
        onClick={() => setExpanded(!expanded)}
        data-testid={`button-expand-${customer.id}`}
      >
        <div className="flex items-start justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3
                className="font-bold text-base text-foreground truncate hover:text-violet-500 dark:hover:text-violet-300 hover:underline transition-colors"
                data-testid={`text-customer-name-${customer.id}`}
                onClick={(e) => { e.stopPropagation(); nav(`/customers/${customer.id}`); }}
              >
                {customer.name}
              </h3>
              {anyOnline ? (
                <span className="flex items-center gap-1 text-[10px] font-medium text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Live
                </span>
              ) : (
                <span className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" />
                  Offline
                </span>
              )}
              {stateLabel && (
                <span className={`text-[9px] font-semibold text-white px-1.5 py-0.5 rounded-full bg-gradient-to-r ${stateGradient}`}>
                  {stateLabel}
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">{equipDesc}</p>
            <div className="flex items-center gap-3 mt-1 text-[10px] text-muted-foreground">
              <span>{groups.length} monitor{groups.length !== 1 ? "s" : ""}</span>
              <span>{allSensors.length} sensor{allSensors.length !== 1 ? "s" : ""}</span>
              {bestEer != null && (
                <span className={`font-bold flex items-center gap-0.5 ${eerColor}`}>
                  <Gauge className="w-3 h-3" />
                  EER {bestEer.toFixed(1)}
                </span>
              )}
              {bestEer == null && tonnage && totalPower <= 50 && (
                <span className="flex items-center gap-0.5 text-muted-foreground">
                  <Gauge className="w-3 h-3" />
                  Idle
                </span>
              )}
              {operatingGrade != null && (
                <span className={`font-medium ${getGradeColor(operatingGrade)}`}>
                  {getGradeLabel(operatingGrade)}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-3">
            <div className="relative w-12 h-12" data-testid={`gauge-grade-${customer.id}`}>
              <svg viewBox="0 0 36 36" className="w-full h-full transform -rotate-90">
                <circle cx="18" cy="18" r="14" fill="none" className="stroke-muted" strokeWidth="3" />
                <circle
                  cx="18" cy="18" r="14" fill="none"
                  stroke={gradeStroke}
                  strokeWidth="3"
                  strokeDasharray={`${gradePercent * 0.88} 88`}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className={`text-sm font-bold ${operatingGrade != null ? getGradeColor(operatingGrade) : "text-muted-foreground"}`}>
                  {operatingGrade ?? "—"}
                </span>
              </div>
            </div>
            {expanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </div>
        </div>
      </div>

      {expanded && (
        <>
          {groups.length > 1 && <div className="mx-4 border-t border-border/40" />}

          {groups.map((group, idx) => (
            <div key={group.deviceId}>
              {idx > 0 && <div className="mx-4 border-t border-dashed border-border/30 my-1" />}
              <DeviceSection group={group} customerId={customer.id} tonnage={tonnage} ratedSeer={ratedSeer} onToggleActive={handleToggleActive} />
            </div>
          ))}

          {inactiveDevices.length > 0 && (
            <div className="px-4 py-2 border-t border-border/30">
              <p className="text-[10px] text-muted-foreground mb-1.5 uppercase tracking-wider font-medium">Disabled Devices</p>
              {inactiveDevices.map(d => (
                <div key={d.deviceId} className="flex items-center gap-2 py-1">
                  <EyeOff className="w-3 h-3 text-muted-foreground" />
                  <span className="text-[11px] text-muted-foreground">{d.name}</span>
                  <button
                    onClick={() => handleToggleActive(d.deviceId, true)}
                    className="ml-auto text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 transition-colors"
                    data-testid={`button-enable-device-${d.deviceId}`}
                  >
                    Enable
                  </button>
                </div>
              ))}
            </div>
          )}

          <div
            className="px-4 py-2 flex items-center justify-center gap-1.5 border-t border-border/30 cursor-pointer hover:bg-muted/50 transition-colors"
            onClick={onNavigate}
            data-testid={`link-device-monitor-${customer.id}`}
          >
            <span className="text-[11px] text-muted-foreground font-medium">View Device Monitor</span>
            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
          </div>
        </>
      )}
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

  const online = monitoredCustomers.filter(e => {
    const { anyOnline } = extractDeviceGroups(e.shellyDevices);
    return anyOnline;
  }).length;
  const good = monitoredCustomers.filter(e => e.operatingGrade != null && e.operatingGrade >= 7).length;
  const warnings = monitoredCustomers.filter(e => e.operatingGrade != null && e.operatingGrade < 5).length;

  const filtered = monitoredCustomers.filter((entry) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      entry.customer.name.toLowerCase().includes(q) ||
      (entry.customer.address || "").toLowerCase().includes(q) ||
      entry.equipment.some(eq => (eq.make || "").toLowerCase().includes(q) || (eq.model || "").toLowerCase().includes(q))
    );
  });

  const sorted = [...filtered].sort((a, b) => (a.operatingGrade ?? -1) - (b.operatingGrade ?? -1));

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2 text-foreground" data-testid="text-monitoring-title">
            <Monitor className="w-5 h-5" />
            Live Monitoring
          </h1>
          <p className="text-[11px] text-muted-foreground mt-0.5">Real-time HVAC system health</p>
        </div>
        <Badge variant="outline" className="text-[10px]">
          <Signal className="w-3 h-3 mr-1" />
          Auto-refresh 10s
        </Badge>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-20 rounded-xl" />)}
          </div>
          {[1, 2].map(i => <Skeleton key={i} className="h-56 rounded-2xl" />)}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="dashboard-stats">
            <HeroStatCard
              value={`${monitoredCustomers.length}`}
              label="Total Systems"
              gradient="bg-gradient-to-br from-violet-600 to-purple-700"
              sparkColor="#c4b5fd"
            />
            <HeroStatCard
              value={`${online}/${monitoredCustomers.length}`}
              label="Online Now"
              gradient="bg-gradient-to-br from-emerald-600 to-teal-700"
              sparkColor="#6ee7b7"
            />
            <HeroStatCard
              value={`${good}`}
              label="Running Good"
              gradient="bg-gradient-to-br from-blue-600 to-indigo-700"
              sparkColor="#93c5fd"
            />
            <HeroStatCard
              value={`${warnings}`}
              label="Need Attention"
              gradient="bg-gradient-to-br from-orange-600 to-rose-700"
              sparkColor="#fdba74"
            />
          </div>

          {monitoredCustomers.length > 3 && (
            <div className="relative">
              <input
                type="text"
                placeholder="Search customers..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/50"
                data-testid="input-search-monitoring"
              />
            </div>
          )}

          <div className="space-y-3" data-testid="customer-cards">
            {sorted.map(entry => (
              <CustomerDashCard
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
            <div className="rounded-2xl bg-muted/50 border border-border/50 p-8 text-center">
              <Monitor className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">No monitored systems found</p>
              <p className="text-xs text-muted-foreground/70 mt-1">Add Shelly devices to customers to enable monitoring</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
