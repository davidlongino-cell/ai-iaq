import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, Link } from "wouter";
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
import type { ShellyDevice } from "@shared/schema";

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

  const { data: device, isLoading: deviceLoading } = useQuery<ShellyDevice | null>({
    queryKey: ["/api/shelly/devices", params.id],
    queryFn: async () => {
      const res = await fetch(`/api/shelly/devices/${params.id}`);
      if (res.status === 404) return null;
      return res.json();
    },
  });

  const { data: readings, isLoading: readingsLoading } = useQuery<any[]>({
    queryKey: ["/api/shelly/devices", params.id, "readings", timeRange],
    queryFn: async () => {
      const res = await fetch(`/api/shelly/devices/${params.id}/readings?hours=${rangeToHours[timeRange]}`);
      return res.json();
    },
    refetchInterval: 30000,
    enabled: !!device,
  });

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
        <Link href="/monitoring">
          <Button variant="outline" className="mt-4" data-testid="button-back">Back to Monitoring</Button>
        </Link>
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
        <Link href={device.customerId ? `/customers/${device.customerId}` : "/monitoring"}>
          <Button variant="ghost" size="icon" data-testid="button-back">
            <ArrowLeft className="w-4 h-4" />
          </Button>
        </Link>
        <div className="flex-1">
          <h1 className="text-xl font-bold flex items-center gap-2" data-testid="text-device-name">
            <Activity className="w-5 h-5" />
            {device.name}
          </h1>
          <p className="text-sm text-muted-foreground flex items-center gap-2">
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
          </p>
        </div>
      </div>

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

      {isOnline && lastStatus && (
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
          <Card>
            <CardContent className="p-3 text-center">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Device Temp</div>
              <div className="text-2xl font-bold">
                {lastStatus.deviceTempC != null ? `${((lastStatus.deviceTempC * 9 / 5) + 32).toFixed(0)}` : "—"}
                <span className="text-sm font-normal text-muted-foreground">°F</span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {isOnline && lastStatus?.sensors && lastStatus.sensors.length > 0 && (() => {
        const roles = (device?.sensorRoles as Record<string, string>) || {};
        const roleLabels: Record<string, string> = {
          supply: "Supply Air", return: "Return Air", suction: "Suction Line", liquid: "Liquid Line", humidity: "Humidity",
        };
        const roleColors: Record<string, string> = {
          supply: "border-orange-500/30 bg-orange-500/10",
          return: "border-blue-500/30 bg-blue-500/10",
          suction: "border-purple-500/30 bg-purple-500/10",
          liquid: "border-cyan-500/30 bg-cyan-500/10",
          humidity: "border-teal-500/30 bg-teal-500/10",
        };
        const roleIcons: Record<string, string> = {
          supply: "🔴", return: "🔵", suction: "🟣", liquid: "🟢", humidity: "💧",
        };
        return (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Thermometer className="w-4 h-4" /> Sensor Temperatures
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {lastStatus.sensors.map((s: any, i: number) => {
                  const sensorKey = `${s.type === "temperature" ? "temperature" : "humidity"}:${s.id}`;
                  const role = roles[sensorKey];
                  const label = role ? roleLabels[role] || s.label : s.label || `Sensor ${s.id}`;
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
                          : `${s.rh ?? "—"}`}
                        <span className="text-sm font-normal text-muted-foreground ml-0.5">
                          {s.type === "temperature" ? "°F" : "% RH"}
                        </span>
                      </div>
                      {!role && <div className="text-[8px] text-muted-foreground mt-0.5">{sensorKey}</div>}
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {stats.dataPoints > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          <div className="bg-muted/30 rounded-lg p-2 text-center">
            <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Avg Power</div>
            <div className="text-sm font-bold">{stats.avgPower.toFixed(0)}W</div>
          </div>
          <div className="bg-muted/30 rounded-lg p-2 text-center">
            <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Max Power</div>
            <div className="text-sm font-bold">{stats.maxPower.toFixed(0)}W</div>
          </div>
          <div className="bg-muted/30 rounded-lg p-2 text-center">
            <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Max Current</div>
            <div className="text-sm font-bold">{stats.maxCurrent.toFixed(2)}A</div>
          </div>
          <div className="bg-muted/30 rounded-lg p-2 text-center">
            <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Min Voltage</div>
            <div className="text-sm font-bold">{stats.minVoltage.toFixed(1)}V</div>
          </div>
          <div className="bg-muted/30 rounded-lg p-2 text-center">
            <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Max Voltage</div>
            <div className="text-sm font-bold">{stats.maxVoltage.toFixed(1)}V</div>
          </div>
          <div className="bg-muted/30 rounded-lg p-2 text-center">
            <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Data Points</div>
            <div className="text-sm font-bold">{stats.dataPoints}</div>
          </div>
        </div>
      )}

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

      {chartData.length > 0 && chartData.some((d: any) => d.deviceTemp !== null) && (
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
