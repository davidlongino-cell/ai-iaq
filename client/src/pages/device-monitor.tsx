import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link } from "wouter";
import { useGoBack } from "@/hooks/use-go-back";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ArrowLeft,
  Wifi,
  WifiOff,
  Zap,
  Thermometer,
  TrendingUp,
  BarChart3,
  Activity,
  Clock,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Wind,
  Flame,
  Gauge,
  Brain,
  Sparkles,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest, queryClient, resolveUrl } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { ShellyDevice, PredictiveAlert, PredictiveBaseline, PredictiveSnapshot } from "@shared/schema";

interface HealthData {
  healthScore: number;
  deviceName: string;
  activeAlerts: PredictiveAlert[];
  alertCounts: { critical: number; high: number; medium: number; low: number };
}

function HealthScoreRing({ score, size = 80 }: { score: number; size?: number }) {
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = (score / 100) * circumference;
  const strokeColor = score >= 80 ? "#10b981" : score >= 60 ? "#f59e0b" : score >= 40 ? "#f97316" : "#ef4444";
  const label = score >= 80 ? "Healthy" : score >= 60 ? "Fair" : score >= 40 ? "Degraded" : "Critical";

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="transform -rotate-90">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" className="text-muted/30" strokeWidth={5} />
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={strokeColor} strokeWidth={5} strokeDasharray={`${progress} ${circumference - progress}`} strokeLinecap="round" />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold" style={{ color: strokeColor }}>{score}</span>
        </div>
      </div>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
    </div>
  );
}

function SpeedGauge({ value, max, label, unit, color = "#60a5fa", size = 90 }: { value: number; max: number; label: string; unit: string; color?: string; size?: number }) {
  const clampedValue = Math.min(value, max);
  const percent = max > 0 ? clampedValue / max : 0;
  const radius = (size - 10) / 2;
  const halfCircumference = Math.PI * radius;
  const dashOffset = halfCircumference * (1 - percent);

  const tickCount = 5;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const angle = Math.PI + (Math.PI * i) / tickCount;
    const innerR = radius - 6;
    return {
      x1: size / 2 + Math.cos(angle) * radius,
      y1: size / 2 + Math.sin(angle) * radius,
      x2: size / 2 + Math.cos(angle) * innerR,
      y2: size / 2 + Math.sin(angle) * innerR,
      labelVal: ((max * i) / tickCount).toFixed(0),
      lx: size / 2 + Math.cos(angle) * (innerR - 8),
      ly: size / 2 + Math.sin(angle) * (innerR - 8),
    };
  });

  const needleAngle = Math.PI + Math.PI * percent;
  const needleLen = radius - 14;
  const nx = size / 2 + Math.cos(needleAngle) * needleLen;
  const ny = size / 2 + Math.sin(needleAngle) * needleLen;

  return (
    <div className="flex flex-col items-center" data-testid={`gauge-${label.toLowerCase().replace(/\s/g, "-")}`}>
      <svg width={size} height={size * 0.62} viewBox={`0 0 ${size} ${size * 0.62}`} className="overflow-visible">
        <circle
          cx={size / 2} cy={size / 2}
          r={radius} fill="none"
          stroke="currentColor" className="text-muted/20"
          strokeWidth={6}
          strokeDasharray={`${halfCircumference} ${halfCircumference}`}
          strokeDashoffset={0}
          transform={`rotate(180, ${size / 2}, ${size / 2})`}
          strokeLinecap="round"
        />
        <circle
          cx={size / 2} cy={size / 2}
          r={radius} fill="none"
          stroke={color}
          strokeWidth={6}
          strokeDasharray={`${halfCircumference} ${halfCircumference}`}
          strokeDashoffset={dashOffset}
          transform={`rotate(180, ${size / 2}, ${size / 2})`}
          strokeLinecap="round"
          className="transition-all duration-700 ease-out"
        />
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="currentColor" className="text-muted-foreground/30" strokeWidth={1} />
            <text x={t.lx} y={t.ly} textAnchor="middle" dominantBaseline="middle" fill="currentColor" className="text-muted-foreground/50" fontSize={7}>{t.labelVal}</text>
          </g>
        ))}
        <line x1={size / 2} y1={size / 2} x2={nx} y2={ny} stroke={color} strokeWidth={2} strokeLinecap="round" />
        <circle cx={size / 2} cy={size / 2} r={3} fill={color} />
      </svg>
      <div className="text-center -mt-1">
        <div className="text-base font-bold tabular-nums" style={{ color }}>{value > 0 ? value.toFixed(value < 10 ? 2 : value < 100 ? 1 : 0) : "0"}<span className="text-[10px] font-normal text-muted-foreground ml-0.5">{unit}</span></div>
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-medium mt-0.5">{label}</div>
      </div>
    </div>
  );
}

function getSeverityColor(severity: string) {
  switch (severity) {
    case "critical": return "bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400";
    case "high": return "bg-orange-500/10 border-orange-500/30 text-orange-600 dark:text-orange-400";
    case "medium": return "bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400";
    case "low": return "bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400";
    default: return "bg-muted text-muted-foreground";
  }
}

function getSeverityBadgeVariant(severity: string) {
  switch (severity) {
    case "critical": return "bg-red-500/15 border-red-500/40 text-red-700 dark:text-red-300";
    case "high": return "bg-orange-500/15 border-orange-500/40 text-orange-700 dark:text-orange-300";
    case "medium": return "bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300";
    case "low": return "bg-blue-500/15 border-blue-500/40 text-blue-700 dark:text-blue-300";
    default: return "bg-muted text-muted-foreground";
  }
}

type TimeRange = "1h" | "6h" | "24h" | "7d" | "30d";

const rangeToHours: Record<TimeRange, number> = {
  "1h": 1,
  "6h": 6,
  "24h": 24,
  "7d": 168,
  "30d": 720,
};

