import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { GaugeDisplay } from "@/components/gauge-display";
import {
  ArrowLeft,
  Eye,
  Radio,
  Clock,
  Thermometer,
  Gauge,
  Zap,
  Activity,
  ExternalLink,
} from "lucide-react";
import type { Reading } from "@shared/schema";
import { useGoBack } from "@/hooks/use-go-back";
import { getSatTemp, calculateSuperheat, calculateSubcooling } from "@/lib/hvac-diagnostics";
import { subscribeToSession, onSessionMessage, disconnectWs } from "@/lib/websocket";
import { useState, useEffect, useCallback } from "react";
import { resolveUrl } from "@/lib/queryClient";

interface ActiveJob {
  id: string;
  name: string;
  status: string;
  systemType: string;
  refrigerantType: string;
  customerName: string | null;
  customerId: string | null;
  createdAt: string;
  shareToken: string | null;
  readingCount: number;
  latestReading: Reading | null;
}

function MetricPill({ icon: Icon, label, value, unit, status }: {
  icon: any;
  label: string;
  value: number | null | undefined;
  unit: string;
  status?: "normal" | "warning" | "critical";
}) {
  const color = status === "critical" ? "text-red-500" :
    status === "warning" ? "text-amber-500" : "text-foreground";
  return (
    <div className="flex items-center gap-1.5 bg-muted/50 rounded-md px-2 py-1">
      <Icon className="w-3 h-3 text-muted-foreground shrink-0" />
      <span className="text-[10px] text-muted-foreground">{label}</span>
      <span className={`text-xs font-mono font-medium ${color}`} data-testid={`metric-${label.toLowerCase().replace(/\s/g, '-')}`}>
        {value != null ? `${typeof value === "number" ? value.toFixed(1) : value}${unit}` : "—"}
      </span>
    </div>
  );
}

