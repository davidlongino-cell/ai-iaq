import { useQuery } from "@tanstack/react-query";
import { useParams, Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ArrowLeft,
  Snowflake,
  Flame,
  Wind,
  Zap,
  Gauge,
  RefreshCw,
  Thermometer,
} from "lucide-react";
import type { TestSession, Reading } from "@shared/schema";
import { getSatTemp } from "@/lib/hvac-diagnostics";
import { useEffect, useState } from "react";

function AnalogGauge({
  value,
  satTemp,
  min,
  max,
  unit,
  label,
  color,
  size = 180,
}: {
  value: number | null | undefined;
  satTemp: number | null | undefined;
  min: number;
  max: number;
  unit: string;
  label: string;
  color: "blue" | "red";
  size?: number;
}) {
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.38;
  const strokeWidth = size * 0.06;
  const startAngle = 135;
  const endAngle = 405;
  const totalAngle = endAngle - startAngle;

  const clampedValue = value != null ? Math.max(min, Math.min(max, value)) : null;
  const valueAngle = clampedValue != null
    ? startAngle + ((clampedValue - min) / (max - min)) * totalAngle
    : startAngle;

  const arcPath = (start: number, end: number, r: number) => {
    const s = (start * Math.PI) / 180;
    const e = (end * Math.PI) / 180;
    const x1 = cx + r * Math.cos(s);
    const y1 = cy + r * Math.sin(s);
    const x2 = cx + r * Math.cos(e);
    const y2 = cy + r * Math.sin(e);
    const largeArc = end - start > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2}`;
  };

  const needleLength = radius * 0.85;
  const needleAngle = (valueAngle * Math.PI) / 180;
  const nx = cx + needleLength * Math.cos(needleAngle);
  const ny = cy + needleLength * Math.sin(needleAngle);

  const gradientId = `gauge-gradient-${color}-${label.replace(/\s/g, '')}`;
  const glowId = `gauge-glow-${color}-${label.replace(/\s/g, '')}`;

  const colors = color === "blue"
    ? { primary: "#3b82f6", secondary: "#1d4ed8", light: "#93c5fd", glow: "#3b82f680" }
    : { primary: "#ef4444", secondary: "#b91c1c", light: "#fca5a5", glow: "#ef444480" };

  const tickCount = 8;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const frac = i / tickCount;
    const angle = startAngle + frac * totalAngle;
    const tickVal = min + frac * (max - min);
    const innerR = radius + strokeWidth / 2 + 2;
    const outerR = radius + strokeWidth / 2 + (size * 0.04);
    const labelR = radius + strokeWidth / 2 + (size * 0.1);
    const rad = (angle * Math.PI) / 180;
    return {
      x1: cx + innerR * Math.cos(rad),
      y1: cy + innerR * Math.sin(rad),
      x2: cx + outerR * Math.cos(rad),
      y2: cy + outerR * Math.sin(rad),
      lx: cx + labelR * Math.cos(rad),
      ly: cy + labelR * Math.sin(rad),
      val: Math.round(tickVal),
    };
  });

  return (
    <div className="flex flex-col items-center" data-testid={`analog-gauge-${label.toLowerCase().replace(/\s+/g, '-')}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={colors.light} />
            <stop offset="100%" stopColor={colors.primary} />
          </linearGradient>
          <filter id={glowId}>
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <path
          d={arcPath(startAngle, endAngle, radius)}
          fill="none"
          stroke="currentColor"
          className="text-muted-foreground/15"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />

        {clampedValue != null && (
          <path
            d={arcPath(startAngle, valueAngle, radius)}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            filter={`url(#${glowId})`}
          />
        )}

        {ticks.map((t, i) => (
          <g key={i}>
            <line
              x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2}
              stroke="currentColor"
              className="text-muted-foreground/40"
              strokeWidth={1}
            />
            <text
              x={t.lx} y={t.ly}
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-muted-foreground"
              fontSize={size * 0.055}
            >
              {t.val}
            </text>
          </g>
        ))}

        {clampedValue != null && (
          <>
            <line
              x1={cx} y1={cy} x2={nx} y2={ny}
              stroke={colors.primary}
              strokeWidth={2.5}
              strokeLinecap="round"
              filter={`url(#${glowId})`}
            />
            <circle cx={cx} cy={cy} r={size * 0.035} fill={colors.primary} />
          </>
        )}

        <circle cx={cx} cy={cy} r={size * 0.02} fill="currentColor" className="text-background" />

        <text
          x={cx}
          y={cy - size * 0.06}
          textAnchor="middle"
          dominantBaseline="middle"
          className="fill-foreground font-bold"
          fontSize={size * 0.16}
        >
          {satTemp != null ? satTemp.toFixed(1) : "--"}
        </text>
        <text
          x={cx}
          y={cy + size * 0.06}
          textAnchor="middle"
          dominantBaseline="middle"
          className="fill-muted-foreground"
          fontSize={size * 0.065}
        >
          °F
        </text>

        <text
          x={cx}
          y={size - size * 0.06}
          textAnchor="middle"
          dominantBaseline="middle"
          className="fill-foreground font-semibold"
          fontSize={size * 0.08}
        >
          {value != null ? value.toFixed(0) : "--"}
        </text>
        <text
          x={cx}
          y={size - size * 0.01}
          textAnchor="middle"
          dominantBaseline="middle"
          className="fill-muted-foreground font-medium"
          fontSize={size * 0.065}
        >
          {unit}
        </text>
      </svg>
    </div>
  );
}

