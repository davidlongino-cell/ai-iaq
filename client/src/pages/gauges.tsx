import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { useGoBack } from "@/hooks/use-go-back";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ArrowLeft,
  Snowflake,
  Wind,
  Gauge,
  RefreshCw,
  Thermometer,
  Settings2,
  Fan,
  Airplay,
  CircuitBoard,
  CloudSun,
  MapPin,
  Loader2,
  Share2,
  Users,
  Copy,
  Check,
  Video,
  VideoOff,
  SwitchCamera,
  ScanLine,
  ClipboardCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Info,
  Mic,
  MicOff,
  Shield,
  ShieldCheck,
  ShieldX,
  ShieldQuestion,
  Clock,
  ChevronDown,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { TestSession, Reading } from "@shared/schema";
import { SYSTEM_TYPES, INDOOR_UNIT_TYPES, REFRIGERANT_TYPES, NOMINAL_TONNAGES, AIRFLOW_PER_TON, SEER_RATINGS, METERING_DEVICES } from "@shared/schema";
import { useMutation } from "@tanstack/react-query";
import { getSatTemp, calculateSuperheat, calculateSubcooling, calculatePerformance, calcWetBulb, calcDewPoint, calcEnthalpy, calcHumidityRatio, calcSpecificVolume, runDiagnostics, runQuickCheckDiagnostics, generateStructuredRecommendations, generateQuickCheckRecommendations, getOverallStatus, getPotentialCauses, getQuickCheckPotentialCauses } from "@/lib/hvac-diagnostics";
import type { HvacRecommendation, PotentialCause } from "@/lib/hvac-diagnostics";
import { getLocationWeather, getWeatherByAddress } from "@/lib/weather";
import { subscribeToSession, onSessionMessage, disconnectWs, sendWsMessage } from "@/lib/websocket";
import { apiRequest, queryClient, resolveUrl } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { useEffect, useState, useRef, useCallback } from "react";
import { EquipmentScanner } from "@/components/equipment-scanner";
import { fetchTestoLiveData, parseTestoLiveReadings, mapTestoReadingsToFields, isCapacitorNative, PROBE_ASSIGNMENT_LABELS, type ProbeAssignment } from "@/lib/testo-ble";
import { scanForFieldpieceDevices, stopScan as fpStopScan, connectAndSubscribe as fpConnectAndSubscribe, disconnectProbe as fpDisconnect, identifyFieldpieceModel, FP_ASSIGNMENT_LABELS, getAssignmentOptionsForCategory, mapFieldpieceReadingsToFields, FIELDPIECE_MODEL_PATTERNS, getRawDataLog, clearRawDataLog, type FieldpieceProbe, type FieldpieceAssignment } from "@/lib/fieldpiece-ble";
import { scanForSauermannDevices, stopScan as saueStopScan, connectAndSubscribe as saueConnectAndSubscribe, disconnectProbe as saueDisconnect, runCombustionDiagnostics, COMBUSTION_FIELD_LABELS, COMBUSTION_FIELD_UNITS, COMBUSTION_FIELD_DESCRIPTIONS, getRawDataLog as saueGetRawDataLog, clearRawDataLog as saueClearRawDataLog, type SauermannProbe, type CombustionReading, type CombustionDiagResult } from "@/lib/sauermann-ble";
import { Wifi, WifiOff, Smartphone, Bluetooth } from "lucide-react";

function AnalogGauge({
  value,
  satTemp,
  min,
  max,
  unit,
  label,
  color,
  size = 170,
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
  const strokeWidth = size * 0.07;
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

  const needleLength = radius * 0.82;
  const needleAngle = (valueAngle * Math.PI) / 180;
  const nx = cx + needleLength * Math.cos(needleAngle);
  const ny = cy + needleLength * Math.sin(needleAngle);

  const uid = `${color}-${label.replace(/\s/g, '')}`;
  const gradientId = `gg-${uid}`;
  const glowId = `gw-${uid}`;
  const outerGlowId = `og-${uid}`;

  const colors = color === "blue"
    ? {
        primary: "#22d3ee", light: "#67e8f9", dark: "#164e63",
        gradStart: "#67e8f9", gradMid: "#06b6d4", gradEnd: "#1e3a5f",
        glow: "rgba(34,211,238,0.35)", needle: "#22d3ee",
      }
    : {
        primary: "#f43f5e", light: "#fb7185", dark: "#881337",
        gradStart: "#fb923c", gradMid: "#f43f5e", gradEnd: "#881337",
        glow: "rgba(244,63,94,0.35)", needle: "#f43f5e",
      };

  const tickCount = 6;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const frac = i / tickCount;
    const angle = startAngle + frac * totalAngle;
    const tickVal = min + frac * (max - min);
    const innerEdge = radius - strokeWidth / 2 - 1;
    const tickEnd = innerEdge - (size * 0.02);
    const labelR = innerEdge - (size * 0.06);
    const rad = (angle * Math.PI) / 180;
    const rotDeg = angle - 270;
    return {
      x1: cx + innerEdge * Math.cos(rad), y1: cy + innerEdge * Math.sin(rad),
      x2: cx + tickEnd * Math.cos(rad), y2: cy + tickEnd * Math.sin(rad),
      lx: cx + labelR * Math.cos(rad), ly: cy + labelR * Math.sin(rad),
      val: Math.round(tickVal),
      rotDeg,
    };
  });

  const minorTickCount = tickCount * 5;
  const minorTicks = Array.from({ length: minorTickCount + 1 }, (_, i) => {
    if (i % 5 === 0) return null;
    const frac = i / minorTickCount;
    const angle = startAngle + frac * totalAngle;
    const innerEdge = radius - strokeWidth / 2 - 1;
    const tickEnd = innerEdge - (size * 0.012);
    const rad = (angle * Math.PI) / 180;
    return {
      x1: cx + innerEdge * Math.cos(rad), y1: cy + innerEdge * Math.sin(rad),
      x2: cx + tickEnd * Math.cos(rad), y2: cy + tickEnd * Math.sin(rad),
    };
  }).filter(Boolean);

  return (
    <div
      className="flex flex-col items-center"
      style={{ perspective: "600px" }}
      data-testid={`analog-gauge-${label.toLowerCase().replace(/\s+/g, '-')}`}
    >
      <div
        style={{
          transform: "rotateX(6deg) scale(1.06)",
          borderRadius: "50%",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={colors.gradStart} />
              <stop offset="50%" stopColor={colors.gradMid} />
              <stop offset="100%" stopColor={colors.gradEnd} />
            </linearGradient>
            <linearGradient id={`bezel-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#555" />
              <stop offset="30%" stopColor="#333" />
              <stop offset="70%" stopColor="#1a1a1a" />
              <stop offset="100%" stopColor="#2a2a2a" />
            </linearGradient>
            <linearGradient id={`bezel-inner-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#444" />
              <stop offset="50%" stopColor="#222" />
              <stop offset="100%" stopColor="#333" />
            </linearGradient>
            <radialGradient id={`face-${uid}`} cx="50%" cy="40%" r="52%">
              <stop offset="0%" stopColor="#1a1a2e" />
              <stop offset="60%" stopColor="#0d0d1a" />
              <stop offset="100%" stopColor="#050510" />
            </radialGradient>
            <filter id={glowId}>
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
            <filter id={outerGlowId}>
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
            <filter id={`shadow-${uid}`}>
              <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="rgba(0,0,0,0.8)" />
            </filter>
          </defs>

          <circle cx={cx} cy={cy} r={size * 0.495} fill={`url(#bezel-${uid})`} />
          <circle cx={cx} cy={cy} r={size * 0.495} fill="none" stroke="#666" strokeWidth="0.5" />

          <circle cx={cx} cy={cy} r={size * 0.47} fill={`url(#bezel-inner-${uid})`} />
          <circle cx={cx} cy={cy} r={size * 0.47} fill="none" stroke="#555" strokeWidth="0.3" />

          <circle cx={cx} cy={cy} r={size * 0.45} fill={`url(#face-${uid})`} />

          <circle cx={cx} cy={cy} r={size * 0.45} fill="none" stroke="#333" strokeWidth="1.5" />

          <path d={arcPath(startAngle, endAngle, radius)} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={strokeWidth} strokeLinecap="round" />
          {clampedValue != null && (
            <>
              <path d={arcPath(startAngle, valueAngle, radius)} fill="none" stroke={`url(#${gradientId})`} strokeWidth={strokeWidth} strokeLinecap="round" filter={`url(#${outerGlowId})`} opacity={0.5} />
              <path d={arcPath(startAngle, valueAngle, radius)} fill="none" stroke={`url(#${gradientId})`} strokeWidth={strokeWidth} strokeLinecap="round" />
            </>
          )}

          {minorTicks.map((t, i) => t && (
            <line key={`m${i}`} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="rgba(255,255,255,0.2)" strokeWidth={0.5} />
          ))}
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="rgba(255,255,255,0.6)" strokeWidth={1} />
              <text x={t.lx} y={t.ly} textAnchor="middle" dominantBaseline="middle" fill="rgba(255,255,255,0.85)" fontSize={size * 0.05} fontWeight="600" fontFamily="system-ui" transform={`rotate(${t.rotDeg}, ${t.lx}, ${t.ly})`}>{t.val}</text>
            </g>
          ))}

          {clampedValue != null && (
            <>
              <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={colors.needle} strokeWidth={2} strokeLinecap="round" filter={`url(#${glowId})`} />
              <circle cx={cx} cy={cy} r={size * 0.035} fill={colors.needle} filter={`url(#${glowId})`} />
            </>
          )}
          <circle cx={cx} cy={cy} r={size * 0.015} fill="#111" />

          {(() => {
            const logoSize = size * 0.2;
            return (
              <>
                <defs>
                  <filter id={`logo-glow-${uid}`}>
                    <feGaussianBlur stdDeviation="2" result="blur" />
                    <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                  </filter>
                </defs>
                <image
                  href="/logo-icon.png"
                  x={cx - logoSize / 2}
                  y={cy - size * 0.28}
                  width={logoSize}
                  height={logoSize}
                  opacity={1}
                  filter={`url(#logo-glow-${uid})`}
                />
              </>
            );
          })()}

          <text x={cx} y={cy - size * 0.06} textAnchor="middle" dominantBaseline="middle" fill="white" fontWeight="bold" fontSize={size * 0.14}>
            {value != null ? value.toFixed(0) : "--"}
          </text>
          <text x={cx} y={cy + size * 0.08} textAnchor="middle" dominantBaseline="middle" fill="rgba(255,255,255,0.55)" fontSize={size * 0.055}>{unit}</text>
          <text x={cx} y={cy + size * 0.26} textAnchor="middle" dominantBaseline="middle" fill="white" fontWeight="bold" fontSize={size * 0.11}>
            {satTemp != null ? satTemp.toFixed(1) : "--"}
          </text>
          <text x={cx} y={cy + size * 0.35} textAnchor="middle" dominantBaseline="middle" fill="rgba(255,255,255,0.6)" fontWeight="600" fontSize={size * 0.07}>°F</text>
        </svg>

        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "50%",
            pointerEvents: "none",
            background: `
              radial-gradient(ellipse 55% 35% at 38% 15%, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.05) 30%, transparent 55%),
              radial-gradient(ellipse 40% 20% at 60% 82%, rgba(255,255,255,0.03) 0%, transparent 50%),
              linear-gradient(170deg, rgba(255,255,255,0.08) 0%, transparent 30%)
            `,
            boxShadow: `
              inset 0 2px 4px rgba(255,255,255,0.08),
              inset 0 -3px 8px rgba(0,0,0,0.4),
              inset 4px 0 10px rgba(0,0,0,0.1),
              inset -4px 0 10px rgba(0,0,0,0.1),
              0 16px 48px -8px ${colors.glow},
              0 8px 24px -6px rgba(0,0,0,0.6)
            `,
            border: "1px solid rgba(255,255,255,0.06)",
          }}
        />
      </div>
    </div>
  );
}