export default function DeviceMonitor() {
  const params = useParams<{ id: string }>();
  const [timeRange, setTimeRange] = useState<TimeRange>("24h");
  const goBack = useGoBack("/monitoring");
  const { toast } = useToast();

  const { data: device, isLoading: deviceLoading } = useQuery<ShellyDevice | null>({
    queryKey: ["/api/shelly/devices", params.id],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/shelly/devices/${params.id}`));
      if (res.status === 404) return null;
      return res.json();
    },
  });

  const { data: allDevices } = useQuery<ShellyDevice[]>({
    queryKey: ["/api/shelly/devices"],
  });

  const siblingDevices = (allDevices || []).filter(d => d.customerId === device?.customerId && d.id !== device?.id);

  const { data: readings, isLoading: readingsLoading } = useQuery<any[]>({
    queryKey: ["/api/shelly/devices", params.id, "readings", timeRange],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/shelly/devices/${params.id}/readings?hours=${rangeToHours[timeRange]}`));
      return res.json();
    },
    refetchInterval: 10000,
    enabled: !!device,
  });

  const { data: healthData } = useQuery<HealthData>({
    queryKey: ["/api/predictive/health", params.id],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/predictive/health/${params.id}`));
      if (!res.ok) return null;
      return res.json();
    },
    refetchInterval: 10000,
    enabled: !!device,
  });

  const { data: baselines } = useQuery<PredictiveBaseline[]>({
    queryKey: ["/api/predictive/baselines", params.id],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/predictive/baselines/${params.id}`));
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!device,
  });

  const { data: snapshots } = useQuery<PredictiveSnapshot[]>({
    queryKey: ["/api/predictive/snapshots", params.id],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/predictive/snapshots/${params.id}?hours=24`));
      if (!res.ok) return [];
      return res.json();
    },
    refetchInterval: 60000,
    enabled: !!device,
  });

  const resolveMutation = useMutation({
    mutationFn: async (alertId: string) => {
      await apiRequest("PATCH", `/api/predictive/alerts/${alertId}/resolve`, {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/predictive/health", params.id] });
    },
  });

  const localPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const doLocalPoll = useCallback(async () => {
    if (!device || !device.deviceIp) return;
    if (device.deviceType?.startsWith("arduino")) return;
    if (device.cloudEnabled === "true" && device.cloudDeviceId) return;
    try {
      const rpcUrl = `http://${device.deviceIp}/rpc/Shelly.GetStatus`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(rpcUrl, { signal: controller.signal });
      clearTimeout(timeout);
      if (!res.ok) return;
      const statusData = await res.json();
      const switchData = statusData["switch:0"] || {};
      const sensors: any[] = [];
      for (const [key, value] of Object.entries(statusData)) {
        if (key.startsWith("temperature:")) {
          const sId = parseInt(key.split(":")[1]);
          sensors.push({ id: sId, type: "temperature", label: `Sensor ${sId}`, tC: (value as any)?.tC ?? null, tF: (value as any)?.tF ?? null, rh: null });
        }
        if (key.startsWith("humidity:")) {
          const sId = parseInt(key.split(":")[1]);
          sensors.push({ id: sId, type: "humidity", label: `Humidity ${sId}`, tC: null, tF: null, rh: (value as any)?.rh ?? null });
        }
        if (key.startsWith("dht:")) {
          const sId = parseInt(key.split(":")[1]);
          const v = value as any;
          if (v?.tC != null || v?.tF != null) {
            sensors.push({ id: 200 + sId, type: "temperature", label: `DHT Temp ${sId}`, tC: v.tC ?? null, tF: v.tF ?? null, rh: null });
          }
          if (v?.rh != null) {
            sensors.push({ id: 300 + sId, type: "humidity", label: `DHT Humidity ${sId}`, tC: null, tF: null, rh: v.rh });
          }
        }
      }
      await apiRequest("POST", "/api/shelly/readings/log", {
        deviceId: device.id,
        customerId: device.customerId,
        apower: switchData.apower ?? 0,
        voltage: switchData.voltage ?? 0,
        current: switchData.current ?? 0,
        energyTotal: switchData.aenergy?.total ?? 0,
        deviceTempC: switchData.temperature?.tC ?? null,
        sensorData: sensors,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices", params.id] });
    } catch {
    }
  }, [device, params.id]);

  useEffect(() => {
    if (!device || !device.deviceIp) return;
    if (device.cloudEnabled === "true" && device.cloudDeviceId) return;
    doLocalPoll();
    localPollRef.current = setInterval(doLocalPoll, 15000);
    return () => {
      if (localPollRef.current) clearInterval(localPollRef.current);
    };
  }, [device?.id, device?.cloudEnabled, device?.deviceIp, doLocalPoll]);

  const [monitorAiAnalysis, setMonitorAiAnalysis] = useState<any>(null);
  const [monitorAiLoading, setMonitorAiLoading] = useState(false);
  const [selectedBaselineId, setSelectedBaselineId] = useState<string>("");

  const { data: availableBaselines, isLoading: baselinesLoading } = useQuery<any[]>({
    queryKey: ["/api/monitoring/baselines", params.id],
    enabled: !!params.id,
  });

  useEffect(() => {
    setSelectedBaselineId("");
    setMonitorAiAnalysis(null);
  }, [params.id]);

  const handleMonitorAiAnalysis = async (baselineId?: string) => {
    if (!device) return;
    setMonitorAiLoading(true);
    try {
      const bid = baselineId || selectedBaselineId;
      const url = bid
        ? resolveUrl(`/api/monitoring/ai-analysis/${params.id}?baselineId=${bid}`)
        : resolveUrl(`/api/monitoring/ai-analysis/${params.id}`);
      const res = await fetch(url);
      if (!res.ok) throw new Error("Analysis failed");
      const data = await res.json();
      setMonitorAiAnalysis(data);
    } catch (err: any) {
      toast({ title: "AI Analysis Failed", description: err.message || "Could not run analysis", variant: "destructive" });
    } finally {
      setMonitorAiLoading(false);
    }
  };

  const isArduino = device?.deviceType?.startsWith("arduino") === true;
  const lastStatus = device?.lastStatus as any;
  const isOnline = lastStatus?.online === true;

  const chartData = (readings || []).map((r: any) => ({
    time: new Date(r.createdAt).getTime(),
    power: r.apower ?? 0,
    voltage: r.voltage ?? 0,
    current: r.current ?? 0,
    deviceTemp: r.deviceTempC != null ? ((r.deviceTempC * 9 / 5) + 32) : null,
  }));

  const sensorChartData = (readings || []).filter((r: any) => r.sensorData?.length > 0).map((r: any) => {
    const point: any = { time: new Date(r.createdAt).getTime() };
    (r.sensorData as any[]).forEach((s: any) => {
      if (s.type === "temperature") {
        point[s.label || `Sensor ${s.id}`] = s.tF ?? (s.tC != null ? (s.tC * 9 / 5) + 32 : null);
      } else if (s.type === "humidity") {
        point[`${s.label || `Humidity ${s.id}`} (RH%)`] = s.rh;
      } else if (s.type === "static_pressure") {
        point[`${s.label || "Static Pressure"} (inWC)`] = s.inWC;
      } else if (s.type === "pressure") {
        point[`${s.label || "Pressure"} (PSI)`] = s.psi;
      }
    });
    return point;
  });

  const sensorKeys = new Set<string>();
  sensorChartData.forEach((d: any) => {
    Object.keys(d).filter(k => k !== "time").forEach(k => sensorKeys.add(k));
  });

  const stats = {
    avgPower: chartData.length > 0 ? chartData.reduce((a: number, c: any) => a + c.power, 0) / chartData.length : 0,
    maxPower: chartData.length > 0 ? Math.max(...chartData.map((c: any) => c.power)) : 0,
    minVoltage: (() => { const vols = chartData.map((c: any) => c.voltage).filter((v: number) => v > 0); return vols.length > 0 ? Math.min(...vols) : 0; })(),
    maxVoltage: chartData.length > 0 ? Math.max(...chartData.map((c: any) => c.voltage)) : 0,
    maxCurrent: chartData.length > 0 ? Math.max(...chartData.map((c: any) => c.current)) : 0,
    dataPoints: chartData.length,
  };

  if (deviceLoading) {
    return (
      <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!device) {
    return (
      <div className="p-4 md:p-6 max-w-4xl mx-auto text-center">
        <p className="text-muted-foreground">Device not found</p>
        <Button variant="outline" className="mt-4" onClick={goBack} data-testid="button-back">Back to Monitoring</Button>
      </div>
    );
  }

  const formatTime = (v: number) => {
    const d = new Date(v);
    if (timeRange === "1h" || timeRange === "6h") return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (timeRange === "24h") return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return `${d.getMonth() + 1}/${d.getDate()} ${d.toLocaleTimeString([], { hour: "numeric" })}`;
  };

  const sensorColors = ["#3b82f6", "#ef4444", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4"];

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={goBack} data-testid="button-back">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-extrabold flex items-center gap-2" data-testid="text-device-name">
            <Activity className="w-5 h-5" />
            {device.name}
          </h1>
          <div className="text-sm text-muted-foreground flex items-center gap-2">
            {device.deviceIp}
            {isOnline ? (
              <Badge variant="outline" className="text-[10px] bg-emerald-500/10 border-emerald-500/30 text-emerald-600">
                <Wifi className="w-3 h-3 mr-0.5" /> Online
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[10px] bg-red-500/10 border-red-500/30 text-red-600">
                <WifiOff className="w-3 h-3 mr-0.5" /> Offline
              </Badge>
            )}
          </div>
        </div>
      </div>

      {siblingDevices.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="sibling-devices">
          {siblingDevices.map(sd => {
            const sdStatus = sd.lastStatus as any;
            const sdOnline = sdStatus?.online === true;
            return (
              <Link key={sd.id} href={`/monitoring/${sd.id}`}>
                <Button variant="outline" size="sm" className="text-xs h-7 gap-1" data-testid={`button-switch-device-${sd.id}`}>
                  {sdOnline ? <Wifi className="w-3 h-3 text-emerald-500" /> : <WifiOff className="w-3 h-3 text-red-400" />}
                  {sd.name}
                </Button>
              </Link>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5" data-testid="time-range-buttons">
        {(["1h", "6h", "24h", "7d", "30d"] as TimeRange[]).map(range => (
          <Button
            key={range}
            variant={timeRange === range ? "default" : "outline"}
            size="sm"
            className="text-xs h-7 px-3"
            onClick={() => setTimeRange(range)}
            data-testid={`button-range-${range}`}
          >
            {range}
          </Button>
        ))}
      </div>

      {lastStatus && (() => {
        const power = lastStatus.apower ?? 0;
        const pollAt = lastStatus.lastPollAt ? new Date(lastStatus.lastPollAt) : null;
        const pollAgo = pollAt ? Math.round((Date.now() - pollAt.getTime()) / 1000) : null;
        const relayOn = lastStatus.relayOn === true;
        const aiState = lastStatus.aiState as { state: string; label: string; insight: string; confidence: string } | null;

        const activeAiStates = ["cooling", "heating", "running", "running_unknown", "startup", "defrost"];
        const warningAiStates = ["standby", "fan_only", "overheat_alert"];

        let systemState = "Idle";
        let stateColor = "text-muted-foreground";
        let stateBg = "bg-muted/30";
        let stateIcon = "⏸";

        if (!isOnline) {
          systemState = "Offline";
          stateColor = "text-red-500";
          stateBg = "bg-red-500/10";
          stateIcon = "🔴";
        } else if (aiState) {
          systemState = aiState.label;
          if (aiState.state === "overheat_alert") {
            stateColor = "text-red-500"; stateBg = "bg-red-500/10"; stateIcon = "🔴";
          } else if (activeAiStates.includes(aiState.state)) {
            stateColor = "text-emerald-600"; stateBg = "bg-emerald-500/10"; stateIcon = "🟢";
          } else if (warningAiStates.includes(aiState.state)) {
            stateColor = "text-yellow-600"; stateBg = "bg-yellow-500/10"; stateIcon = "🟡";
          } else if (aiState.state === "idle") {
            stateColor = "text-muted-foreground"; stateBg = "bg-muted/30"; stateIcon = "⚪";
          } else {
            stateColor = "text-emerald-600"; stateBg = "bg-emerald-500/10"; stateIcon = "🟢";
          }
        } else {
          systemState = "Awaiting AI Classification";
          stateColor = "text-muted-foreground";
          stateBg = "bg-muted/30";
          stateIcon = "⏸";
        }

        const formatPollAgo = (s: number) => {
          if (s < 60) return `${s}s ago`;
          if (s < 3600) return `${Math.floor(s / 60)}m ago`;
          return `${Math.floor(s / 3600)}h ago`;
        };

        return (
          <Card className={`border ${isOnline ? "border-emerald-500/30" : "border-red-500/30"}`} data-testid="card-system-status">
            <CardContent className="p-3">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 rounded-lg flex items-center justify-center text-xl ${stateBg}`}>
                  {stateIcon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-semibold ${stateColor}`} data-testid="text-system-state">{systemState}</span>
                    {isOnline && (
                      <span className="relative flex h-2.5 w-2.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[10px] text-muted-foreground mt-0.5">
                    {pollAt && (
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Last reading: {pollAgo != null ? formatPollAgo(pollAgo) : "—"}
                      </span>
                    )}
                    {isOnline && (
                      <span className="flex items-center gap-1">
                        <Zap className="w-3 h-3" />
                        {power.toFixed(0)}W
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <div className={`text-[10px] uppercase tracking-wider font-medium ${isOnline ? "text-emerald-600" : "text-red-500"}`}>
                    {isOnline ? "LIVE" : "DISCONNECTED"}
                  </div>
                  {lastStatus.source && (
                    <div className="text-[9px] text-muted-foreground mt-0.5">
                      via {lastStatus.source === "cloud" ? "Cloud" : "Local"}
                    </div>
                  )}
                </div>
              </div>
              {aiState?.insight && (
                <p className="mt-2 text-[11px] text-muted-foreground italic border-t pt-2 leading-snug" data-testid="text-ai-insight">
                  <span className="not-italic font-medium text-primary">AI:</span> {aiState.insight}
                </p>
              )}
            </CardContent>
          </Card>
        );
      })()}

      {isOnline && lastStatus && !isArduino && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Card>
            <CardContent className="p-3 text-center">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Live Power</div>
              <div className="text-2xl font-bold">{lastStatus.apower ?? 0}<span className="text-sm font-normal text-muted-foreground">W</span></div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3 text-center">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Voltage</div>
              <div className="text-2xl font-bold">{(lastStatus.voltage ?? 0).toFixed(1)}<span className="text-sm font-normal text-muted-foreground">V</span></div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3 text-center">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Current</div>
              <div className="text-2xl font-bold">{(lastStatus.current ?? 0).toFixed(2)}<span className="text-sm font-normal text-muted-foreground">A</span></div>
            </CardContent>
          </Card>
          {lastStatus.deviceTempC != null && ((lastStatus.deviceTempC * 9 / 5) + 32) > 180 && (
            <Card className="border-red-500/50">
              <CardContent className="p-3 text-center">
                <div className="text-[10px] uppercase tracking-wider text-red-400 font-medium">Device Temp ALERT</div>
                <div className="text-2xl font-bold text-red-500">
                  {((lastStatus.deviceTempC * 9 / 5) + 32).toFixed(0)}
                  <span className="text-sm font-normal text-red-400">°F</span>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {isOnline && lastStatus && isArduino && (
        <div className="grid grid-cols-2 gap-2">
          {lastStatus.ctClamp && (
            <>
              <Card>
                <CardContent className="p-3 text-center">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">CT Clamp Amps</div>
                  <div className="text-2xl font-bold">{(lastStatus.ctClamp.amps ?? lastStatus.current ?? 0).toFixed(2)}<span className="text-sm font-normal text-muted-foreground">A</span></div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3 text-center">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">CT Clamp Watts</div>
                  <div className="text-2xl font-bold">{(lastStatus.ctClamp.watts ?? lastStatus.apower ?? 0).toFixed(0)}<span className="text-sm font-normal text-muted-foreground">W</span></div>
                </CardContent>
              </Card>
            </>
          )}
          {!lastStatus.ctClamp && lastStatus.current != null && lastStatus.current > 0 && (
            <Card>
              <CardContent className="p-3 text-center">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Current</div>
                <div className="text-2xl font-bold">{(lastStatus.current ?? 0).toFixed(2)}<span className="text-sm font-normal text-muted-foreground">A</span></div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {isOnline && device?.deviceType === "arduino_r4" && lastStatus?.sensors?.some((s: any) => s.type === "static_pressure") && (
        <Card>
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium">Static Pressure Calibration</div>
              <div className="text-[10px] text-muted-foreground">Zero sensors with no pressure applied</div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="text-xs h-7"
              data-testid="button-recalibrate-static"
              onClick={async () => {
                try {
                  const res = await fetch(resolveUrl(`/api/arduino/recalibrate/${params.id}`), { method: "POST" });
                  const data = await res.json();
                  if (data.ok) {
                    toast({ title: "Recalibrate Queued", description: "Will zero on the next reading cycle (~15s)" });
                  } else {
                    toast({ title: "Error", description: data.message, variant: "destructive" });
                  }
                } catch (err: any) {
                  toast({ title: "Error", description: err.message, variant: "destructive" });
                }
              }}
            >
              Recalibrate
            </Button>
          </CardContent>
        </Card>
      )}

      {isOnline && lastStatus?.sensors && lastStatus.sensors.length > 0 && (() => {
        const roles = (device?.sensorRoles as Record<string, string>) || {};
        const roleLabels: Record<string, string> = {
          supply: "Supply Air", return: "Return Air", suction: "Suction Line", liquid: "Liquid Line", humidity: "Humidity", total_static: "Total Static", supply_static: "Supply Static", return_static: "Return Static",
        };
        const roleColors: Record<string, string> = {
          supply: "border-orange-500/30 bg-orange-500/10",
          return: "border-blue-500/30 bg-blue-500/10",
          suction: "border-purple-500/30 bg-purple-500/10",
          liquid: "border-cyan-500/30 bg-cyan-500/10",
          humidity: "border-teal-500/30 bg-teal-500/10",
          total_static: "border-amber-500/30 bg-amber-500/10",
          supply_static: "border-amber-500/30 bg-amber-500/10",
          return_static: "border-indigo-500/30 bg-indigo-500/10",
        };
        const roleIcons: Record<string, string> = {
          supply: "🔴", return: "🔵", suction: "🟣", liquid: "🟢", humidity: "💧", total_static: "📊", supply_static: "📊", return_static: "📊",
        };
        const arduinoSourceLabels: Record<string, string> = {
          ds18b20: "DS18B20", dht22_temp: "DHT22 Temp", dht22_humidity: "DHT22 Humidity", dht22: "DHT22", bmp280: "BMP280",
          mpxv7002dp: "Static Pressure", transducer: "Pressure",
        };
        return (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Thermometer className="w-4 h-4" /> {isArduino ? "Arduino Sensors" : "Sensor Temperatures"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {lastStatus.sensors.map((s: any, i: number) => {
                  const sensorKey = `${s.type === "temperature" ? "temperature" : "humidity"}:${s.id}`;
                  const role = !isArduino ? roles[sensorKey] : null;
                  const arduinoLabel = isArduino
                    ? (s.label || arduinoSourceLabels[s.source] || s.source || `Sensor ${s.id}`)
                    : null;
                  const label = isArduino
                    ? arduinoLabel
                    : (role ? roleLabels[role] || s.label : s.label || `Sensor ${s.id}`);
                  const colorClass = role ? roleColors[role] || "" : "";
                  const icon = role ? roleIcons[role] || "" : "";
                  return (
                    <div key={i} className={`border rounded-lg p-3 text-center ${colorClass}`} data-testid={`sensor-card-${s.id}`}>
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
                        {icon} {label}
                      </div>
                      <div className="text-2xl font-bold mt-1">
                        {s.type === "temperature"
                          ? `${s.tF?.toFixed(1) ?? (s.tC != null ? ((s.tC * 9/5) + 32).toFixed(1) : "—")}`
                          : s.type === "humidity"
                            ? `${s.rh ?? "—"}`
                            : s.type === "static_pressure"
                              ? `${s.inWC != null ? s.inWC.toFixed(3) : "—"}`
                              : s.type === "pressure"
                                ? `${s.psi != null ? s.psi.toFixed(1) : "—"}`
                                : "—"}
                        <span className="text-sm font-normal text-muted-foreground ml-0.5">
                          {s.type === "temperature" ? "°F" : s.type === "humidity" ? "% RH" : s.type === "static_pressure" ? "inWC" : s.type === "pressure" ? "PSI" : ""}
                        </span>
                      </div>
                      {!role && !isArduino && <div className="text-[8px] text-muted-foreground mt-0.5">{sensorKey}</div>}
                      {isArduino && s.source && <div className="text-[8px] text-muted-foreground mt-0.5">{s.source}</div>}
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {isOnline && lastStatus?.weather && (
        <Card data-testid="card-outdoor-conditions">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Wind className="w-4 h-4" /> Outdoor Conditions
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-2">
              <div className="text-center p-2 rounded-md bg-muted/30">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Temperature</div>
                <div className="text-xl font-bold">{lastStatus.weather.outdoorTemp?.toFixed(1)}<span className="text-sm font-normal text-muted-foreground">°F</span></div>
              </div>
              <div className="text-center p-2 rounded-md bg-muted/30">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Humidity</div>
                <div className="text-xl font-bold">{lastStatus.weather.outdoorHumidity}<span className="text-sm font-normal text-muted-foreground">%</span></div>
              </div>
              <div className="text-center p-2 rounded-md bg-muted/30">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Dew Point</div>
                <div className="text-xl font-bold">{lastStatus.weather.dewPoint?.toFixed(1)}<span className="text-sm font-normal text-muted-foreground">°F</span></div>
              </div>
            </div>
            {lastStatus.apower != null && lastStatus.weather.outdoorTemp != null && (
              <div className="mt-3 p-2 rounded-md border text-xs">
                <span className="font-medium">Power vs Outdoor: </span>
                <span className="text-muted-foreground">
                  {lastStatus.apower > 0
                    ? lastStatus.weather.outdoorTemp < 65
                      ? "System running while outdoor temp is mild — verify thermostat settings or check for short cycling."
                      : lastStatus.weather.outdoorTemp > 95
                        ? "High outdoor temp — elevated power draw is expected. Monitor for sustained spikes."
                        : "Outdoor conditions within normal cooling range."
                    : lastStatus.weather.outdoorTemp > 80
                      ? "System is off while outdoor temp is warm — confirm thermostat demand."
                      : "System idle — outdoor conditions are mild."
                  }
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card data-testid="card-monitor-ai">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Brain className="w-4 h-4" /> AI Monitoring Analysis
          </CardTitle>
        </CardHeader>
        <CardContent>
          {!monitorAiAnalysis ? (
            <div className="space-y-3">
              {availableBaselines && availableBaselines.length > 1 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">Compare against baseline:</label>
                  <Select value={selectedBaselineId} onValueChange={setSelectedBaselineId} data-testid="select-baseline">
                    <SelectTrigger className="h-8 text-xs" data-testid="select-baseline-trigger">
                      <SelectValue placeholder="Select system baseline..." />
                    </SelectTrigger>
                    <SelectContent>
                      {availableBaselines.map((b: any) => (
                        <SelectItem key={b.id} value={b.id} data-testid={`option-baseline-${b.id}`}>
                          {b.label} — {new Date(b.createdAt).toLocaleDateString()}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {availableBaselines && availableBaselines.length === 1 && (
                <p className="text-[10px] text-muted-foreground">
                  Baseline: {availableBaselines[0].label} ({new Date(availableBaselines[0].createdAt).toLocaleDateString()})
                </p>
              )}
              {availableBaselines && availableBaselines.length === 0 && (
                <p className="text-[10px] text-muted-foreground italic">No commissioning baseline — analysis will use industry standards</p>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleMonitorAiAnalysis()}
                disabled={monitorAiLoading || !isOnline || baselinesLoading || (!!availableBaselines && availableBaselines.length > 1 && !selectedBaselineId)}
                className="w-full"
                data-testid="button-monitor-ai-analysis"
              >
                <Sparkles className="w-4 h-4 mr-2" />
                {monitorAiLoading ? "Analyzing..." : baselinesLoading ? "Loading baselines..." : availableBaselines && availableBaselines.length > 1 && !selectedBaselineId ? "Select a Baseline First" : "Run AI Analysis"}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {monitorAiAnalysis.analysis?.status && (
                <div className="flex items-center gap-3">
                  <Badge variant="outline" className={`text-xs ${
                    monitorAiAnalysis.analysis.status === "healthy" ? "border-green-500 text-green-600" :
                    monitorAiAnalysis.analysis.status === "watch" ? "border-yellow-500 text-yellow-600" :
                    monitorAiAnalysis.analysis.status === "concern" ? "border-orange-500 text-orange-600" :
                    "border-red-500 text-red-600"
                  }`}>
                    {monitorAiAnalysis.analysis.status.toUpperCase()}
                  </Badge>
                  {monitorAiAnalysis.hasBaseline ? (
                    <span className="text-[10px] text-muted-foreground">vs Commissioning Baseline</span>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">Industry Standards</span>
                  )}
                </div>
              )}

              {monitorAiAnalysis.analysis?.insights && monitorAiAnalysis.analysis.insights.length > 0 && (
                <div className="space-y-1">
                  {monitorAiAnalysis.analysis.insights.map((insight: string, i: number) => (
                    <div key={i} className="text-xs p-1.5 rounded-md border bg-muted/30">{insight}</div>
                  ))}
                </div>
              )}

              {monitorAiAnalysis.analysis?.recommendations && monitorAiAnalysis.analysis.recommendations.length > 0 && (
                <ul className="text-xs space-y-1 text-muted-foreground">
                  {monitorAiAnalysis.analysis.recommendations.map((r: string, i: number) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <span className="text-primary mt-0.5">•</span>{r}
                    </li>
                  ))}
                </ul>
              )}

              {monitorAiAnalysis.analysis?.note && (
                <p className="text-[10px] text-muted-foreground italic">{monitorAiAnalysis.analysis.note}</p>
              )}

              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleMonitorAiAnalysis()}
                disabled={monitorAiLoading}
                className="w-full text-xs"
                data-testid="button-refresh-ai-analysis"
              >
                {monitorAiLoading ? "Refreshing..." : "Refresh Analysis"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {healthData && (
        <Card data-testid="card-predictive-health">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" /> Predictive Health
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-start gap-6">
              <HealthScoreRing score={healthData.healthScore} />
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap gap-2 mb-3" data-testid="alert-counts">
                  {healthData.alertCounts.critical > 0 && (
                    <Badge variant="outline" className="text-xs bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400">
                      {healthData.alertCounts.critical} Critical
                    </Badge>
                  )}
                  {healthData.alertCounts.high > 0 && (
                    <Badge variant="outline" className="text-xs bg-orange-500/10 border-orange-500/30 text-orange-600 dark:text-orange-400">
                      {healthData.alertCounts.high} High
                    </Badge>
                  )}
                  {healthData.alertCounts.medium > 0 && (
                    <Badge variant="outline" className="text-xs bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400">
                      {healthData.alertCounts.medium} Medium
                    </Badge>
                  )}
                  {healthData.alertCounts.low > 0 && (
                    <Badge variant="outline" className="text-xs bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400">
                      {healthData.alertCounts.low} Low
                    </Badge>
                  )}
                  {healthData.activeAlerts.length === 0 && (
                    <div className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="w-3.5 h-3.5" /> No active alerts
                    </div>
                  )}
                </div>

                {healthData.activeAlerts.length > 0 && (
                  <div className="space-y-2" data-testid="active-alerts-list">
                    {healthData.activeAlerts.slice(0, 5).map(alert => (
                      <div key={alert.id} className={`border rounded-md p-2.5 ${getSeverityColor(alert.severity)}`} data-testid={`alert-card-${alert.id}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Badge variant="outline" className={`text-[10px] ${getSeverityBadgeVariant(alert.severity)}`}>
                                {alert.severity}
                              </Badge>
                              <span className="text-[10px] text-muted-foreground">{alert.category}</span>
                            </div>
                            <p className="text-xs font-medium mt-1">{alert.title}</p>
                            <p className="text-[11px] opacity-80 mt-0.5">{alert.message}</p>
                            {alert.recommendedAction && (
                              <p className="text-[10px] mt-1 italic opacity-70">{alert.recommendedAction}</p>
                            )}
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-[10px] shrink-0"
                            onClick={() => resolveMutation.mutate(alert.id)}
                            disabled={resolveMutation.isPending}
                            data-testid={`button-resolve-alert-${alert.id}`}
                          >
                            Resolve
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {snapshots && snapshots.length > 0 && (
        <Card data-testid="card-derived-values">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Gauge className="w-4 h-4" /> Derived Values
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {snapshots[0].systemMode && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Operating State</div>
                  <div className="text-sm font-bold capitalize">{snapshots[0].systemMode.replace(/_/g, " ")}</div>
                </div>
              )}
              {snapshots[0].deltaTAirF != null && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Delta-T</div>
                  <div className="text-sm font-bold">{snapshots[0].deltaTAirF.toFixed(1)}°F</div>
                </div>
              )}
              {snapshots[0].coolingSplitF != null && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Cooling Split</div>
                  <div className={`text-sm font-bold ${
                    snapshots[0].coolingSplitF >= 16 && snapshots[0].coolingSplitF <= 22 ? "text-emerald-600" :
                    snapshots[0].coolingSplitF >= 10 && snapshots[0].coolingSplitF <= 25 ? "text-amber-600" : "text-red-600"
                  }`}>{snapshots[0].coolingSplitF.toFixed(1)}°F</div>
                </div>
              )}
              {snapshots[0].heatingSplitF != null && snapshots[0].heatingSplitF > 0 && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Heating Split</div>
                  <div className={`text-sm font-bold ${
                    snapshots[0].heatingSplitF >= 25 && snapshots[0].heatingSplitF <= 60 ? "text-emerald-600" :
                    snapshots[0].heatingSplitF >= 15 ? "text-amber-600" : "text-red-600"
                  }`}>{snapshots[0].heatingSplitF.toFixed(1)}°F</div>
                </div>
              )}
              {snapshots[0].supplyRateOfChange != null && Math.abs(snapshots[0].supplyRateOfChange) > 0.3 && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Supply Rate</div>
                  <div className={`text-sm font-bold ${Math.abs(snapshots[0].supplyRateOfChange) > 1 ? "text-amber-600" : ""}`}>
                    {snapshots[0].supplyRateOfChange > 0 ? "+" : ""}{snapshots[0].supplyRateOfChange.toFixed(1)}°F/min
                  </div>
                </div>
              )}
              {snapshots[0].returnRateOfChange != null && Math.abs(snapshots[0].returnRateOfChange) > 0.3 && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Return Rate</div>
                  <div className={`text-sm font-bold ${Math.abs(snapshots[0].returnRateOfChange) > 1 ? "text-amber-600" : ""}`}>
                    {snapshots[0].returnRateOfChange > 0 ? "+" : ""}{snapshots[0].returnRateOfChange.toFixed(1)}°F/min
                  </div>
                </div>
              )}
              {snapshots[0].cfmEstHeatMode != null && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground flex items-center justify-center gap-0.5">
                    <Wind className="w-3 h-3" /> Est. CFM
                  </div>
                  <div className="text-sm font-bold">{snapshots[0].cfmEstHeatMode.toFixed(0)}</div>
                </div>
              )}
              {snapshots[0].heatStripKwEst != null && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground flex items-center justify-center gap-0.5">
                    <Flame className="w-3 h-3" /> Heat Strip
                  </div>
                  <div className="text-sm font-bold">{snapshots[0].heatStripKwEst.toFixed(1)} kW</div>
                </div>
              )}
              {snapshots[0].heatStripBtuEst != null && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Heat Strip BTU</div>
                  <div className="text-sm font-bold">{(snapshots[0].heatStripBtuEst / 1000).toFixed(1)}k</div>
                </div>
              )}
              {snapshots[0].heatStripStageEst && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Heat Stage</div>
                  <div className="text-sm font-bold">{snapshots[0].heatStripStageEst}</div>
                </div>
              )}
              {snapshots[0].suctionReturnDeltaF != null && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Suct-Return Delta</div>
                  <div className="text-sm font-bold">{snapshots[0].suctionReturnDeltaF.toFixed(1)}°F</div>
                </div>
              )}
              {snapshots[0].liquidSupplyDeltaF != null && (
                <div className="bg-muted/30 rounded-lg p-2 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Liq-Supply Delta</div>
                  <div className="text-sm font-bold">{snapshots[0].liquidSupplyDeltaF.toFixed(1)}°F</div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {baselines && baselines.length > 0 && (
        <Card data-testid="card-baselines">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingUp className="w-4 h-4" /> Learned Baselines
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {baselines.map(b => (
                <div key={b.id} className="border rounded-lg p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <Badge variant="outline" className="text-[10px] capitalize">{b.mode.replace(/_/g, " ")}</Badge>
                    <span className="text-[10px] text-muted-foreground">{b.sampleCount} samples</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    {b.deltaTAirFAvg != null && (
                      <div>
                        <span className="text-muted-foreground">Delta-T Avg:</span>{" "}
                        <span className="font-medium">{b.deltaTAirFAvg.toFixed(1)}°F</span>
                        {b.deltaTAirFStddev != null && <span className="text-muted-foreground/60"> (±{b.deltaTAirFStddev.toFixed(1)})</span>}
                      </div>
                    )}
                    {b.cfmEstHeatModeAvg != null && (
                      <div>
                        <span className="text-muted-foreground">CFM Avg:</span>{" "}
                        <span className="font-medium">{b.cfmEstHeatModeAvg.toFixed(0)}</span>
                      </div>
                    )}
                    {b.heatStripCurrentAAvg != null && (
                      <div>
                        <span className="text-muted-foreground">Heat Amps Avg:</span>{" "}
                        <span className="font-medium">{b.heatStripCurrentAAvg.toFixed(1)}A</span>
                      </div>
                    )}
                    {b.returnAirRhAvg != null && (
                      <div>
                        <span className="text-muted-foreground">Return RH Avg:</span>{" "}
                        <span className="font-medium">{b.returnAirRhAvg.toFixed(0)}%</span>
                      </div>
                    )}
                    {b.suctionLineTempFAvg != null && (
                      <div>
                        <span className="text-muted-foreground">Suction Avg:</span>{" "}
                        <span className="font-medium">{b.suctionLineTempFAvg.toFixed(1)}°F</span>
                      </div>
                    )}
                    {b.liquidLineTempFAvg != null && (
                      <div>
                        <span className="text-muted-foreground">Liquid Avg:</span>{" "}
                        <span className="font-medium">{b.liquidLineTempFAvg.toFixed(1)}°F</span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {stats.dataPoints > 0 && (
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm flex items-center gap-2">
              <Gauge className="w-4 h-4" /> Performance Gauges
              <Badge variant="outline" className="text-[10px] ml-auto">{stats.dataPoints} data points</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isArduino ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-2" data-testid="stats-gauges">
                <SpeedGauge value={stats.maxCurrent} max={Math.max(stats.maxCurrent * 1.5, 10)} label="Max Current" unit="A" color="#a78bfa" />
                <SpeedGauge value={stats.avgPower} max={Math.max(stats.maxPower * 1.2, 100)} label="Avg Power" unit="W" color="#60a5fa" />
                <SpeedGauge value={stats.maxPower} max={Math.max(stats.maxPower * 1.2, 100)} label="Max Power" unit="W" color="#f97316" />
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-4 py-2" data-testid="stats-gauges">
                <SpeedGauge value={stats.avgPower} max={Math.max(stats.maxPower * 1.2, 100)} label="Avg Power" unit="W" color="#60a5fa" />
                <SpeedGauge value={stats.maxPower} max={Math.max(stats.maxPower * 1.2, 100)} label="Max Power" unit="W" color="#f97316" />
                <SpeedGauge value={stats.maxCurrent} max={Math.max(stats.maxCurrent * 1.5, 10)} label="Max Current" unit="A" color="#a78bfa" />
                <SpeedGauge value={stats.minVoltage} max={260} label="Min Voltage" unit="V" color="#34d399" />
                <SpeedGauge value={stats.maxVoltage} max={260} label="Max Voltage" unit="V" color="#fbbf24" />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {!isArduino && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Zap className="w-4 h-4" /> Power Draw (W)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {readingsLoading ? (
              <Skeleton className="h-48 w-full" />
            ) : chartData.length < 2 ? (
              <div className="h-48 flex items-center justify-center text-muted-foreground text-sm">
                <Clock className="w-4 h-4 mr-2" /> Collecting data — check back soon
              </div>
            ) : (
              <div className="h-48" data-testid="chart-power">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient id="powerGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted/30" />
                    <XAxis dataKey="time" tickFormatter={formatTime} tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} width={40} />
                    <Tooltip
                      contentStyle={{ fontSize: 11, borderRadius: 8 }}
                      labelFormatter={(v: number) => new Date(v).toLocaleString()}
                      formatter={(v: number) => [`${v.toFixed(1)}W`, "Power"]}
                    />
                    <Area type="monotone" dataKey="power" stroke="#10b981" fill="url(#powerGrad)" strokeWidth={2} dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {!isArduino && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <BarChart3 className="w-4 h-4" /> Voltage & Current
            </CardTitle>
          </CardHeader>
          <CardContent>
            {readingsLoading ? (
              <Skeleton className="h-48 w-full" />
            ) : chartData.length < 2 ? (
              <div className="h-48 flex items-center justify-center text-muted-foreground text-sm">
                <Clock className="w-4 h-4 mr-2" /> Collecting data — check back soon
              </div>
            ) : (
              <div className="h-48" data-testid="chart-voltage-current">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted/30" />
                    <XAxis dataKey="time" tickFormatter={formatTime} tick={{ fontSize: 10 }} />
                    <YAxis yAxisId="voltage" tick={{ fontSize: 10 }} width={40} domain={["auto", "auto"]} />
                    <YAxis yAxisId="current" orientation="right" tick={{ fontSize: 10 }} width={40} />
                    <Tooltip
                      contentStyle={{ fontSize: 11, borderRadius: 8 }}
                      labelFormatter={(v: number) => new Date(v).toLocaleString()}
                    />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    <Line yAxisId="voltage" type="monotone" dataKey="voltage" stroke="#3b82f6" strokeWidth={1.5} dot={false} name="Voltage (V)" />
                    <Line yAxisId="current" type="monotone" dataKey="current" stroke="#f59e0b" strokeWidth={1.5} dot={false} name="Current (A)" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {isArduino && chartData.length >= 2 && chartData.some((d: any) => d.current > 0 || d.power > 0) && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Zap className="w-4 h-4" /> CT Clamp History
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-48" data-testid="chart-ct-clamp">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted/30" />
                  <XAxis dataKey="time" tickFormatter={formatTime} tick={{ fontSize: 10 }} />
                  <YAxis yAxisId="amps" tick={{ fontSize: 10 }} width={40} />
                  <YAxis yAxisId="watts" orientation="right" tick={{ fontSize: 10 }} width={40} />
                  <Tooltip
                    contentStyle={{ fontSize: 11, borderRadius: 8 }}
                    labelFormatter={(v: number) => new Date(v).toLocaleString()}
                  />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Line yAxisId="amps" type="monotone" dataKey="current" stroke="#a78bfa" strokeWidth={1.5} dot={false} name="Amps (A)" />
                  <Line yAxisId="watts" type="monotone" dataKey="power" stroke="#f97316" strokeWidth={1.5} dot={false} name="Watts (W)" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {sensorKeys.size > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Thermometer className="w-4 h-4" /> Temperature Sensors
            </CardTitle>
          </CardHeader>
          <CardContent>
            {sensorChartData.length < 2 ? (
              <div className="h-48 flex items-center justify-center text-muted-foreground text-sm">
                <Clock className="w-4 h-4 mr-2" /> Collecting sensor data — check back soon
              </div>
            ) : (
              <div className="h-48" data-testid="chart-sensors">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={sensorChartData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted/30" />
                    <XAxis dataKey="time" tickFormatter={formatTime} tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} width={40} />
                    <Tooltip
                      contentStyle={{ fontSize: 11, borderRadius: 8 }}
                      labelFormatter={(v: number) => new Date(v).toLocaleString()}
                    />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    {Array.from(sensorKeys).map((key, i) => (
                      <Line key={key} type="monotone" dataKey={key} stroke={sensorColors[i % sensorColors.length]} strokeWidth={1.5} dot={false} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {!isArduino && chartData.length > 0 && chartData.some((d: any) => d.deviceTemp !== null && d.deviceTemp > 180) && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Thermometer className="w-4 h-4" /> Device Temperature
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-36" data-testid="chart-device-temp">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData.filter((d: any) => d.deviceTemp !== null)}>
                  <defs>
                    <linearGradient id="tempGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#ef4444" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted/30" />
                  <XAxis dataKey="time" tickFormatter={formatTime} tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} width={40} />
                  <Tooltip
                    contentStyle={{ fontSize: 11, borderRadius: 8 }}
                    labelFormatter={(v: number) => new Date(v).toLocaleString()}
                    formatter={(v: number) => [`${v.toFixed(1)}°F`, "Device Temp"]}
                  />
                  <Area type="monotone" dataKey="deviceTemp" stroke="#ef4444" fill="url(#tempGrad)" strokeWidth={2} dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