function MiniReadout({
  icon: Icon,
  label,
  value,
  unit,
  status,
}: {
  icon: any;
  label: string;
  value: number | null | undefined;
  unit: string;
  status?: "pass" | "warning" | "fail" | "info";
}) {
  const statusColors = {
    pass: "text-emerald-600 dark:text-emerald-400",
    warning: "text-amber-600 dark:text-amber-400",
    fail: "text-red-600 dark:text-red-400",
    info: "text-foreground",
  };

  return (
    <div className="flex flex-col items-center gap-0.5 min-w-[70px]" data-testid={`readout-${label.toLowerCase().replace(/\s+/g, '-')}`}>
      <Icon className="w-4 h-4 text-muted-foreground" />
      <span className={`text-lg font-bold tabular-nums ${statusColors[status || "info"]}`}>
        {value != null ? value.toFixed(1) : "--"}
      </span>
      <span className="text-[9px] text-muted-foreground uppercase tracking-wider">{unit}</span>
      <span className="text-[9px] text-muted-foreground text-center leading-tight">{label}</span>
    </div>
  );
}

export default function Gauges() {
  const [, navigate] = useLocation();
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");

  const { data: sessions } = useQuery<TestSession[]>({
    queryKey: ["/api/sessions"],
  });

  const activeSessions = sessions?.filter(s => s.status === "active") || [];

  useEffect(() => {
    if (activeSessions.length > 0 && !selectedSessionId) {
      setSelectedSessionId(activeSessions[0].id);
    }
  }, [activeSessions, selectedSessionId]);

  const { data: readings, refetch, isRefetching } = useQuery<Reading[]>({
    queryKey: ["/api/sessions", selectedSessionId, "readings"],
    enabled: !!selectedSessionId,
    refetchInterval: 5000,
  });

  const session = sessions?.find(s => s.id === selectedSessionId);
  const latestReading = readings && readings.length > 0 ? readings[readings.length - 1] : null;

  const superheatStatus = latestReading?.superheat != null
    ? latestReading.superheat < 5 || latestReading.superheat > 20 ? "fail"
    : latestReading.superheat < 8 || latestReading.superheat > 15 ? "warning"
    : "pass"
    : "info";

  const subcoolingStatus = latestReading?.subcooling != null
    ? latestReading.subcooling < 3 || latestReading.subcooling > 18 ? "fail"
    : latestReading.subcooling < 5 || latestReading.subcooling > 14 ? "warning"
    : "pass"
    : "info";

  const tempSplit = latestReading?.returnTemp != null && latestReading?.supplyTemp != null
    ? latestReading.returnTemp - latestReading.supplyTemp
    : null;

  const tempSplitStatus = tempSplit != null
    ? tempSplit < 14 || tempSplit > 22 ? "fail"
    : tempSplit < 16 || tempSplit > 20 ? "warning"
    : "pass"
    : "info";

  return (
    <div className="h-full overflow-auto bg-background">
      <div className="p-4 max-w-lg mx-auto space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link href="/">
              <Button variant="ghost" size="icon" data-testid="button-back-gauges">
                <ArrowLeft className="w-4 h-4" />
              </Button>
            </Link>
            <h1 className="text-lg font-bold tracking-tight" data-testid="text-gauges-title">Gauges</h1>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => refetch()}
            disabled={isRefetching}
            data-testid="button-refresh-gauges"
          >
            <RefreshCw className={`w-4 h-4 ${isRefetching ? "animate-spin" : ""}`} />
          </Button>
        </div>

        <Select value={selectedSessionId} onValueChange={setSelectedSessionId}>
          <SelectTrigger className="w-full" data-testid="select-gauge-session">
            <SelectValue placeholder="Select active session..." />
          </SelectTrigger>
          <SelectContent>
            {activeSessions.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name} ({s.systemType})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {session && (
          <>
            <div className="flex items-center justify-center gap-1 text-sm">
              <Snowflake className="w-4 h-4 text-blue-500" />
              <span className="font-bold">{session.refrigerantType}</span>
            </div>

            <div className="flex justify-center gap-2">
              <AnalogGauge
                value={latestReading?.lowPressure}
                satTemp={latestReading?.lowPressure != null && session ? getSatTemp(latestReading.lowPressure, session.refrigerantType) : null}
                min={0}
                max={300}
                unit="PSIG"
                label="Low Side"
                color="blue"
                size={170}
              />
              <AnalogGauge
                value={latestReading?.highPressure}
                satTemp={latestReading?.highPressure != null && session ? getSatTemp(latestReading.highPressure, session.refrigerantType) : null}
                min={0}
                max={600}
                unit="PSIG"
                label="High Side"
                color="red"
                size={170}
              />
            </div>

            <div className="flex items-center justify-center gap-6 py-2 border rounded-lg bg-card">
              <div className="flex flex-col items-center gap-0.5">
                <Snowflake className="w-4 h-4 text-blue-500" />
                <span className="text-xs font-bold">{session.refrigerantType}</span>
              </div>
              <div className="flex flex-col items-center gap-0.5">
                <Wind className="w-4 h-4 text-muted-foreground" />
                <span className="text-xs font-bold">{session.nominalAirflow || 400} <span className="text-[9px] font-normal text-muted-foreground">SCFM/Ton</span></span>
              </div>
              <div className="flex flex-col items-center gap-0.5">
                <Zap className="w-4 h-4 text-muted-foreground" />
                <span className="text-xs font-bold">{session.seerRating || "--"} <span className="text-[9px] font-normal text-muted-foreground">SEER</span></span>
              </div>
              <div className="flex flex-col items-center gap-0.5">
                <Gauge className="w-4 h-4 text-muted-foreground" />
                <span className="text-xs font-bold">{session.meteringDevice || "--"}</span>
              </div>
            </div>

            <Card>
              <CardContent className="p-3">
                <div className="grid grid-cols-4 gap-2">
                  <MiniReadout
                    icon={Thermometer}
                    label="Superheat"
                    value={latestReading?.superheat}
                    unit="°F"
                    status={superheatStatus as any}
                  />
                  <MiniReadout
                    icon={Thermometer}
                    label="Subcooling"
                    value={latestReading?.subcooling}
                    unit="°F"
                    status={subcoolingStatus as any}
                  />
                  <MiniReadout
                    icon={Thermometer}
                    label="Temp Split"
                    value={tempSplit}
                    unit="°F"
                    status={tempSplitStatus as any}
                  />
                  <MiniReadout
                    icon={Thermometer}
                    label="Outdoor"
                    value={latestReading?.outdoorAirTemp}
                    unit="°F"
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-3">
                <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Suction Line</span>
                    <span className="font-semibold tabular-nums">{latestReading?.suctionLineTemp?.toFixed(1) ?? "--"} °F</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Liquid Line</span>
                    <span className="font-semibold tabular-nums">{latestReading?.liquidLineTemp?.toFixed(1) ?? "--"} °F</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Return Air</span>
                    <span className="font-semibold tabular-nums">{latestReading?.returnTemp?.toFixed(1) ?? "--"} °F</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Supply Air</span>
                    <span className="font-semibold tabular-nums">{latestReading?.supplyTemp?.toFixed(1) ?? "--"} °F</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Discharge</span>
                    <span className="font-semibold tabular-nums">{latestReading?.dischargeLineTemp?.toFixed(1) ?? "--"} °F</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Comp. Ratio</span>
                    <span className="font-semibold tabular-nums">{latestReading?.compressionRatio?.toFixed(1) ?? "--"} :1</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {latestReading?.condenserVoltage != null && (
              <Card>
                <CardContent className="p-3">
                  <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Voltage</span>
                      <span className="font-semibold tabular-nums">{latestReading.condenserVoltage?.toFixed(0) ?? "--"} V</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Amperage</span>
                      <span className="font-semibold tabular-nums">{latestReading.condenserAmperage?.toFixed(1) ?? "--"} A</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="text-center text-[10px] text-muted-foreground">
              {latestReading ? (
                <span>Last reading: {new Date(latestReading.timestamp).toLocaleString()}</span>
              ) : (
                <span>No readings yet — add one from Testo Smart</span>
              )}
              <span className="mx-2">•</span>
              <span>Auto-refresh every 5s</span>
            </div>
          </>
        )}

        {!session && sessions && (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <Gauge className="w-10 h-10 text-muted-foreground/30 mb-3" />
              <p className="text-muted-foreground">No active sessions</p>
              <p className="text-sm text-muted-foreground/70 mt-1">Create a test session to view gauges</p>
              <Link href="/sessions">
                <Button variant="outline" className="mt-4" data-testid="button-go-sessions">
                  Go to Sessions
                </Button>
              </Link>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