function MiniGauge({
  value,
  min,
  max,
  unit,
  label,
  status,
  size = 80,
}: {
  value: number | null | undefined;
  min: number;
  max: number;
  unit: string;
  label: string;
  status?: "pass" | "warning" | "fail" | "info";
  size?: number;
}) {
  const cx = size / 2;
  const cy = size / 2 + 4;
  const radius = size * 0.35;
  const sw = size * 0.07;
  const startAngle = 150;
  const endAngle = 390;
  const totalAngle = endAngle - startAngle;

  const clampedValue = value != null ? Math.max(min, Math.min(max, value)) : null;
  const valueAngle = clampedValue != null
    ? startAngle + ((clampedValue - min) / (max - min)) * totalAngle
    : null;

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

  const greenStart = startAngle + totalAngle * 0.25;
  const greenEnd = startAngle + totalAngle * 0.65;

  const statusColor = status === "pass" ? "#22c55e" : status === "warning" ? "#f59e0b" : status === "fail" ? "#ef4444" : "#94a3b8";

  return (
    <div className="flex flex-col items-center gap-0" data-testid={`mini-gauge-${label.toLowerCase().replace(/\s+/g, '-')}`}>
      <svg width={size} height={size * 0.7} viewBox={`0 0 ${size} ${size * 0.7}`}>
        <path d={arcPath(startAngle, greenStart, radius)} fill="none" stroke="#f59e0b" strokeWidth={sw} strokeLinecap="round" opacity={0.4} />
        <path d={arcPath(greenStart, greenEnd, radius)} fill="none" stroke="#22c55e" strokeWidth={sw} strokeLinecap="round" opacity={0.4} />
        <path d={arcPath(greenEnd, endAngle, radius)} fill="none" stroke="#ef4444" strokeWidth={sw} strokeLinecap="round" opacity={0.4} />
        {valueAngle != null && (
          <>
            <line
              x1={cx} y1={cy}
              x2={cx + radius * 0.75 * Math.cos((valueAngle * Math.PI) / 180)}
              y2={cy + radius * 0.75 * Math.sin((valueAngle * Math.PI) / 180)}
              stroke={statusColor} strokeWidth={2} strokeLinecap="round"
            />
            <circle cx={cx} cy={cy} r={3} fill={statusColor} />
          </>
        )}
        <text x={size * 0.12} y={size * 0.12} textAnchor="start" className="fill-muted-foreground" fontSize={size * 0.11}>{unit}</text>
      </svg>
      <span className={`text-base font-bold tabular-nums -mt-1 ${
        status === "pass" ? "text-emerald-600 dark:text-emerald-400" :
        status === "warning" ? "text-amber-600 dark:text-amber-400" :
        status === "fail" ? "text-red-600 dark:text-red-400" : "text-foreground"
      }`}>
        {value != null ? value.toFixed(1) : "--"}
      </span>
      <span className="text-[9px] text-muted-foreground uppercase tracking-wider text-center leading-tight font-medium">{label}</span>
    </div>
  );
}

function DataRow({ label, value, unit, highlight, desc }: { label: string; value: any; unit?: string; highlight?: boolean; desc?: string }) {
  const [showDesc, setShowDesc] = useState(false);
  const slugId = label.toLowerCase().replace(/[^a-z0-9]/g, "-");
  return (
    <div className="py-1">
      <div className="flex justify-between gap-2">
        {desc ? (
          <button
            type="button"
            className={`text-sm text-left text-muted-foreground hover:text-foreground focus:text-foreground focus:outline-none flex items-center gap-1 ${showDesc ? "text-foreground" : ""}`}
            onClick={() => setShowDesc(!showDesc)}
            aria-expanded={showDesc}
            aria-controls={`desc-${slugId}`}
            data-testid={`toggle-desc-${slugId}`}
          >
            {label}
            <Info className={`w-3 h-3 shrink-0 transition-colors ${showDesc ? "text-blue-500" : "text-blue-400"}`} />
          </button>
        ) : (
          <span className="text-muted-foreground text-sm">{label}</span>
        )}
        <span className={`text-sm tabular-nums ${highlight ? "font-bold" : "font-semibold"}`}>
          {value ?? "--"}{unit ? ` ${unit}` : ""}
        </span>
      </div>
      {showDesc && desc && (
        <p id={`desc-${slugId}`} className="text-[11px] text-muted-foreground/80 leading-relaxed mt-1 pl-1 border-l-2 border-blue-200 dark:border-blue-800" data-testid={`desc-${slugId}`}>{desc}</p>
      )}
    </div>
  );
}

type TabId = "info" | "outdoor" | "indoor" | "electrical" | "environment" | "diagnosis";

const tabIcons: { id: TabId; icon: any; label: string }[] = [
  { id: "info", icon: Settings2, label: "Config" },
  { id: "outdoor", icon: Fan, label: "Condenser" },
  { id: "indoor", icon: Airplay, label: "Air Handler" },
  { id: "electrical", icon: CircuitBoard, label: "Electrical" },
  { id: "environment", icon: CloudSun, label: "Weather" },
  { id: "diagnosis", icon: ClipboardCheck, label: "Diagnosis" },
];