function JobCard({ job }: { job: ActiveJob }) {
  const [liveReading, setLiveReading] = useState<Reading | null>(job.latestReading);
  const [wsConnected, setWsConnected] = useState(false);

  useEffect(() => {
    subscribeToSession(job.id, "admin");
    setWsConnected(true);

    const unsub = onSessionMessage((msg) => {
      if (msg.type === "reading_update" && msg.sessionId === job.id) {
        setLiveReading(msg.reading);
      }
    });

    return () => {
      unsub();
    };
  }, [job.id]);

  const r = liveReading;
  const refrig = job.refrigerantType;

  const lowSat = r?.lowPressure != null ? getSatTemp(r.lowPressure, refrig) : null;
  const highSat = r?.highPressure != null ? getSatTemp(r.highPressure, refrig) : null;
  const sh = r?.lowPressure != null && r?.suctionLineTemp != null
    ? calculateSuperheat(r.lowPressure, r.suctionLineTemp, refrig) : r?.superheat ?? null;
  const sc = r?.highPressure != null && r?.liquidLineTemp != null
    ? calculateSubcooling(r.highPressure, r.liquidLineTemp, refrig) : r?.subcooling ?? null;
  const tempSplit = r?.returnAirTemp != null && r?.supplyAirTemp != null
    ? Math.abs(r.returnAirTemp - r.supplyAirTemp) : null;

  const shStatus = sh != null ? (sh > 25 || sh < 3 ? "critical" : sh > 18 || sh < 5 ? "warning" : "normal") : undefined;
  const scStatus = sc != null ? (sc > 20 || sc < 2 ? "critical" : sc > 15 || sc < 4 ? "warning" : "normal") : undefined;
  const splitStatus = tempSplit != null ? (tempSplit < 10 || tempSplit > 25 ? "critical" : tempSplit < 14 || tempSplit > 22 ? "warning" : "normal") : undefined;

  const elapsed = new Date().getTime() - new Date(job.createdAt).getTime();
  const hrs = Math.floor(elapsed / 3600000);
  const mins = Math.floor((elapsed % 3600000) / 60000);
  const timeStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;

  const lastReadingTime = r?.timestamp ? new Date(r.timestamp).getTime() : null;
  const isLiveData = lastReadingTime != null && (Date.now() - lastReadingTime) < 5 * 60 * 1000;

  return (
    <Card className="overflow-hidden" data-testid={`job-card-${job.id}`}>
      <CardContent className="p-0">
        <div className="flex items-center justify-between p-3 border-b bg-muted/30">
          <div className="flex items-center gap-2 min-w-0">
            {isLiveData ? (
              <div className="relative flex items-center justify-center w-8 h-8">
                <span className="absolute w-6 h-6 bg-green-500/20 rounded-full animate-ping" />
                <span className="absolute w-4 h-4 bg-green-500/40 rounded-full animate-pulse" />
                <span className="relative w-3 h-3 bg-green-500 rounded-full shadow-[0_0_8px_2px_rgba(34,197,94,0.6)]" />
              </div>
            ) : (
              <div className="relative flex items-center justify-center w-8 h-8">
                <span className="relative w-3 h-3 bg-slate-400 rounded-full" />
              </div>
            )}
            <div className="min-w-0">
              <div className="font-medium text-sm truncate" data-testid="text-job-name">
                {job.name || job.systemType || "Unnamed Session"}
              </div>
              <div className="text-[10px] text-muted-foreground flex items-center gap-1.5">
                {job.customerName && <span>{job.customerName}</span>}
                {job.customerName && <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />}
                <span>{job.systemType}</span>
                <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                <span>{job.refrigerantType}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Badge variant="outline" className="text-[10px] gap-1">
              <Clock className="w-3 h-3" /> {timeStr}
            </Badge>
            <Badge variant="secondary" className="text-[10px]">
              {job.readingCount} reading{job.readingCount !== 1 ? "s" : ""}
            </Badge>
          </div>
        </div>

        {r ? (
          <div className="p-3 space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
              <MetricPill icon={Gauge} label="Low PSI" value={r.lowPressure} unit="" />
              <MetricPill icon={Gauge} label="High PSI" value={r.highPressure} unit="" />
              <MetricPill icon={Thermometer} label="Superheat" value={sh} unit="°" status={shStatus} />
              <MetricPill icon={Thermometer} label="Subcooling" value={sc} unit="°" status={scStatus} />
              <MetricPill icon={Thermometer} label="Suction" value={r.suctionLineTemp} unit="°" />
              <MetricPill icon={Thermometer} label="Liquid" value={r.liquidLineTemp} unit="°" />
              <MetricPill icon={Thermometer} label="Return" value={r.returnAirTemp} unit="°" />
              <MetricPill icon={Thermometer} label="Supply" value={r.supplyAirTemp} unit="°" />
              <MetricPill icon={Activity} label="Δ T Split" value={tempSplit} unit="°" status={splitStatus} />
              <MetricPill icon={Zap} label="Volts" value={r.condenserVoltage} unit="V" />
              <MetricPill icon={Zap} label="Amps" value={r.condenserAmperage} unit="A" />
              {r.dischargeLineTemp != null && (
                <MetricPill icon={Thermometer} label="Discharge" value={r.dischargeLineTemp} unit="°" />
              )}
            </div>
            {r.timestamp && (
              <div className={`text-[10px] text-right ${isLiveData ? "text-muted-foreground" : "text-amber-500"}`}>
                {isLiveData ? "Last updated: " : "Last reading: "}{new Date(r.timestamp).toLocaleTimeString()}
                {!isLiveData && " — not currently streaming"}
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 text-center text-xs text-muted-foreground">
            No readings yet — session is open but no live data is streaming
          </div>
        )}

        <div className="flex items-center gap-2 p-2 border-t bg-muted/20">
          {isLiveData ? (
            <>
              <Link href={`/sessions/${job.id}`} className="flex-1">
                <Button variant="ghost" size="sm" className="w-full text-xs" data-testid={`button-view-session-${job.id}`}>
                  <Eye className="w-3.5 h-3.5 mr-1.5" />
                  View Full Session
                </Button>
              </Link>
              {job.shareToken && (
                <Link href={`/live/${job.shareToken}`}>
                  <Button variant="outline" size="sm" className="text-xs" data-testid={`button-live-view-${job.id}`}>
                    <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                    Live View
                  </Button>
                </Link>
              )}
            </>
          ) : (
            <div className="flex-1 text-center text-[10px] text-muted-foreground py-1">
              Session open — waiting for technician to connect
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function ActiveJobs() {
  const goBack = useGoBack("/");

  const { data: jobs, isLoading } = useQuery<ActiveJob[]>({
    queryKey: ["/api/sessions/active-jobs"],
    refetchInterval: 15000,
  });

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-4xl mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={goBack} data-testid="button-back">
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight">Active Jobs</h1>
              <p className="text-sm text-muted-foreground">
                Live readings from technicians currently on site
              </p>
            </div>
          </div>
          <Badge variant="outline" className="gap-1.5" data-testid="badge-active-count">
            <Radio className="w-3 h-3 text-green-500" />
            {jobs?.length || 0} active
          </Badge>
        </div>

        {isLoading && (
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <Skeleton key={i} className="h-32 rounded-lg" />
            ))}
          </div>
        )}

        {!isLoading && jobs && jobs.length === 0 && (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <Radio className="w-10 h-10 text-muted-foreground/30 mb-3" />
              <p className="text-muted-foreground">No active sessions right now</p>
              <p className="text-xs text-muted-foreground mt-1">
                When a technician starts a session, it will appear here with live readings
              </p>
            </CardContent>
          </Card>
        )}

        {jobs && jobs.length > 0 && (
          <div className="space-y-3">
            {jobs.map(job => (
              <JobCard key={job.id} job={job} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