export default function Gauges() {
  const [, navigate] = useLocation();
  const goBack = useGoBack("/");
  const { toast } = useToast();
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [selectedReadingIdx, setSelectedReadingIdx] = useState<number>(-1);
  const [activeTab, setActiveTab] = useState<TabId>("info");
  const [fetchingWeather, setFetchingWeather] = useState(false);
  const [liveWeather, setLiveWeather] = useState<{ atmosphericPressure: number; elevation: number; weatherTemp: number; weatherHumidity: number; dewPoint: number } | null>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [scannerOpen, setScannerOpen] = useState<"outdoor" | "indoor" | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [warrantyData, setWarrantyData] = useState<Record<string, any>>({});
  const [warrantyLoading, setWarrantyLoading] = useState<Record<string, boolean>>({});
  const [showCompletePrompt, setShowCompletePrompt] = useState(false);
  const [showIdleReminder, setShowIdleReminder] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastReadingCountRef = useRef<number>(0);
  const loadSavedProbeAssignments = (): Record<string, ProbeAssignment> => {
    try {
      const raw = localStorage.getItem("hvacpro_probe_assignments");
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  };

  const saveProbeAssignment = (serial: string, assignment: ProbeAssignment, model?: string, label?: string) => {
    try {
      const existing = loadSavedProbeAssignments();
      existing[serial] = assignment;
      localStorage.setItem("hvacpro_probe_assignments", JSON.stringify(existing));
      const meta = JSON.parse(localStorage.getItem("hvacpro_probe_meta") || "{}");
      meta[serial] = { model: model || "", label: label || "", lastSeen: Date.now() };
      localStorage.setItem("hvacpro_probe_meta", JSON.stringify(meta));
    } catch {}
  };

  const getProbeNickname = (serial: string): string | null => {
    try {
      const nicknames = JSON.parse(localStorage.getItem("hvacpro_probe_nicknames") || "{}");
      return nicknames[serial] || null;
    } catch { return null; }
  };

  const setProbeNickname = (serial: string, name: string) => {
    try {
      const nicknames = JSON.parse(localStorage.getItem("hvacpro_probe_nicknames") || "{}");
      nicknames[serial] = name;
      localStorage.setItem("hvacpro_probe_nicknames", JSON.stringify(nicknames));
    } catch {}
  };

  const [testoLive, setTestoLive] = useState<Record<string, number>>({});
  const [testoLiveActive, setTestoLiveActive] = useState(false);
  const [testoLiveStatus, setTestoLiveStatus] = useState<"idle" | "checking" | "connected" | "unavailable">("idle");
  const testoLiveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [testoProbes, setTestoProbes] = useState<Array<{ serial: string; model: string; label: string; readings: Record<string, number | string>; fields: string[] }>>([]);
  const [probeAssignments, setProbeAssignments] = useState<Record<string, ProbeAssignment>>({});
  const probeAssignmentsRef = useRef<Record<string, ProbeAssignment>>({});
  const [showProbeConfig, setShowProbeConfig] = useState(false);

  const [fpLive, setFpLive] = useState<Record<string, number>>({});
  const [fpActive, setFpActive] = useState(false);
  const [fpStatus, setFpStatus] = useState<"idle" | "scanning" | "connected" | "unavailable">("idle");
  const [fpProbes, setFpProbes] = useState<FieldpieceProbe[]>([]);
  const [fpAssignments, setFpAssignments] = useState<Record<string, FieldpieceAssignment>>({});
  const fpAssignmentsRef = useRef<Record<string, FieldpieceAssignment>>({});
  const [showFpConfig, setShowFpConfig] = useState(false);
  const fpActiveRef = useRef(false);

  const [saueActive, setSaueActive] = useState(false);
  const [saueStatus, setSaueStatus] = useState<"idle" | "scanning" | "connected" | "unavailable">("idle");
  const [saueProbes, setSaueProbes] = useState<SauermannProbe[]>([]);
  const [combustionLive, setCombustionLive] = useState<CombustionReading>({});
  const [combustionDiag, setCombustionDiag] = useState<CombustionDiagResult[]>([]);
  const [showCombustionPanel, setShowCombustionPanel] = useState(false);
  const [expandedCombField, setExpandedCombField] = useState<string | null>(null);
  const saueActiveRef = useRef(false);

  const checkWarranty = async (unitType: "outdoor" | "indoor") => {
    if (!session) return;
    const make = unitType === "outdoor" ? session.outdoorUnitMake : session.indoorUnitMake;
    const specs = unitType === "outdoor" ? session.outdoorUnitSpecs : session.indoorUnitSpecs;
    if (!make) return;
    setWarrantyLoading(prev => ({ ...prev, [unitType]: true }));
    try {
      const res = await fetch(resolveUrl("/api/warranty-check"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ make, specs }),
      });
      const data = await res.json();
      setWarrantyData(prev => ({ ...prev, [unitType]: data }));
    } catch {
      toast({ title: "Warranty check failed", variant: "destructive" });
    } finally {
      setWarrantyLoading(prev => ({ ...prev, [unitType]: false }));
    }
  };

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());

  const iceServersRef = useRef<RTCIceServer[]>([
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun3.l.google.com:19302" },
    { urls: "stun:stun4.l.google.com:19302" },
    { urls: "turn:openrelay.metered.ca:80", username: "openrelayproject", credential: "openrelayproject" },
    { urls: "turn:openrelay.metered.ca:443", username: "openrelayproject", credential: "openrelayproject" },
    { urls: "turns:openrelay.metered.ca:443", username: "openrelayproject", credential: "openrelayproject" },
  ]);

  useEffect(() => {
    fetch(resolveUrl("/api/turn-credentials"))
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data?.iceServers?.length) {
          iceServersRef.current = [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
            ...data.iceServers,
          ];
        }
      })
      .catch(() => {});
  }, []);

  const createPeerForViewer = useCallback((viewerId: string) => {
    const stream = streamRef.current;
    if (!stream) return;

    const existing = peerConnectionsRef.current.get(viewerId);
    if (existing) existing.close();

    const pc = new RTCPeerConnection({
      iceServers: iceServersRef.current,
      iceTransportPolicy: "all",
    });
    peerConnectionsRef.current.set(viewerId, pc);

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.ontrack = (event) => {
      if (event.track.kind === "audio") {
        console.log("[WebRTC] Receiving viewer audio");
        const audioEl = document.createElement("audio");
        audioEl.srcObject = event.streams[0] || new MediaStream([event.track]);
        audioEl.autoplay = true;
        audioEl.id = `viewer-audio-${viewerId}`;
        const old = document.getElementById(`viewer-audio-${viewerId}`);
        if (old) old.remove();
        document.body.appendChild(audioEl);
      }
    };

    pc.onnegotiationneeded = async () => {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWsMessage({ type: "webrtc_offer", offer, targetId: viewerId });
      } catch (err) {
        console.error("[WebRTC] Renegotiation error:", err);
      }
    };

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        sendWsMessage({ type: "webrtc_ice", candidate: e.candidate, targetId: viewerId });
      }
    };

    pc.oniceconnectionstatechange = () => {
      console.log(`[WebRTC] ICE state for ${viewerId}: ${pc.iceConnectionState}`);
    };

    pc.createOffer().then((offer) => {
      pc.setLocalDescription(offer);
      sendWsMessage({ type: "webrtc_offer", offer, targetId: viewerId });
    }).catch((err) => console.error("[WebRTC] Offer error:", err));
  }, []);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    peerConnectionsRef.current.forEach((pc, viewerId) => {
      pc.close();
      const audioEl = document.getElementById(`viewer-audio-${viewerId}`);
      if (audioEl) audioEl.remove();
    });
    peerConnectionsRef.current.clear();
    sendWsMessage({ type: "camera_stopped" });
    setCameraOn(false);
  }, []);

  const getMediaDevices = useCallback(() => {
    if (navigator.mediaDevices?.getUserMedia) {
      return navigator.mediaDevices;
    }
    const nav = navigator as any;
    const legacyGetUserMedia = nav.getUserMedia || nav.webkitGetUserMedia || nav.mozGetUserMedia;
    if (legacyGetUserMedia) {
      return {
        getUserMedia: (constraints: MediaStreamConstraints) =>
          new Promise<MediaStream>((resolve, reject) => {
            legacyGetUserMedia.call(navigator, constraints, resolve, reject);
          }),
      };
    }
    return null;
  }, []);

  const startCamera = useCallback(async (facing: "environment" | "user" = "environment") => {
    try {
      const devices = getMediaDevices();
      if (!devices) {
        toast({ title: "Camera Unavailable", description: "Camera access is not supported in this browser. Try opening the app directly in Safari.", variant: "destructive" });
        return;
      }
      const stream = await devices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: true,
      });
      streamRef.current = stream;
      setCameraOn(true);
      sendWsMessage({ type: "upgrade_to_broadcaster" });
    } catch (err: any) {
      toast({ title: "Camera Error", description: err.message || "Could not access camera", variant: "destructive" });
    }
  }, [toast, selectedSessionId, getMediaDevices]);

  useEffect(() => {
    streamRef.current?.getAudioTracks().forEach(t => { t.enabled = !micMuted; });
  }, [micMuted]);

  const toggleMic = useCallback(() => {
    setMicMuted(prev => !prev);
  }, []);

  const flipCamera = useCallback(async () => {
    const newFacing = facingMode === "environment" ? "user" : "environment";
    setFacingMode(newFacing);

    streamRef.current?.getVideoTracks().forEach((t) => t.stop());

    try {
      const devices = getMediaDevices();
      if (!devices) return;
      const newVideoStream = await devices.getUserMedia({
        video: { facingMode: newFacing, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      const newVideoTrack = newVideoStream.getVideoTracks()[0];
      const existingAudioTracks = streamRef.current?.getAudioTracks() || [];
      const combinedStream = new MediaStream([newVideoTrack, ...existingAudioTracks]);
      streamRef.current = combinedStream;
      if (videoRef.current) {
        videoRef.current.srcObject = combinedStream;
      }

      peerConnectionsRef.current.forEach((pc, viewerId) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === "video");
        if (sender && newVideoTrack) {
          sender.replaceTrack(newVideoTrack);
        }
      });
    } catch (err: any) {
      toast({ title: "Camera Error", description: err.message || "Could not switch camera", variant: "destructive" });
    }
  }, [facingMode, toast, getMediaDevices]);

  useEffect(() => {
    if (cameraOn && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraOn]);

  const applyProbeData = useCallback((probes: Array<{ serial: string; model: string; label: string; readings: Record<string, number | string>; fields: string[] }>, assignments: Record<string, ProbeAssignment>) => {
    const allMapped: Record<string, number> = {};
    for (const probe of probes) {
      const assignment = assignments[probe.serial] || "auto";
      const m = mapTestoReadingsToFields(probe.readings, probe.model, assignment);
      Object.assign(allMapped, m);
    }
    setTestoLive(allMapped);
    if (selectedSessionId) {
      sendWsMessage({ type: "testo_live_update", data: allMapped, sessionId: selectedSessionId });
    }
  }, [selectedSessionId]);

  const testoActiveRef = useRef(false);
  const testoFailCountRef = useRef(0);

  const pollTestoLive = useCallback(async () => {
    if (!testoActiveRef.current) return;
    try {
      const data = await fetchTestoLiveData();
      if (data && testoActiveRef.current) {
        const parsed = parseTestoLiveReadings(data);
        setTestoProbes(parsed.probes);
        applyProbeData(parsed.probes, probeAssignmentsRef.current);
        setTestoLiveStatus("connected");
        testoFailCountRef.current = 0;
        if (testoActiveRef.current) {
          testoLiveTimerRef.current = setTimeout(pollTestoLive, 2000) as any;
        }
      } else if (testoActiveRef.current) {
        testoFailCountRef.current++;
        if (testoFailCountRef.current >= 5) {
          setTestoLiveStatus("unavailable");
          setTestoLiveActive(false);
          testoActiveRef.current = false;
        } else {
          setTestoLiveStatus("checking");
          testoLiveTimerRef.current = setTimeout(pollTestoLive, 3000) as any;
        }
      }
    } catch (err) {
      if (testoActiveRef.current) {
        testoFailCountRef.current++;
        if (testoFailCountRef.current >= 5) {
          setTestoLiveStatus("unavailable");
          setTestoLiveActive(false);
          testoActiveRef.current = false;
        } else {
          testoLiveTimerRef.current = setTimeout(pollTestoLive, 3000) as any;
        }
      }
    }
  }, [applyProbeData]);

  const startTestoLive = useCallback(async () => {
    setTestoLiveStatus("checking");
    const data = await fetchTestoLiveData();
    if (!data) {
      setTestoLiveStatus("unavailable");
      setTimeout(() => setTestoLiveStatus("idle"), 3000);
      return;
    }
    const parsed = parseTestoLiveReadings(data);
    setTestoProbes(parsed.probes);

    if (Object.keys(probeAssignmentsRef.current).length === 0) {
      const defaults: Record<string, ProbeAssignment> = {};
      let needsConfig = false;
      let allRecognized = true;

      const saved = loadSavedProbeAssignments();

      for (const probe of parsed.probes) {
        if (saved[probe.serial]) {
          defaults[probe.serial] = saved[probe.serial];
        } else {
          allRecognized = false;
        }
      }

      if (!allRecognized) {
        const assignedValues = new Set(Object.values(defaults));

        const unsavedTempProbes = parsed.probes.filter(p =>
          !defaults[p.serial] && Object.keys(p.readings).some(k => k.toLowerCase().includes("temp") || k.toLowerCase().includes("temperature"))
        );

        for (const probe of unsavedTempProbes) {
          if (!assignedValues.has("suctionLineTemp")) {
            defaults[probe.serial] = "suctionLineTemp";
            assignedValues.add("suctionLineTemp");
          } else if (!assignedValues.has("liquidLineTemp")) {
            defaults[probe.serial] = "liquidLineTemp";
            assignedValues.add("liquidLineTemp");
          }
          needsConfig = true;
        }

        const unsavedPressureProbes = parsed.probes.filter(p =>
          !defaults[p.serial] && Object.keys(p.readings).some(k => k.toLowerCase().includes("pressure"))
        );

        for (const probe of unsavedPressureProbes) {
          if (!assignedValues.has("lowPressure")) {
            defaults[probe.serial] = "lowPressure";
            assignedValues.add("lowPressure");
          } else if (!assignedValues.has("highPressure")) {
            defaults[probe.serial] = "highPressure";
            assignedValues.add("highPressure");
          }
          needsConfig = true;
        }
      }

      setProbeAssignments(defaults);
      probeAssignmentsRef.current = defaults;

      if (needsConfig && !allRecognized) {
        setShowProbeConfig(true);
      }
    }

    applyProbeData(parsed.probes, probeAssignmentsRef.current);

    setTestoLiveStatus("connected");
    setTestoLiveActive(true);
    testoActiveRef.current = true;
    testoFailCountRef.current = 0;

    if (testoLiveTimerRef.current) clearTimeout(testoLiveTimerRef.current as any);
    testoLiveTimerRef.current = setTimeout(pollTestoLive, 2000) as any;
  }, [applyProbeData, pollTestoLive]);

  const stopTestoLive = useCallback(() => {
    testoActiveRef.current = false;
    setTestoLiveActive(false);
    setTestoLiveStatus("idle");
    setTestoLive({});
    setTestoProbes([]);
    setProbeAssignments({});
    probeAssignmentsRef.current = {};
    setShowProbeConfig(false);
    if (testoLiveTimerRef.current) {
      clearTimeout(testoLiveTimerRef.current as any);
      testoLiveTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      testoActiveRef.current = false;
      if (testoLiveTimerRef.current) {
        clearTimeout(testoLiveTimerRef.current as any);
        testoLiveTimerRef.current = null;
      }
    };
  }, []);

  const startFieldpieceScan = useCallback(async () => {
    setFpStatus("scanning");
    setFpProbes([]);
    fpActiveRef.current = true;

    try {
      const foundProbes: FieldpieceProbe[] = [];
      await scanForFieldpieceDevices((probe) => {
        if (!fpActiveRef.current) return;
        foundProbes.push(probe);
        setFpProbes([...foundProbes]);
      }, 12000);

      setTimeout(async () => {
        if (!fpActiveRef.current) return;
        if (foundProbes.length === 0) {
          setFpStatus("unavailable");
          setTimeout(() => { if (!fpActiveRef.current) setFpStatus("idle"); }, 3000);
          return;
        }

        let anyConnected = false;
        for (const probe of foundProbes) {
          if (!fpActiveRef.current) break;
          const ok = await fpConnectAndSubscribe(probe, (readings) => {
            setFpLive(prev => {
              const merged = { ...prev, ...readings };
              if (selectedSessionId) {
                sendWsMessage({ type: "fieldpiece_live_update", data: merged, sessionId: selectedSessionId });
              }
              return merged;
            });
          });
          if (ok) {
            probe.connected = true;
            anyConnected = true;
            setFpProbes(prev => prev.map(p => p.deviceId === probe.deviceId ? { ...p, connected: true } : p));
          }
        }

        if (anyConnected) {
          setFpStatus("connected");
          setFpActive(true);
          setShowFpConfig(true);
        } else {
          setFpStatus("unavailable");
          setTimeout(() => { if (!fpActiveRef.current) setFpStatus("idle"); }, 3000);
        }
      }, 13000);
    } catch (err: any) {
      console.error("[Fieldpiece] Scan error:", err);
      setFpStatus("unavailable");
      setTimeout(() => setFpStatus("idle"), 3000);
      toast({ title: "Fieldpiece scan failed", description: err?.message || "Check Bluetooth", variant: "destructive" });
    }
  }, [selectedSessionId, toast]);

  const stopFieldpieceLive = useCallback(async () => {
    fpActiveRef.current = false;
    setFpActive(false);
    setFpStatus("idle");
    setFpLive({});
    setShowFpConfig(false);
    try { await fpStopScan(); } catch {}
    for (const probe of fpProbes) {
      if (probe.connected) {
        try { await fpDisconnect(probe.deviceId); } catch {}
      }
    }
    setFpProbes([]);
    setFpAssignments({});
    fpAssignmentsRef.current = {};
  }, [fpProbes]);

  const startSauermannScan = useCallback(async () => {
    saueActiveRef.current = true;
    setSaueActive(true);
    setSaueStatus("scanning");
    setShowCombustionPanel(true);

    const fuelType = session?.notes?.match(/\[Combustion Fuel: ([^\]]+)\]/)?.[1] || "Natural Gas";

    try {
      await scanForSauermannDevices(async (probe) => {
        if (!saueActiveRef.current) return;
        setSaueProbes(prev => {
          if (prev.some(p => p.deviceId === probe.deviceId)) return prev;
          return [...prev, probe];
        });
        setSaueStatus("connected");

        const ok = await saueConnectAndSubscribe(probe, (readings) => {
          if (!saueActiveRef.current) return;
          setCombustionLive(prev => {
            const merged = { ...prev, ...readings };
            const diag = runCombustionDiagnostics(merged, fuelType);
            setCombustionDiag(diag);
            return merged;
          });
          setSaueProbes(prev => prev.map(p => p.deviceId === probe.deviceId ? { ...p, connected: true, readings: { ...p.readings, ...readings } } : p));
        });

        if (!ok) {
          setTimeout(() => { if (!saueActiveRef.current) setSaueStatus("idle"); }, 3000);
        }
      }, 15000);

      setTimeout(() => {
        if (saueActiveRef.current && saueStatus === "scanning") {
          setSaueStatus(prev => prev === "scanning" ? "idle" : prev);
        }
      }, 16000);
    } catch (err) {
      console.error("[Sauermann] Scan error:", err);
      setSaueStatus("unavailable");
    }
  }, [session]);

  const stopSauermannLive = useCallback(async () => {
    saueActiveRef.current = false;
    setSaueActive(false);
    setSaueStatus("idle");
    setShowCombustionPanel(false);
    try { await saueStopScan(); } catch {}
    for (const probe of saueProbes) {
      if (probe.connected) {
        try { await saueDisconnect(probe.deviceId); } catch {}
      }
    }
    setSaueProbes([]);
    setCombustionLive({});
    setCombustionDiag([]);
  }, [saueProbes]);

  useEffect(() => {
    return () => {
      fpActiveRef.current = false;
      saueActiveRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedSessionId) return;
    subscribeToSession(selectedSessionId, "viewer");
    const unsub = onSessionMessage((msg) => {
      if (msg.type === "reading_update") {
        queryClient.invalidateQueries({ queryKey: [`/api/sessions/${selectedSessionId}/readings`] });
      } else if (msg.type === "session_update") {
        queryClient.invalidateQueries({ queryKey: ["/api/sessions?slim=true"] });
      } else if (msg.type === "viewers") {
        setViewerCount(msg.count);
      } else if (msg.type === "viewer_joined" && msg.viewerId) {
        createPeerForViewer(msg.viewerId);
      } else if (msg.type === "webrtc_answer" && msg.fromId) {
        const pc = peerConnectionsRef.current.get(msg.fromId);
        if (pc && msg.answer) {
          pc.setRemoteDescription(new RTCSessionDescription(msg.answer)).catch(() => {});
        }
      } else if (msg.type === "webrtc_viewer_offer" && msg.fromId) {
        const pc = peerConnectionsRef.current.get(msg.fromId);
        if (pc && msg.offer) {
          (async () => {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.offer));
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendWsMessage({ type: "webrtc_viewer_answer", answer, targetId: msg.fromId });
            } catch (err) {
              console.error("[WebRTC] Viewer renegotiation error:", err);
            }
          })();
        }
      } else if (msg.type === "webrtc_ice" && msg.fromId) {
        const pc = peerConnectionsRef.current.get(msg.fromId);
        if (pc && msg.candidate) {
          pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        }
      }
    });
    return () => {
      unsub();
      stopCamera();
      disconnectWs();
      setViewerCount(0);
    };
  }, [selectedSessionId]);

  const handleShare = async () => {
    if (!selectedSessionId) return;
    try {
      const res = await apiRequest("POST", `/api/sessions/${selectedSessionId}/share`);
      const data = await res.json();
      const origin = isCapacitorNative() ? "https://hvacpro.replit.app" : window.location.origin;
      const url = `${origin}/live/${data.shareToken}`;
      setShareLink(url);
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({ title: "Live Link Copied!", description: "Share this link with your service manager" });
    } catch (err: any) {
      toast({ title: "Share Failed", description: err.message, variant: "destructive" });
    }
  };

  const updateSessionMutation = useMutation({
    mutationFn: async (data: Partial<TestSession>) => {
      const res = await apiRequest("PATCH", `/api/sessions/${selectedSessionId}`, data);
      return res.json();
    },
    onSuccess: (updatedSession) => {
      queryClient.setQueryData(["/api/sessions?slim=true"], (old: TestSession[] | undefined) => {
        if (!old) return old;
        return old.map(s => s.id === updatedSession.id ? updatedSession : s);
      });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions?slim=true"] });
      toast({ title: "Updated", description: "System configuration saved" });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const { data: sessions } = useQuery<TestSession[]>({
    queryKey: ["/api/sessions?slim=true"],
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

  const completeSessionMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("PATCH", `/api/sessions/${selectedSessionId}`, { status: "completed" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions?slim=true"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", selectedSessionId] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/summary"] });
      toast({ title: "Session Completed", description: "Session has been marked as completed." });
      setShowCompletePrompt(false);
      setShowIdleReminder(false);
      setSelectedSessionId("");
    },
  });

  const handleBackPress = useCallback(() => {
    if (session && session.status === "active") {
      setShowCompletePrompt(true);
    } else {
      goBack();
    }
  }, [session, goBack]);

  useEffect(() => {
    if (!session || session.status !== "active") {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      return;
    }
    const currentCount = readings?.length || 0;
    lastReadingCountRef.current = currentCount;
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      if (session?.status === "active") {
        setShowIdleReminder(true);
      }
    }, 10 * 60 * 1000);
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [readings?.length, session?.status, session?.id]);
  const activeReadingIdx = selectedReadingIdx >= 0 && readings && selectedReadingIdx < readings.length
    ? selectedReadingIdx
    : (readings && readings.length > 0 ? readings.length - 1 : -1);
  const latestReading = readings && activeReadingIdx >= 0 ? readings[activeReadingIdx] : null;

  const weatherFetchedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!session?.customerAddress || liveWeather || weatherFetchedRef.current === session.customerAddress) return;
    weatherFetchedRef.current = session.customerAddress;
    setFetchingWeather(true);
    getWeatherByAddress(session.customerAddress)
      .then((w) => {
        setLiveWeather(w);
        toast({ title: "Weather Auto-Loaded", description: `${w.weatherTemp}°F, ${w.weatherHumidity}% RH at ${session.customerAddress}` });
      })
      .catch(() => {})
      .finally(() => setFetchingWeather(false));
  }, [session?.customerAddress]);

  const performance = latestReading && session
    ? calculatePerformance(latestReading, session.nominalTonnage, session.nominalAirflow)
    : null;

  const getStatus = (val: number | null | undefined, low: number, high: number, warnLow: number, warnHigh: number): "pass" | "warning" | "fail" | "info" => {
    if (val == null) return "info";
    if (val < low || val > high) return "fail";
    if (val < warnLow || val > warnHigh) return "warning";
    return "pass";
  };

  const instrumentLive = {
    ...(testoLiveActive ? Object.fromEntries(
      Object.entries(testoLive).filter(([, v]) => v != null).map(([k, v]) => [k, v])
    ) : {}),
    ...(fpActive ? Object.fromEntries(
      Object.entries(fpLive).filter(([, v]) => v != null).map(([k, v]) => [k, v])
    ) : {}),
    ...(saueActive ? Object.fromEntries(
      Object.entries(combustionLive).filter(([, v]) => v != null).map(([k, v]) => [k, v])
    ) : {}),
  };
  const hasInstrumentData = Object.keys(instrumentLive).length > 0;

  const liveReading = latestReading ? {
    ...latestReading,
    ...instrumentLive,
  } : (hasInstrumentData ? instrumentLive as any : null);

  const lowSatTemp = liveReading?.evaporatingTemp ?? (liveReading?.lowPressure != null && session ? getSatTemp(liveReading.lowPressure, session.refrigerantType) : null);
  const highSatTemp = liveReading?.condensingTemp ?? (liveReading?.highPressure != null && session ? getSatTemp(liveReading.highPressure, session.refrigerantType) : null);

  if (liveReading) {
    if (liveReading.superheat == null && liveReading.suctionLineTemp != null && lowSatTemp != null) {
      liveReading.superheat = Math.round((liveReading.suctionLineTemp - lowSatTemp) * 10) / 10;
    } else if (liveReading.superheat == null && liveReading.lowPressure != null && liveReading.suctionLineTemp != null && session) {
      const sh = calculateSuperheat(liveReading.lowPressure, liveReading.suctionLineTemp, session.refrigerantType);
      if (sh != null) liveReading.superheat = sh;
    }
    if (liveReading.subcooling == null && liveReading.liquidLineTemp != null && highSatTemp != null) {
      liveReading.subcooling = Math.round((highSatTemp - liveReading.liquidLineTemp) * 10) / 10;
    } else if (liveReading.subcooling == null && liveReading.highPressure != null && liveReading.liquidLineTemp != null && session) {
      const sc = calculateSubcooling(liveReading.highPressure, liveReading.liquidLineTemp, session.refrigerantType);
      if (sc != null) liveReading.subcooling = sc;
    }
  }

  const superheatStatus = getStatus(liveReading?.superheat, 3, 25, 5, 15);
  const subcoolingStatus = getStatus(liveReading?.subcooling, 2, 20, 5, 14);
  const tempSplit = liveReading?.returnTemp != null && liveReading?.supplyTemp != null
    ? liveReading.returnTemp - liveReading.supplyTemp : null;
  const tempSplitStatus = getStatus(tempSplit, 12, 24, 16, 20);

  const renderTabContent = () => {
    if (!latestReading && !testoLiveActive && !fpActive && activeTab !== "info") {
      return (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-8">
            <Thermometer className="w-8 h-8 text-muted-foreground/30 mb-2" />
            <p className="text-sm text-muted-foreground">No readings yet</p>
            <p className="text-[10px] text-muted-foreground/60 mt-1">Tap "Testo Live Gauges" to stream probe data</p>
          </CardContent>
        </Card>
      );
    }

    switch (activeTab) {
      case "info": {
        const updateField = (field: string, value: any) => {
          updateSessionMutation.mutate({ [field]: value } as any);
        };
        const ConfigSelect = ({ label, field, value, options, displayFn }: { label: string; field: string; value: string | number | null | undefined; options: readonly (string | number)[]; displayFn?: (v: string) => string }) => (
          <div className="flex items-center justify-between py-2 border-b border-border/50 last:border-0">
            <span className="text-sm text-muted-foreground">{label}</span>
            <Select
              value={value != null ? String(value) : ""}
              onValueChange={(v) => {
                const parsed = typeof options[0] === "number" ? parseFloat(v) : v;
                updateField(field, parsed);
              }}
            >
              <SelectTrigger className="w-auto h-auto border-0 bg-transparent p-0 gap-1 text-sm font-medium shadow-none focus:ring-0 [&>svg]:w-3 [&>svg]:h-3" data-testid={`config-select-${field}`}>
                <SelectValue placeholder="--">{displayFn && value ? displayFn(String(value)) : (value != null ? String(value) : "--")}</SelectValue>
              </SelectTrigger>
              <SelectContent className="max-h-[300px]">
                {options.map((opt) => (
                  <SelectItem key={String(opt)} value={String(opt)}>
                    {displayFn ? displayFn(String(opt)) : String(opt)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        );
        return (
          <Card>
            <CardContent className="p-4 space-y-0">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">System Configuration</p>
              <ConfigSelect label="System Type" field="systemType" value={session?.systemType} options={SYSTEM_TYPES} />
              <ConfigSelect label="Indoor Unit" field="indoorUnitType" value={session?.indoorUnitType} options={INDOOR_UNIT_TYPES as unknown as string[]} />
              <ConfigSelect label="Refrigerant" field="refrigerantType" value={session?.refrigerantType} options={REFRIGERANT_TYPES} />
              <ConfigSelect label="Nominal Tonnage" field="nominalTonnage" value={session?.nominalTonnage} options={NOMINAL_TONNAGES} displayFn={(v) => `${v} Ton`} />
              <ConfigSelect label="Airflow / Ton" field="nominalAirflow" value={session?.nominalAirflow || 400} options={AIRFLOW_PER_TON} displayFn={(v) => `${v} CFM/Ton`} />
              <ConfigSelect label="SEER Rating" field="seerRating" value={session?.seerRating} options={SEER_RATINGS} displayFn={(v) => `SEER ${v}`} />
              <ConfigSelect label="Metering Device" field="meteringDevice" value={session?.meteringDevice} options={METERING_DEVICES} />
              <div className="border-t pt-3 mt-3">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Job Info</p>
                <DataRow label="Customer" value={session?.customerName} />
                <DataRow label="Address" value={session?.customerAddress} />
                <DataRow label="Technician" value={session?.technicianName} />
              </div>
              {session?.equipmentInfo && (
                <div className="border-t pt-3 mt-3">
                  <DataRow label="Equipment" value={session.equipmentInfo} />
                </div>
              )}
              <div className="border-t pt-3 mt-3">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Equipment Nameplate Scan</p>
                <div className="space-y-3">
                  <div className="rounded-lg border p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold">Outdoor Unit</span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs gap-1"
                        onClick={() => setScannerOpen("outdoor")}
                        data-testid="scan-outdoor-btn"
                      >
                        <ScanLine className="w-3 h-3" />
                        {session?.outdoorUnitMake ? "Re-scan" : "Scan"}
                      </Button>
                    </div>
                    {session?.outdoorUnitMake ? (
                      <div className="space-y-0">
                        <DataRow label="Make" value={session.outdoorUnitMake} />
                        <DataRow label="Model" value={session.outdoorUnitModel} />
                        <DataRow label="Serial" value={session.outdoorUnitSerial} />
                        {session.outdoorUnitSpecs && typeof session.outdoorUnitSpecs === "object" && (
                          <>
                            {(session.outdoorUnitSpecs as any).voltage && <DataRow label="Voltage" value={(session.outdoorUnitSpecs as any).voltage} />}
                            {(session.outdoorUnitSpecs as any).rla && <DataRow label="RLA" value={(session.outdoorUnitSpecs as any).rla} />}
                            {(session.outdoorUnitSpecs as any).lra && <DataRow label="LRA" value={(session.outdoorUnitSpecs as any).lra} />}
                            {(session.outdoorUnitSpecs as any).minCircuitAmpacity && <DataRow label="MCA" value={(session.outdoorUnitSpecs as any).minCircuitAmpacity} />}
                            {(session.outdoorUnitSpecs as any).maxFuseSize && <DataRow label="Max Fuse" value={(session.outdoorUnitSpecs as any).maxFuseSize} />}
                            {(session.outdoorUnitSpecs as any).yearManufactured && <DataRow label="Year" value={(session.outdoorUnitSpecs as any).yearManufactured} />}
                          </>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs gap-1 mt-2 w-full"
                          onClick={() => checkWarranty("outdoor")}
                          disabled={warrantyLoading.outdoor}
                          data-testid="check-warranty-outdoor"
                        >
                          {warrantyLoading.outdoor ? <Loader2 className="w-3 h-3 animate-spin" /> : <Shield className="w-3 h-3" />}
                          Check Warranty
                        </Button>
                        {warrantyData.outdoor && (
                          <div className="mt-2 p-2 rounded bg-muted/50 text-xs space-y-1" data-testid="warranty-result-outdoor">
                            <div className="flex items-center gap-1 font-semibold">
                              {warrantyData.outdoor.warrantyStatus === "active" ? (
                                <><ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /><span className="text-emerald-600 dark:text-emerald-400">Warranty Active</span></>
                              ) : warrantyData.outdoor.warrantyStatus === "expired" ? (
                                <><ShieldX className="w-3.5 h-3.5 text-red-500" /><span className="text-red-600 dark:text-red-400">Warranty Expired</span></>
                              ) : (
                                <><ShieldQuestion className="w-3.5 h-3.5 text-muted-foreground" /><span className="text-muted-foreground">Unknown</span></>
                              )}
                            </div>
                            <p className="text-muted-foreground">{warrantyData.outdoor.message}</p>
                            {warrantyData.outdoor.partsWarranty && (
                              <p>Parts: {warrantyData.outdoor.partsWarranty.remainingYears}yr remaining</p>
                            )}
                            {warrantyData.outdoor.compressorWarranty && (
                              <p>Compressor: {warrantyData.outdoor.compressorWarranty.remainingYears}yr remaining</p>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground/60">Not scanned yet</p>
                    )}
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold">Indoor Unit</span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs gap-1"
                        onClick={() => setScannerOpen("indoor")}
                        data-testid="scan-indoor-btn"
                      >
                        <ScanLine className="w-3 h-3" />
                        {session?.indoorUnitMake ? "Re-scan" : "Scan"}
                      </Button>
                    </div>
                    {session?.indoorUnitMake ? (
                      <div className="space-y-0">
                        <DataRow label="Make" value={session.indoorUnitMake} />
                        <DataRow label="Model" value={session.indoorUnitModel} />
                        <DataRow label="Serial" value={session.indoorUnitSerial} />
                        {session.indoorUnitSpecs && typeof session.indoorUnitSpecs === "object" && (
                          <>
                            {(session.indoorUnitSpecs as any).voltage && <DataRow label="Voltage" value={(session.indoorUnitSpecs as any).voltage} />}
                            {(session.indoorUnitSpecs as any).rla && <DataRow label="RLA" value={(session.indoorUnitSpecs as any).rla} />}
                            {(session.indoorUnitSpecs as any).yearManufactured && <DataRow label="Year" value={(session.indoorUnitSpecs as any).yearManufactured} />}
                          </>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs gap-1 mt-2 w-full"
                          onClick={() => checkWarranty("indoor")}
                          disabled={warrantyLoading.indoor}
                          data-testid="check-warranty-indoor"
                        >
                          {warrantyLoading.indoor ? <Loader2 className="w-3 h-3 animate-spin" /> : <Shield className="w-3 h-3" />}
                          Check Warranty
                        </Button>
                        {warrantyData.indoor && (
                          <div className="mt-2 p-2 rounded bg-muted/50 text-xs space-y-1" data-testid="warranty-result-indoor">
                            <div className="flex items-center gap-1 font-semibold">
                              {warrantyData.indoor.warrantyStatus === "active" ? (
                                <><ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /><span className="text-emerald-600 dark:text-emerald-400">Warranty Active</span></>
                              ) : warrantyData.indoor.warrantyStatus === "expired" ? (
                                <><ShieldX className="w-3.5 h-3.5 text-red-500" /><span className="text-red-600 dark:text-red-400">Warranty Expired</span></>
                              ) : (
                                <><ShieldQuestion className="w-3.5 h-3.5 text-muted-foreground" /><span className="text-muted-foreground">Unknown</span></>
                              )}
                            </div>
                            <p className="text-muted-foreground">{warrantyData.indoor.message}</p>
                            {warrantyData.indoor.partsWarranty && (
                              <p>Parts: {warrantyData.indoor.partsWarranty.remainingYears}yr remaining</p>
                            )}
                            {warrantyData.indoor.compressorWarranty && (
                              <p>Compressor: {warrantyData.indoor.compressorWarranty.remainingYears}yr remaining</p>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground/60">Not scanned yet</p>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        );
      }

      case "outdoor":
        return (
          <>
            <div className="grid grid-cols-4 gap-1 px-2">
              <MiniGauge value={liveReading?.suctionLineTemp} min={20} max={80} unit="°F" label="Suction Line" status={getStatus(liveReading?.suctionLineTemp, 20, 70, 35, 65)} />
              <MiniGauge value={liveReading?.superheat} min={0} max={30} unit="°F" label="Superheat" status={superheatStatus} />
              <MiniGauge value={liveReading?.subcooling} min={0} max={25} unit="°F" label="Subcooling" status={subcoolingStatus} />
              <MiniGauge value={liveReading?.liquidLineTemp} min={60} max={120} unit="°F" label="Liquid Line" status={getStatus(liveReading?.liquidLineTemp, 60, 110, 70, 100)} />
            </div>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Outdoor Measurements</p>
                <DataRow label="Low Pressure" value={liveReading?.lowPressure?.toFixed(0)} unit="PSIG" />
                <DataRow label="Low Sat Temp" value={lowSatTemp?.toFixed(1)} unit="°F" />
                <DataRow label="Suction Line Temp" value={liveReading?.suctionLineTemp?.toFixed(1)} unit="°F" />
                <DataRow label="Superheat" value={liveReading?.superheat?.toFixed(1)} unit="°F" highlight />
                <div className="border-t my-2" />
                <DataRow label="High Pressure" value={liveReading?.highPressure?.toFixed(0)} unit="PSIG" />
                <DataRow label="High Sat Temp" value={highSatTemp?.toFixed(1)} unit="°F" />
                <DataRow label="Liquid Line Temp" value={liveReading?.liquidLineTemp?.toFixed(1)} unit="°F" />
                <DataRow label="Subcooling" value={liveReading?.subcooling?.toFixed(1)} unit="°F" highlight />
                <div className="border-t my-2" />
                <DataRow label="Discharge Line Temp" value={liveReading?.dischargeLineTemp?.toFixed(1)} unit="°F" />
                <DataRow label="Compression Ratio" value={liveReading?.compressionRatio?.toFixed(2)} unit=":1" />
                <DataRow label="Outdoor Air Temp" value={liveReading?.outdoorAirTemp?.toFixed(1)} unit="°F" />
              </CardContent>
            </Card>
          </>
        );

      case "indoor": {
        const rTemp = latestReading?.returnTemp;
        const rRh = latestReading?.returnRh;
        const sTemp = latestReading?.supplyTemp;
        const sRh = latestReading?.supplyRh;
        const rWetBulb = (rTemp != null && rRh != null) ? (latestReading?.returnWetBulb ?? calcWetBulb(rTemp, rRh)) : latestReading?.returnWetBulb;
        const sWetBulb = (sTemp != null && sRh != null) ? (latestReading?.supplyWetBulb ?? calcWetBulb(sTemp, sRh)) : latestReading?.supplyWetBulb;
        const rDewPoint = (rTemp != null && rRh != null) ? calcDewPoint(rTemp, rRh) : null;
        const sDewPoint = (sTemp != null && sRh != null) ? calcDewPoint(sTemp, sRh) : null;
        const rEnthalpy = (rTemp != null && rRh != null) ? calcEnthalpy(rTemp, rRh) : null;
        const sEnthalpy = (sTemp != null && sRh != null) ? calcEnthalpy(sTemp, sRh) : null;
        const enthalpyDiff = (rEnthalpy != null && sEnthalpy != null) ? Math.round((rEnthalpy - sEnthalpy) * 10) / 10 : null;
        const rHR = (rTemp != null && rRh != null) ? calcHumidityRatio(rTemp, rRh) : null;
        const sHR = (sTemp != null && sRh != null) ? calcHumidityRatio(sTemp, sRh) : null;
        const rGrains = rHR != null ? Math.round(rHR * 7000 * 10) / 10 : null;
        const sGrains = sHR != null ? Math.round(sHR * 7000 * 10) / 10 : null;
        const rSpecVol = (rTemp != null && rRh != null) ? calcSpecificVolume(rTemp, rRh) : null;
        const sSpecVol = (sTemp != null && sRh != null) ? calcSpecificVolume(sTemp, sRh) : null;
        const measuredAirflow = latestReading?.airflowEstimated;
        const tons = session?.nominalTonnage || 3;
        const cfmPerTon = session?.nominalAirflow || 400;
        const estimatedAirflow = Math.round(tons * cfmPerTon);
        const airflow = measuredAirflow ?? estimatedAirflow;
        const airflowIsMeasured = measuredAirflow != null;
        const sensibleBtu = (rTemp != null && sTemp != null && airflow != null) ? Math.round(1.08 * airflow * (rTemp - sTemp)) : null;
        const totalBtu = (rEnthalpy != null && sEnthalpy != null && airflow != null) ? Math.round(4.5 * airflow * (rEnthalpy - sEnthalpy)) : null;
        const latentBtu = (totalBtu != null && sensibleBtu != null) ? totalBtu - sensibleBtu : null;
        const shr = (totalBtu != null && sensibleBtu != null && totalBtu > 0) ? Math.round((sensibleBtu / totalBtu) * 100) / 100 : null;
        const grainsDiff = (rGrains != null && sGrains != null) ? Math.round((rGrains - sGrains) * 10) / 10 : null;

        return (
          <>
            <div className="grid grid-cols-4 gap-1 px-2">
              <MiniGauge value={rTemp} min={60} max={90} unit="°F" label="Return" status="info" />
              <MiniGauge value={sTemp} min={40} max={80} unit="°F" label="Supply" status="info" />
              <MiniGauge value={tempSplit} min={0} max={30} unit="°F" label="Temp Split" status={tempSplitStatus} />
              <MiniGauge value={rRh} min={0} max={100} unit="%" label="Return RH" status="info" />
            </div>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Return Air</p>
                <DataRow label="Temperature" value={rTemp?.toFixed(1)} unit="°F" desc="Dry bulb temperature of air returning to the unit from the conditioned space. This is what the thermostat reads. Higher return temps mean the system has more work to do." />
                <DataRow label="Relative Humidity" value={rRh?.toFixed(1)} unit="%" desc="How saturated the return air is with moisture, as a percentage. Ideal indoor RH is 40-60%. High RH means the space feels muggy even if the temp is right — the system isn't removing enough moisture." />
                <DataRow label="Wet Bulb" value={rWetBulb?.toFixed(1)} unit="°F" desc="The lowest temperature air can reach through evaporation alone. It combines the effects of both temperature and humidity into one number. It's always between dry bulb and dew point. Engineers use wet bulb to size equipment and rate coil performance because it accounts for the total heat load, not just temperature." />
                <DataRow label="Dew Point" value={rDewPoint?.toFixed(1)} unit="°F" desc="The temperature where moisture starts condensing out of the air. If the coil temperature is below this, water will form on the coil and drain away — that's dehumidification. If dew point is high (above 60°F), the space will feel uncomfortable regardless of thermostat setting." />
                <DataRow label="Enthalpy" value={rEnthalpy?.toFixed(1)} unit="Btu/lb" desc="The total heat energy in the air — both the sensible heat you can feel (temperature) and the latent heat hiding in the moisture. This is the number that tells you the real cooling load. Two rooms at 75°F can have very different enthalpy if one is humid." />
                <DataRow label="Grains of Moisture" value={rGrains?.toFixed(1)} unit="gr/lb" desc="Actual amount of water vapor in each pound of air, measured in grains (7,000 grains = 1 pound). This is the most precise way to measure moisture. Typical indoor comfort is 50-70 grains. Comparing return vs. supply grains tells you exactly how much water the coil is pulling out." />
                <DataRow label="Humidity Ratio" value={rHR != null ? (rHR * 1000).toFixed(2) : undefined} unit="g/kg" desc="Same concept as grains but in metric units — grams of water per kilogram of dry air. Used in engineering calculations and psychrometric charts. To convert: grains per pound ÷ 7 ≈ grams per kilogram." />
                <DataRow label="Specific Volume" value={rSpecVol?.toFixed(2)} unit="ft³/lb" desc="How much space one pound of air takes up. Warmer air expands and takes up more space (humidity has a smaller but real effect too). This matters because the blower moves cubic feet, but cooling calculations are done per pound of air — so you need this to convert between the two." />
                <div className="border-t my-2" />
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Supply Air</p>
                <DataRow label="Temperature" value={sTemp?.toFixed(1)} unit="°F" desc="Dry bulb temperature of the air coming off the evaporator coil. This should be 15-20°F lower than return air. If the supply is too warm, check charge, airflow, and coil condition." />
                <DataRow label="Relative Humidity" value={sRh?.toFixed(1)} unit="%" desc="Humidity of the air leaving the coil. When the coil is doing good dehumidification work, supply RH is often high (80-95%) because the air has been cooled close to saturation. The actual value varies with coil design, airflow, and load conditions." />
                <DataRow label="Wet Bulb" value={sWetBulb?.toFixed(1)} unit="°F" desc="Supply air wet bulb shows how effective the coil is at removing both heat and moisture. A lower supply wet bulb means better dehumidification. Compare return and supply wet bulb to gauge total cooling work." />
                <DataRow label="Dew Point" value={sDewPoint?.toFixed(1)} unit="°F" desc="The dew point of air leaving the coil. This should be close to the coil surface temperature. If supply dew point is high, the coil isn't cold enough to condense moisture effectively — check superheat and airflow." />
                <DataRow label="Enthalpy" value={sEnthalpy?.toFixed(1)} unit="Btu/lb" desc="Total heat energy in the supply air. The drop from return enthalpy to supply enthalpy represents ALL the cooling work the system did — both temperature reduction and moisture removal. This is how you calculate true total capacity." />
                <DataRow label="Grains of Moisture" value={sGrains?.toFixed(1)} unit="gr/lb" desc="Moisture content of the supply air. Should be noticeably lower than return air grains. If the grains aren't dropping across the coil, the system is only doing sensible cooling (lowering temp) without dehumidifying." />
                <DataRow label="Humidity Ratio" value={sHR != null ? (sHR * 1000).toFixed(2) : undefined} unit="g/kg" desc="Metric moisture content of the supply air. Compare with return air humidity ratio — the difference shows how much moisture the coil removed per unit of air." />
                <DataRow label="Specific Volume" value={sSpecVol?.toFixed(2)} unit="ft³/lb" desc="Space occupied by each pound of supply air. Cooler supply air is denser (smaller specific volume), so the same ductwork moves more pounds of air when it's colder. This affects real delivered capacity." />
                <div className="border-t my-2" />
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Performance & Capacity</p>
                <DataRow label="Temperature Split" value={tempSplit?.toFixed(1)} unit="°F" highlight desc="The difference between return and supply air temperature. This only measures sensible cooling (the heat you can feel). Normal range is 15-22°F depending on conditions. A low split can mean low charge, poor airflow, or a dirty coil." />
                <DataRow label="Enthalpy Difference" value={enthalpyDiff?.toFixed(1)} unit="Btu/lb" desc="The drop in total heat energy across the coil. This captures BOTH sensible cooling (temperature) and latent cooling (moisture removal). This is the true measure of what the coil is doing. Temp split alone misses the moisture removal part." />
                <DataRow label="Grains Removed" value={grainsDiff?.toFixed(1)} unit="gr/lb" desc="How many grains of moisture the coil pulls from each pound of air. More grains removed = better dehumidification. If this number is zero or very low, the system is cooling without dehumidifying — common with oversized equipment or high airflow." />
                <DataRow label="Sensible Capacity" value={sensibleBtu?.toLocaleString()} unit="Btu/h" desc="The cooling capacity spent just lowering temperature (1.08 x CFM x temp split). This is what most techs think of as 'cooling.' But in humid climates, sensible is only part of the story." />
                <DataRow label="Latent Capacity" value={latentBtu?.toLocaleString()} unit="Btu/h" desc="The cooling capacity spent removing moisture from the air. You can't feel this with a thermometer — it's the hidden energy needed to condense water out of the air. In humid climates, latent can be 30-40% of total load. Low latent capacity = muggy house." />
                <DataRow label="Total Capacity" value={totalBtu?.toLocaleString()} unit="Btu/h" highlight desc="Sensible + Latent combined, calculated from enthalpy (4.5 x CFM x enthalpy difference). This gives you the best picture of total cooling output when airflow measurement is accurate. Compare this to the unit's rated capacity — but keep in mind the result is only as good as your airflow and temperature readings." />
                <DataRow label="Sensible Heat Ratio" value={shr?.toFixed(2)} unit="" desc="The fraction of total capacity going to temperature reduction vs. moisture removal. SHR of 0.75 means 75% of cooling goes to lowering temp and 25% to removing moisture. Lower SHR = more dehumidification. Typical range is 0.65-0.80. If SHR is near 1.0, the system isn't dehumidifying at all." />
                <DataRow label={airflowIsMeasured ? "Airflow (Measured)" : "Airflow (Est.)"} value={airflow?.toFixed(0)} unit="SCFM" desc={airflowIsMeasured ? "Measured air volume moving through the system. Target is 350-450 CFM per ton." : `Estimated from tonnage (${tons}T × ${cfmPerTon} CFM/ton = ${estimatedAirflow} CFM). Enter a measured value in Readings for more accurate capacity calculations.`} />
                <DataRow label="Total Ext. Static" value={latestReading?.totalExternalStaticPressure?.toFixed(2)} unit="inH₂O" desc="The total air resistance the blower pushes against — measured across the air handler. Normal range is 0.20-0.50 inH2O. High static means restricted airflow from dirty filters, undersized ducts, or closed dampers. It's like blood pressure for the duct system." />
              </CardContent>
            </Card>
          </>
        );
      }

      case "electrical":
        return (
          <>
            <div className="grid grid-cols-4 gap-1 px-2">
              <MiniGauge value={performance?.totalPower} min={0} max={5000} unit="W" label="Total" status="info" />
              <MiniGauge value={performance?.eer} min={0} max={20} unit="" label="EER" status={getStatus(performance?.eer, 5, 25, 8, 20)} />
              <MiniGauge value={performance?.approxSeer} min={0} max={25} unit="" label="~SEER" status="info" />
              <MiniGauge value={performance?.tempSplitActual} min={0} max={30} unit="°F" label="Split" status={tempSplitStatus} />
            </div>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Condensing Unit</p>
                <DataRow label="Voltage" value={latestReading?.condenserVoltage?.toFixed(0)} unit="V" />
                <DataRow label="Amperage" value={latestReading?.condenserAmperage?.toFixed(1)} unit="A" />
                <DataRow label="Power Factor" value={latestReading?.condenserPowerFactor?.toFixed(2)} />
                <DataRow label="Power" value={latestReading?.condenserPower?.toFixed(0)} unit="W" />
                <div className="border-t my-2" />
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">{session?.indoorUnitType?.includes("Furnace") ? "Furnace" : "Air Handler"}</p>
                <DataRow label="Voltage" value={latestReading?.ahuVoltage?.toFixed(0)} unit="V" />
                <DataRow label="Amperage" value={latestReading?.ahuAmperage?.toFixed(1)} unit="A" />
                <DataRow label="Power Factor" value={latestReading?.ahuPowerFactor?.toFixed(2)} />
                <DataRow label="Power" value={latestReading?.ahuPower?.toFixed(0)} unit="W" />
                <div className="border-t my-2" />
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Performance</p>
                <DataRow label="Total Power" value={performance?.totalPower?.toFixed(0)} unit="W" highlight />
                <DataRow label="EER" value={performance?.eer?.toFixed(1)} highlight />
                <DataRow label="~SEER" value={performance?.approxSeer?.toFixed(1)} />
                <DataRow label="Capacity" value={performance?.nominalCapacityBtu?.toLocaleString()} unit="Btu/h" />
              </CardContent>
            </Card>
          </>
        );

      case "diagnosis": {
        const isQuickCheck = latestReading?.readingType === "quick_check";
        const checks = latestReading && session ? (isQuickCheck
          ? runQuickCheckDiagnostics(latestReading, session.systemType, session.nominalTonnage)
          : runDiagnostics(
            latestReading,
            session.refrigerantType,
            session.systemType,
            session.nominalTonnage,
            session.nominalAirflow ?? 400,
            session.meteringDevice,
            session.indoorUnitType
          )) : [];
        const hasNoData = !latestReading || checks.length === 0;
        const overallStatus = hasNoData ? "fail" : getOverallStatus(checks);
        const structured = hasNoData ? [] : (isQuickCheck ? generateQuickCheckRecommendations(checks) : generateStructuredRecommendations(checks));
        const failChecks = checks.filter(c => c.status === "fail");
        const warnChecks = checks.filter(c => c.status === "warning");
        const passChecks = checks.filter(c => c.status === "pass");

        const StatusIcon = ({ status }: { status: string }) => {
          if (status === "fail") return <XCircle className="w-4 h-4 text-red-500 shrink-0" />;
          if (status === "warning") return <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />;
          if (status === "pass") return <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />;
          return <Info className="w-4 h-4 text-muted-foreground shrink-0" />;
        };

        const PriorityBadge = ({ priority }: { priority: HvacRecommendation["priority"] }) => {
          const colors = {
            critical: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
            high: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
            medium: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
            low: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
          };
          return (
            <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${colors[priority]}`} data-testid={`badge-priority-${priority}`}>
              {priority}
            </span>
          );
        };

        return (
          <>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">System Diagnosis</p>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                    overallStatus === "pass" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300"
                    : overallStatus === "warning" ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                    : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300"
                  }`} data-testid="badge-overall-status">
                    {overallStatus === "pass" ? <CheckCircle2 className="w-3 h-3" /> : overallStatus === "warning" ? <AlertTriangle className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                    {overallStatus.toUpperCase()}
                  </span>
                </div>

                {hasNoData && (
                  <div className="rounded-lg border border-red-300 dark:border-red-800/50 bg-red-50 dark:bg-red-900/15 p-4 text-center" data-testid="text-no-readings">
                    <XCircle className="w-8 h-8 text-red-500 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-red-700 dark:text-red-400">Insufficient Data</p>
                    <p className="text-xs text-red-600/80 dark:text-red-400/70 mt-1">
                      {!latestReading
                        ? "No measurements have been recorded. Take a reading to run system diagnostics."
                        : "Not enough measurement data to properly interrogate the system. Record additional readings with temperature and pressure data."}
                    </p>
                  </div>
                )}

                {!hasNoData && checks.length > 0 && (
                  <div className="space-y-2">
                    {[...failChecks, ...warnChecks].map((c, i) => {
                      const causes = isQuickCheck ? getQuickCheckPotentialCauses(c, checks) : getPotentialCauses(c, checks);
                      const isFail = c.status === "fail";
                      return (
                        <div key={`issue-${i}`} className={`rounded-lg border ${isFail ? "border-red-200 dark:border-red-800/40 bg-red-50 dark:bg-red-900/10" : "border-amber-200 dark:border-amber-800/40 bg-amber-50 dark:bg-amber-900/10"}`} data-testid={`check-${c.status}-${i}`}>
                          <div className="flex items-start gap-2 p-3">
                            <StatusIcon status={c.status} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-xs font-semibold">{c.parameter}: {c.value !== null ? `${c.value} ${c.unit}` : "--"}</p>
                                <span className={`inline-flex px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${isFail ? "bg-red-200 text-red-800 dark:bg-red-800/40 dark:text-red-300" : "bg-amber-200 text-amber-800 dark:bg-amber-800/40 dark:text-amber-300"}`}>
                                  {c.status}
                                </span>
                              </div>
                              <p className="text-[11px] text-muted-foreground mt-0.5">{c.message}</p>
                              {c.targetMin != null && c.targetMax != null && (
                                <p className="text-[10px] text-muted-foreground/70 mt-0.5">Target range: {c.targetMin} – {c.targetMax} {c.unit}</p>
                              )}
                            </div>
                          </div>
                          {causes.length > 0 && (
                            <div className={`border-t ${isFail ? "border-red-200 dark:border-red-800/40" : "border-amber-200 dark:border-amber-800/40"} px-3 pb-3 pt-2`}>
                              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">Potential Causes</p>
                              <div className="space-y-1.5">
                                {causes.map((cause, ci) => (
                                  <div key={ci} className="flex items-start gap-2" data-testid={`cause-${i}-${ci}`}>
                                    <span className={`shrink-0 flex items-center justify-center w-4 h-4 rounded-full text-[9px] font-bold mt-0.5 ${isFail ? "bg-red-200 text-red-800 dark:bg-red-800/40 dark:text-red-300" : "bg-amber-200 text-amber-800 dark:bg-amber-800/40 dark:text-amber-300"}`}>{ci + 1}</span>
                                    <div>
                                      <p className="text-[11px] font-medium">{cause.cause}</p>
                                      <p className="text-[10px] text-muted-foreground leading-relaxed">{cause.action}</p>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {passChecks.length > 0 && (
                      <div className="mt-2">
                        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">Passing Checks</p>
                        {passChecks.map((c, i) => (
                          <div key={`pass-${i}`} className="flex items-center gap-2 py-1" data-testid={`check-pass-${i}`}>
                            <StatusIcon status="pass" />
                            <p className="text-xs">{c.parameter}: {c.value !== null ? `${c.value} ${c.unit}` : "--"}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {structured.length > 0 && (
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">Recommendations</p>
                  <div className="space-y-3">
                    {structured.map((rec, i) => (
                      <div key={i} className="space-y-1" data-testid={`recommendation-${i}`}>
                        <div className="flex items-center gap-2">
                          <PriorityBadge priority={rec.priority} />
                          <span className="text-xs font-semibold">{rec.title}</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground leading-relaxed pl-1">{rec.detail}</p>
                        <p className="text-[10px] text-muted-foreground/70 italic pl-1">Root cause: {rec.rootCause}</p>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        );
      }

      case "environment": {
        const wt = liveWeather?.weatherTemp ?? latestReading?.weatherTemp;
        const wh = liveWeather?.weatherHumidity ?? latestReading?.weatherHumidity;
        const wd = liveWeather?.dewPoint ?? latestReading?.dewPoint;
        const wa = liveWeather?.atmosphericPressure ?? latestReading?.atmosphericPressure;
        const we = liveWeather?.elevation ?? latestReading?.elevation;
        return (
          <>
            <div className="grid grid-cols-4 gap-1 px-2">
              <MiniGauge value={wt} min={0} max={120} unit="°F" label="Temp" status="info" />
              <MiniGauge value={wh} min={0} max={100} unit="%" label="Humidity" status="info" />
              <MiniGauge value={wd} min={30} max={80} unit="°F" label="Dew Point" status="info" />
              <MiniGauge value={wa} min={13} max={15.5} unit="psi" label="Atm Press" status="info" />
            </div>
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              disabled={fetchingWeather}
              onClick={async () => {
                setFetchingWeather(true);
                try {
                  const w = await getLocationWeather();
                  setLiveWeather(w);
                  toast({ title: "Weather Conditions", description: `${w.weatherTemp}°F, ${w.weatherHumidity}% RH · Elev ${w.elevation} ft` });
                } catch (err: any) {
                  toast({ title: "Weather Failed", description: err.message || "Could not get location", variant: "destructive" });
                } finally {
                  setFetchingWeather(false);
                }
              }}
              data-testid="button-get-weather-gauges"
            >
              {fetchingWeather ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <MapPin className="w-3 h-3 mr-1" />}
              {fetchingWeather ? "Getting Location..." : "Get Weather from Location"}
            </Button>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Weather Conditions</p>
                <DataRow label="Atmospheric Pressure" value={wa != null ? (typeof wa === 'number' ? wa.toFixed(3) : wa) : null} unit="PSIA" />
                <DataRow label="Elevation" value={we != null ? (typeof we === 'number' ? we.toFixed(0) : we) : null} unit="ft" />
                <DataRow label="Temperature" value={wt != null ? (typeof wt === 'number' ? wt.toFixed(1) : wt) : null} unit="°F" />
                <DataRow label="Humidity" value={wh != null ? (typeof wh === 'number' ? wh.toFixed(1) : wh) : null} unit="%" />
                <DataRow label="Dew Point" value={wd != null ? (typeof wd === 'number' ? wd.toFixed(1) : wd) : null} unit="°F" />
                {liveWeather && (
                  <p className="text-[10px] text-muted-foreground mt-3 text-center">
                    Environmental / Weather conditions are used to make air density corrections, and to optimize the suggested equipment configuration.
                  </p>
                )}
              </CardContent>
            </Card>
          </>
        );
      }
    }
  };

  return (
    <div className="h-full overflow-auto bg-background">
      <div className="p-4 max-w-lg mx-auto space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={handleBackPress} data-testid="button-back-gauges">
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <h1 className="text-lg font-bold tracking-tight" data-testid="text-gauges-title">Gauges</h1>
          </div>
          <div className="flex items-center gap-1">
            {viewerCount > 1 && (
              <Badge variant="secondary" className="gap-1 text-[10px]" data-testid="badge-viewers">
                <Users className="w-3 h-3" />
                {viewerCount}
              </Badge>
            )}
            {selectedSessionId && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => cameraOn ? stopCamera() : startCamera()}
                data-testid="button-camera-toggle"
                className={cameraOn ? "text-red-500" : ""}
              >
                {cameraOn ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
              </Button>
            )}
            {selectedSessionId && (
              <Button variant="ghost" size="icon" onClick={handleShare} data-testid="button-share-live">
                {copied ? <Check className="w-4 h-4 text-green-500" /> : <Share2 className="w-4 h-4" />}
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={() => refetch()} disabled={isRefetching} data-testid="button-refresh-gauges">
              <RefreshCw className={`w-4 h-4 ${isRefetching ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>

        <Select value={selectedSessionId} onValueChange={(v) => { setSelectedSessionId(v); setSelectedReadingIdx(-1); }}>
          <SelectTrigger className="w-full" data-testid="select-gauge-session">
            <SelectValue placeholder="Select active session..." />
          </SelectTrigger>
          <SelectContent>
            {activeSessions.map((s) => (
              <SelectItem key={s.id} value={s.id}>{s.name} ({s.systemType})</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {readings && readings.length > 0 && (
          <Select
            value={String(activeReadingIdx)}
            onValueChange={(v) => setSelectedReadingIdx(parseInt(v))}
          >
            <SelectTrigger className="w-full" data-testid="select-reading">
              <SelectValue placeholder="Select reading..." />
            </SelectTrigger>
            <SelectContent>
              {readings.map((r, idx) => {
                const dt = new Date(r.timestamp);
                const label = dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) + " " + dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
                const isLatest = idx === readings.length - 1;
                return (
                  <SelectItem key={r.id} value={String(idx)} data-testid={`reading-option-${idx}`}>
                    {label}{isLatest ? " (Latest)" : ""}
                    {r.superheat != null ? ` · SH ${r.superheat}` : ""}
                    {r.subcooling != null ? ` · SC ${r.subcooling}` : ""}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        )}

        {cameraOn && (
          <div className="relative rounded-lg overflow-hidden bg-black" data-testid="camera-preview">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-32 object-cover"
            />
            <div className="absolute top-2 left-2 flex items-center gap-1">
              <Badge variant="destructive" className="gap-1 text-[10px]">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                BROADCASTING
              </Badge>
            </div>
            <div className="absolute top-1 right-1 flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="text-white hover:bg-white/20 h-7 w-7"
                onClick={flipCamera}
                data-testid="button-flip-camera"
              >
                <SwitchCamera className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-white hover:bg-white/20 h-7 w-7"
                onClick={stopCamera}
                data-testid="button-stop-camera"
              >
                <VideoOff className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}

        {cameraOn && (
          <div className="flex items-center justify-center gap-2 py-1.5">
            <Button
              variant={micMuted ? "outline" : "default"}
              size="sm"
              className={`h-7 text-[10px] gap-1.5 ${micMuted ? "text-muted-foreground" : "bg-emerald-600 hover:bg-emerald-700 text-white"}`}
              onClick={toggleMic}
              data-testid="button-toggle-mic"
            >
              {micMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              {micMuted ? "MIC OFF" : "MIC ON"}
              {!micMuted && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
            </Button>
          </div>
        )}

        {session && (
          <>
            <div className="flex items-center justify-center gap-1.5 text-sm">
              <Snowflake className="w-4 h-4 text-blue-500" />
              <span className="font-bold">{session.refrigerantType}</span>
              {session.status === "active" && (
                <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  ACTIVE
                </span>
              )}
              {testoLiveActive && testoLiveStatus === "connected" && (
                <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-medium text-blue-600">
                  <Smartphone className="w-3 h-3" />
                  TESTO LIVE
                </span>
              )}
              {fpActive && fpStatus === "connected" && (
                <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-medium text-orange-600">
                  <Bluetooth className="w-3 h-3" />
                  FIELDPIECE
                </span>
              )}
              {saueActive && saueStatus === "connected" && (
                <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-medium text-red-600">
                  <Bluetooth className="w-3 h-3" />
                  COMBUSTION
                </span>
              )}
            </div>

            <div className="flex flex-wrap justify-center gap-1 mb-1">
              <Button
                type="button"
                variant={testoLiveActive ? "destructive" : "outline"}
                size="sm"
                className="h-7 text-[10px] gap-1"
                onClick={testoLiveActive ? stopTestoLive : startTestoLive}
                disabled={testoLiveStatus === "checking"}
                data-testid="button-gauges-testo-live"
              >
                {testoLiveStatus === "checking" ? (
                  <><Loader2 className="w-3 h-3 animate-spin" /> Connecting...</>
                ) : testoLiveActive ? (
                  <><WifiOff className="w-3 h-3" /> Stop Testo</>
                ) : testoLiveStatus === "unavailable" ? (
                  <><WifiOff className="w-3 h-3" /> Testo Not Found</>
                ) : (
                  <><Wifi className="w-3 h-3" /> Testo Live</>
                )}
              </Button>
              <Button
                type="button"
                variant={fpActive ? "destructive" : "outline"}
                size="sm"
                className="h-7 text-[10px] gap-1"
                onClick={fpActive ? stopFieldpieceLive : startFieldpieceScan}
                disabled={fpStatus === "scanning"}
                data-testid="button-gauges-fieldpiece-live"
              >
                {fpStatus === "scanning" ? (
                  <><Loader2 className="w-3 h-3 animate-spin" /> Scanning...</>
                ) : fpActive ? (
                  <><WifiOff className="w-3 h-3" /> Stop Fieldpiece</>
                ) : fpStatus === "unavailable" ? (
                  <><Bluetooth className="w-3 h-3" /> No Fieldpiece Found</>
                ) : (
                  <><Bluetooth className="w-3 h-3" /> Fieldpiece Live</>
                )}
              </Button>
              {testoLiveActive && testoProbes.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[10px] gap-1"
                  onClick={() => setShowProbeConfig(!showProbeConfig)}
                  data-testid="button-probe-config"
                >
                  <Settings2 className="w-3 h-3" />
                  {showProbeConfig ? "Hide" : "Assign"} Testo ({testoProbes.length})
                </Button>
              )}
              {fpActive && fpProbes.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[10px] gap-1"
                  onClick={() => setShowFpConfig(!showFpConfig)}
                  data-testid="button-fp-probe-config"
                >
                  <Settings2 className="w-3 h-3" />
                  {showFpConfig ? "Hide" : "Assign"} FP ({fpProbes.filter(p => p.connected).length})
                </Button>
              )}
              {session?.testTypes?.includes("combustion") && (
                <Button
                  type="button"
                  variant={saueActive ? "destructive" : "outline"}
                  size="sm"
                  className="h-7 text-[10px] gap-1"
                  onClick={saueActive ? stopSauermannLive : startSauermannScan}
                  disabled={saueStatus === "scanning"}
                  data-testid="button-gauges-sauermann-live"
                >
                  {saueStatus === "scanning" ? (
                    <><Loader2 className="w-3 h-3 animate-spin" /> Scanning...</>
                  ) : saueActive ? (
                    <><WifiOff className="w-3 h-3" /> Stop Combustion</>
                  ) : saueStatus === "unavailable" ? (
                    <><Bluetooth className="w-3 h-3" /> No Analyzer Found</>
                  ) : (
                    <><Bluetooth className="w-3 h-3" /> Combustion Live</>
                  )}
                </Button>
              )}
              {saueActive && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[10px] gap-1"
                  onClick={() => setShowCombustionPanel(!showCombustionPanel)}
                  data-testid="button-combustion-panel"
                >
                  <Settings2 className="w-3 h-3" />
                  {showCombustionPanel ? "Hide" : "Show"} Results
                </Button>
              )}
            </div>

            {showProbeConfig && testoLiveActive && testoProbes.length > 0 && (
              <Card className="mx-2 mb-2">
                <CardContent className="p-3">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Probe Assignments</p>
                  <p className="text-[10px] text-muted-foreground mb-3">Assign each probe to the measurement it's clipped to</p>
                  {testoProbes.map((probe) => {
                    const tempVal = Object.entries(probe.readings).find(([k, v]) => typeof v === "number" && (k.toLowerCase().includes("temp") || k.toLowerCase().includes("temperature")));
                    const pressVal = Object.entries(probe.readings).find(([k, v]) => typeof v === "number" && k.toLowerCase().includes("pressure"));
                    const displayVal = tempVal ? `${(tempVal[1] as number).toFixed(1)}°F` : pressVal ? `${(pressVal[1] as number).toFixed(1)} psi` : "—";
                    const currentAssignment = probeAssignments[probe.serial] || "auto";
                    const isTemp = !!tempVal;
                    const isPressure = !!pressVal;
                    const savedAssignments = loadSavedProbeAssignments();
                    const isSaved = !!savedAssignments[probe.serial];
                    const nickname = getProbeNickname(probe.serial);

                    const options: ProbeAssignment[] = isTemp
                      ? ["auto", "suctionLineTemp", "liquidLineTemp", "dischargeLineTemp", "returnTemp", "supplyTemp", "outdoorAirTemp"]
                      : isPressure
                      ? ["auto", "lowPressure", "highPressure"]
                      : ["auto"];

                    return (
                      <div key={probe.serial} className="flex items-center gap-2 mb-2 last:mb-0" data-testid={`probe-row-${probe.serial}`}>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1">
                            <p className="text-xs font-medium truncate">{nickname || probe.label}</p>
                            {isSaved && <span className="text-[9px] text-green-500 font-medium">✓ SAVED</span>}
                          </div>
                          <p className="text-[10px] text-muted-foreground">SN: {probe.serial} · {displayVal}</p>
                        </div>
                        <select
                          className="text-[11px] bg-background border rounded px-2 py-1 min-w-[130px]"
                          value={currentAssignment}
                          onChange={(e) => {
                            const newVal = e.target.value as ProbeAssignment;
                            const newAssignments = { ...probeAssignments, [probe.serial]: newVal };
                            setProbeAssignments(newAssignments);
                            probeAssignmentsRef.current = newAssignments;
                            saveProbeAssignment(probe.serial, newVal, probe.model, probe.label);
                            applyProbeData(testoProbes, newAssignments);
                          }}
                          data-testid={`select-probe-${probe.serial}`}
                        >
                          {options.map(opt => (
                            <option key={opt} value={opt}>{PROBE_ASSIGNMENT_LABELS[opt]}</option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                  <div className="mt-3 pt-2 border-t border-border/50">
                    <p className="text-[10px] text-muted-foreground mb-1">Assignments are saved automatically and will be recognized next time.</p>
                  </div>
                </CardContent>
              </Card>
            )}

            {showFpConfig && fpActive && fpProbes.length > 0 && (
              <Card className="mx-2 mb-2">
                <CardContent className="p-3">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Fieldpiece Probe Assignments</p>
                  <p className="text-[10px] text-muted-foreground mb-3">Assign each probe to the measurement it's reading</p>
                  {fpProbes.map((probe) => {
                    const fpInfo = identifyFieldpieceModel(probe.name);
                    const category = fpInfo?.category || "unknown";
                    const currentAssignment = fpAssignments[probe.deviceId] || "auto";
                    const options = getAssignmentOptionsForCategory(category);

                    const readingEntries = Object.entries(probe.readings).filter(([k, v]) => typeof v === "number" && !k.startsWith("_raw"));
                    const displayVal = readingEntries.length > 0
                      ? readingEntries.slice(0, 2).map(([k, v]) => `${k.replace(/_/g, " ")}: ${(v as number).toFixed(1)}`).join(" · ")
                      : probe.connected ? "Waiting for data..." : "Not connected";

                    return (
                      <div key={probe.deviceId} className="flex items-center gap-2 mb-2 last:mb-0" data-testid={`fp-probe-row-${probe.deviceId}`}>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1">
                            <p className="text-xs font-medium truncate">{probe.label}</p>
                            {probe.connected && <span className="text-[9px] text-green-500 font-medium">CONNECTED</span>}
                            {!probe.connected && <span className="text-[9px] text-yellow-500 font-medium">PENDING</span>}
                          </div>
                          <p className="text-[10px] text-muted-foreground truncate">{displayVal}</p>
                        </div>
                        <select
                          className="text-[11px] bg-background border rounded px-2 py-1 min-w-[130px]"
                          value={currentAssignment}
                          onChange={(e) => {
                            const newVal = e.target.value as FieldpieceAssignment;
                            const newAssignments = { ...fpAssignments, [probe.deviceId]: newVal };
                            setFpAssignments(newAssignments);
                            fpAssignmentsRef.current = newAssignments;
                          }}
                          data-testid={`select-fp-probe-${probe.deviceId}`}
                        >
                          {options.map(opt => (
                            <option key={opt} value={opt}>{FP_ASSIGNMENT_LABELS[opt]}</option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                  {fpStatus === "scanning" && (
                    <div className="flex items-center gap-2 mt-2 text-[10px] text-muted-foreground">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Scanning for more instruments...
                    </div>
                  )}
                  <div className="flex gap-2 mt-3 pt-2 border-t">
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-[10px] h-7"
                      data-testid="btn-fp-dump-log"
                      onClick={() => {
                        const log = getRawDataLog();
                        if (log.length === 0) {
                          alert("No raw data captured yet. Connect to a Fieldpiece instrument first.");
                          return;
                        }
                        const dump = log.map(e => 
                          `[${new Date(e.timestamp).toISOString()}] ${e.deviceName} | svc=${e.service} | char=${e.characteristic} | ${e.byteLength}B\n` +
                          `  HEX: ${e.hex}\n` +
                          `  ASCII: "${e.ascii}"\n` +
                          `  INTERP: ${JSON.stringify(e.interpretations)}`
                        ).join("\n\n");
                        const summary = `=== FIELDPIECE RAW DATA LOG ===\n` +
                          `Captured: ${log.length} packets\n` +
                          `Devices: ${[...new Set(log.map(e => e.deviceName))].join(", ")}\n` +
                          `Services: ${[...new Set(log.map(e => e.service))].join(", ")}\n` +
                          `Chars: ${[...new Set(log.map(e => e.characteristic))].join(", ")}\n` +
                          `Time range: ${new Date(log[0].timestamp).toISOString()} → ${new Date(log[log.length-1].timestamp).toISOString()}\n\n` +
                          dump;
                        if (navigator.clipboard) {
                          navigator.clipboard.writeText(summary).then(() => alert(`Copied ${log.length} raw packets to clipboard!`));
                        } else {
                          console.log(summary);
                          alert(`Logged ${log.length} packets to console (clipboard not available)`);
                        }
                      }}
                    >
                      📋 Copy Raw Log ({getRawDataLog().length})
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-[10px] h-7"
                      data-testid="btn-fp-clear-log"
                      onClick={() => { clearRawDataLog(); alert("Raw data log cleared."); }}
                    >
                      Clear
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {showCombustionPanel && (
              <Card className="mx-2 mb-2" data-testid="combustion-analysis-panel">
                <CardContent className="p-3">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-medium text-orange-600 dark:text-orange-400 uppercase tracking-wider">Combustion Analysis</p>
                      {saueActive && saueStatus === "connected" && <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />}
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      Fuel: {session?.notes?.match(/\[Combustion Fuel: ([^\]]+)\]/)?.[1] || "Natural Gas"}
                    </p>
                  </div>

                  {!saueActive && Object.keys(combustionLive).length === 0 && (
                    <div className="text-center py-4">
                      <p className="text-sm text-muted-foreground">Connect your Sauermann analyzer to see live combustion data</p>
                      <p className="text-[10px] text-muted-foreground mt-1">You can also enter readings manually below</p>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    {(combustionDiag.length > 0 ? combustionDiag : [
                      { parameter: "o2Percent", label: "Oxygen (O\u2082)", value: null, unit: "%", status: "no_data" as const, message: "No data", description: COMBUSTION_FIELD_DESCRIPTIONS["o2Percent"] },
                      { parameter: "co2Percent", label: "Carbon Dioxide (CO\u2082)", value: null, unit: "%", status: "no_data" as const, message: "No data", description: COMBUSTION_FIELD_DESCRIPTIONS["co2Percent"] },
                      { parameter: "coPpm", label: "Carbon Monoxide (CO)", value: null, unit: "ppm", status: "no_data" as const, message: "No data", description: COMBUSTION_FIELD_DESCRIPTIONS["coPpm"] },
                      { parameter: "coAdjusted", label: "CO Air-Free", value: null, unit: "ppm", status: "no_data" as const, message: "No data", description: COMBUSTION_FIELD_DESCRIPTIONS["coAdjusted"] },
                      { parameter: "flueTemp", label: "Flue Temperature", value: null, unit: "\u00b0F", status: "no_data" as const, message: "No data", description: COMBUSTION_FIELD_DESCRIPTIONS["flueTemp"] },
                      { parameter: "combustionEfficiency", label: "Combustion Efficiency", value: null, unit: "%", status: "no_data" as const, message: "No data", description: COMBUSTION_FIELD_DESCRIPTIONS["combustionEfficiency"] },
                      { parameter: "excessAir", label: "Excess Air", value: null, unit: "%", status: "no_data" as const, message: "No data", description: COMBUSTION_FIELD_DESCRIPTIONS["excessAir"] },
                      { parameter: "stackDraft", label: "Stack Draft", value: null, unit: "inWC", status: "no_data" as const, message: "No data", description: COMBUSTION_FIELD_DESCRIPTIONS["stackDraft"] },
                      { parameter: "noxPpm", label: "NOx", value: null, unit: "ppm", status: "no_data" as const, message: "No data", description: COMBUSTION_FIELD_DESCRIPTIONS["noxPpm"] },
                    ]).map((diag) => {
                      const isExpanded = expandedCombField === diag.parameter;
                      const statusColor = diag.status === "pass" ? "text-green-600 bg-green-100 dark:bg-green-900/30" :
                        diag.status === "warning" ? "text-yellow-600 bg-yellow-100 dark:bg-yellow-900/30" :
                        diag.status === "fail" ? "text-red-600 bg-red-100 dark:bg-red-900/30" :
                        diag.status === "critical" ? "text-red-700 bg-red-200 dark:bg-red-900/50 animate-pulse" :
                        "text-muted-foreground bg-muted/50";
                      const statusIcon = diag.status === "pass" ? "\u2705" : diag.status === "warning" ? "\u26a0\ufe0f" :
                        diag.status === "fail" ? "\u274c" : diag.status === "critical" ? "\ud83d\udea8" : "\u2b1c";

                      return (
                        <div key={diag.parameter} className="border rounded-lg overflow-hidden" data-testid={`combustion-row-${diag.parameter}`}>
                          <div
                            className={`flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-muted/30 ${statusColor.split(" ").slice(1).join(" ")}`}
                            onClick={() => setExpandedCombField(isExpanded ? null : diag.parameter)}
                            data-testid={`combustion-toggle-${diag.parameter}`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm">{statusIcon}</span>
                              <div className="min-w-0">
                                <p className={`text-xs font-medium ${statusColor.split(" ")[0]}`}>{diag.label}</p>
                                <p className="text-[10px] text-muted-foreground truncate">{diag.message}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {diag.value !== null ? (
                                <span className={`text-sm font-bold tabular-nums ${statusColor.split(" ")[0]}`}>
                                  {diag.value} {diag.unit}
                                </span>
                              ) : (
                                <Input
                                  type="number"
                                  step="any"
                                  placeholder="--"
                                  className="w-20 h-7 text-xs text-right"
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => {
                                    const val = parseFloat(e.target.value);
                                    if (!isNaN(val)) {
                                      const fuelType = session?.notes?.match(/\[Combustion Fuel: ([^\]]+)\]/)?.[1] || "Natural Gas";
                                      setCombustionLive(prev => {
                                        const merged = { ...prev, [diag.parameter]: val };
                                        setCombustionDiag(runCombustionDiagnostics(merged, fuelType));
                                        return merged;
                                      });
                                    }
                                  }}
                                  data-testid={`combustion-input-${diag.parameter}`}
                                />
                              )}
                              <ChevronDown className={`w-3.5 h-3.5 text-muted-foreground transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                            </div>
                          </div>

                          {isExpanded && diag.description && (
                            <div className="px-3 py-2 bg-muted/20 border-t space-y-2" data-testid={`combustion-info-${diag.parameter}`}>
                              <div>
                                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">What it is</p>
                                <p className="text-xs text-foreground">{diag.description.what}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Why it matters</p>
                                <p className="text-xs text-foreground">{diag.description.why}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider">Target ranges</p>
                                <p className="text-xs text-blue-700 dark:text-blue-300">{diag.description.ideal}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-semibold text-red-600 dark:text-red-400 uppercase tracking-wider">Danger zone</p>
                                <p className="text-xs text-red-700 dark:text-red-300">{diag.description.danger}</p>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {saueActive && saueProbes.length > 0 && (
                    <div className="mt-3 pt-2 border-t">
                      <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">Connected Analyzers</p>
                      {saueProbes.map(p => (
                        <div key={p.deviceId} className="flex items-center gap-2 text-xs" data-testid={`saue-probe-${p.deviceId}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${p.connected ? "bg-green-500" : "bg-yellow-500"}`} />
                          <span className="font-medium">{p.label}</span>
                          <span className="text-muted-foreground">{p.connected ? "Connected" : "Connecting..."}</span>
                        </div>
                      ))}
                      <div className="flex gap-2 mt-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-[10px] h-7"
                          data-testid="btn-saue-dump-log"
                          onClick={() => {
                            const log = saueGetRawDataLog();
                            if (log.length === 0) { alert("No raw data captured yet."); return; }
                            const dump = log.map(e =>
                              `[${new Date(e.timestamp).toISOString()}] ${e.deviceName} | svc=${e.service} | char=${e.characteristic} | ${e.byteLength}B\n  HEX: ${e.hex}\n  ASCII: "${e.ascii}"\n  INTERP: ${JSON.stringify(e.interpretations)}`
                            ).join("\n\n");
                            if (navigator.clipboard) {
                              navigator.clipboard.writeText(dump).then(() => alert(`Copied ${log.length} packets to clipboard`));
                            } else {
                              console.log(dump);
                              alert(`Logged ${log.length} packets to console`);
                            }
                          }}
                        >
                          Copy Raw Log ({saueGetRawDataLog().length})
                        </Button>
                        <Button size="sm" variant="ghost" className="text-[10px] h-7" onClick={() => { saueClearRawDataLog(); alert("Cleared."); }}>
                          Clear
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            <div className="flex justify-center gap-2">
              <AnalogGauge
                value={liveReading?.lowPressure}
                satTemp={lowSatTemp}
                min={0} max={300} unit="PSIG" label="Low Side" color="blue" size={165}
              />
              <AnalogGauge
                value={liveReading?.highPressure}
                satTemp={highSatTemp}
                min={0} max={600} unit="PSIG" label="High Side" color="red" size={165}
              />
            </div>

            {renderTabContent()}

            <div className="flex items-center justify-center gap-1 py-2">
              {tabIcons.map(({ id, icon: Icon, label }) => (
                <button
                  key={id}
                  onClick={() => setActiveTab(id)}
                  className={`flex items-center justify-center w-11 h-11 rounded-full transition-all ${
                    activeTab === id
                      ? "bg-foreground text-background shadow-lg scale-110"
                      : "bg-muted text-muted-foreground hover:bg-muted-foreground/20"
                  }`}
                  data-testid={`tab-icon-${id}`}
                  title={label}
                >
                  <Icon className="w-5 h-5" />
                </button>
              ))}
            </div>

            <div className="text-center text-[10px] text-muted-foreground">
              {latestReading ? (
                <span>Last reading: {new Date(latestReading.timestamp).toLocaleString()}</span>
              ) : (
                <span>No readings yet — add one from Testo Smart</span>
              )}
              <span className="mx-2">·</span>
              <span>Auto-refresh 5s</span>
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
                <Button variant="outline" className="mt-4" data-testid="button-go-sessions">Go to Sessions</Button>
              </Link>
            </CardContent>
          </Card>
        )}
      </div>

      {scannerOpen && selectedSessionId && (
        <EquipmentScanner
          sessionId={selectedSessionId}
          unitType={scannerOpen}
          onClose={() => setScannerOpen(null)}
        />
      )}

      <AlertDialog open={showCompletePrompt} onOpenChange={setShowCompletePrompt}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              Complete This Session?
            </AlertDialogTitle>
            <AlertDialogDescription>
              You have an active session{session?.name ? ` "${session.name}"` : ""}. Would you like to mark it as completed before leaving?
              <br /><br />
              Leaving it open means it will stay in your active jobs list.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel onClick={() => { setShowCompletePrompt(false); goBack(); }} data-testid="button-leave-open">
              Leave Open
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => completeSessionMutation.mutate()}
              disabled={completeSessionMutation.isPending}
              className="bg-emerald-600 hover:bg-emerald-700"
              data-testid="button-complete-and-leave"
            >
              {completeSessionMutation.isPending ? (
                <><Loader2 className="w-4 h-4 animate-spin mr-1" /> Completing...</>
              ) : (
                "Complete & Leave"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showIdleReminder} onOpenChange={setShowIdleReminder}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-amber-500" />
              Session Still Active
            </AlertDialogTitle>
            <AlertDialogDescription>
              Your session{session?.name ? ` "${session.name}"` : ""} has been active for a while with no new readings. Are you still working on this job?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel onClick={() => setShowIdleReminder(false)} data-testid="button-still-working">
              Still Working
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => completeSessionMutation.mutate()}
              disabled={completeSessionMutation.isPending}
              className="bg-emerald-600 hover:bg-emerald-700"
              data-testid="button-complete-session-idle"
            >
              {completeSessionMutation.isPending ? (
                <><Loader2 className="w-4 h-4 animate-spin mr-1" /> Completing...</>
              ) : (
                "Complete Session"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
