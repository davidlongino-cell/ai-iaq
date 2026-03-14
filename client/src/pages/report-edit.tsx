import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link, useLocation } from "wouter";
import { useGoBack } from "@/hooks/use-go-back";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { ArrowLeft, Save, RotateCcw, Trash2, Calculator, XCircle, AlertTriangle, CheckCircle2, Info, RefreshCw } from "lucide-react";
import { useState, useEffect, useCallback } from "react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { getSatTemp, calculateSuperheat, calculateSubcooling, calculateCompressionRatio, runDiagnostics, generateStructuredRecommendations, getOverallStatus, generateRecommendations } from "@/lib/hvac-diagnostics";
import type { DiagnosticCheck, HvacRecommendation } from "@/lib/hvac-diagnostics";
import type { Report, TestSession } from "@shared/schema";

export default function ReportEdit() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const goBack = useGoBack(`/reports/${id}`);
  const { toast } = useToast();

  const { data: report, isLoading } = useQuery<Report>({
    queryKey: ["/api/reports", id],
  });

  const { data: session } = useQuery<TestSession>({
    queryKey: ["/api/sessions", report?.sessionId],
    enabled: !!report?.sessionId,
  });

  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [readings, setReadings] = useState<Record<string, any>>({});
  const [perfCalcs, setPerfCalcs] = useState<Record<string, any>>({});
  const [recs, setRecs] = useState<string[]>([]);

  useEffect(() => {
    if (report) {
      setTitle(report.title);
      setSummary(report.summary || "");
      setReadings((report.readingsSummary as any) || {});
      setPerfCalcs((report.performanceCalcs as any) || {});
      setRecs((report.recommendations as string[]) || []);
    }
  }, [report]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const liveChecks = session ? runDiagnostics(
        readings as any,
        session.refrigerantType,
        session.systemType,
        session.nominalTonnage,
        session.nominalAirflow ?? 400,
        session.meteringDevice,
        session.indoorUnitType
      ) : [];
      const liveStatus = getOverallStatus(liveChecks);
      const diagnosticData = liveChecks.map(c => ({
        category: c.category, parameter: c.parameter, value: c.value,
        unit: c.unit, status: c.status, targetMin: c.targetMin, targetMax: c.targetMax,
        message: c.message,
      }));
      return apiRequest("PATCH", `/api/reports/${id}`, {
        title,
        summary,
        readingsSummary: readings,
        performanceCalcs: perfCalcs,
        recommendations: recs,
        diagnosticData,
        overallStatus: liveStatus,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reports", id] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports"] });
      toast({ title: "Report saved" });
    },
    onError: () => {
      toast({ title: "Failed to save report", variant: "destructive" });
    },
  });

  const regenerateMutation = useMutation({
    mutationFn: async () => {
      if (!report?.sessionId) throw new Error("No session");
      await apiRequest("DELETE", `/api/reports/${id}`);
      const res = await apiRequest("POST", `/api/sessions/${report.sessionId}/report`);
      return res.json();
    },
    onSuccess: (newReport: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/reports"] });
      toast({ title: "Report regenerated from latest readings" });
      navigate(`/reports/${newReport.id}/edit`);
    },
    onError: () => {
      toast({ title: "Failed to regenerate report", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("DELETE", `/api/reports/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reports"] });
      toast({ title: "Report deleted" });
      navigate("/reports");
    },
  });

  const getRefrigerant = () => session?.refrigerantType || "R-410A";

  const runAutoCalcs = useCallback((r: Record<string, any>, p: Record<string, any>) => {
    const updated = { ...r };
    const updatedP = { ...p };
    const ref = session?.refrigerantType || "R-410A";

    if (updated.lowPressure != null) {
      const sat = getSatTemp(updated.lowPressure, ref);
      if (sat != null) updated.lowSatTemp = sat;
    }
    if (updated.highPressure != null) {
      const sat = getSatTemp(updated.highPressure, ref);
      if (sat != null) updated.highSatTemp = sat;
    }

    if (updated.lowPressure != null && updated.suctionLineTemp != null) {
      const sh = calculateSuperheat(updated.lowPressure, updated.suctionLineTemp, ref);
      if (sh != null) updated.superheat = sh;
    }
    if (updated.highPressure != null && updated.liquidLineTemp != null) {
      const sc = calculateSubcooling(updated.highPressure, updated.liquidLineTemp, ref);
      if (sc != null) updated.subcooling = sc;
    }

    if (updated.lowPressure != null && updated.highPressure != null) {
      updated.compressionRatio = calculateCompressionRatio(
        updated.highPressure, updated.lowPressure, updated.atmosphericPressure || 14.696
      );
    }

    if (updated.condenserVoltage != null && updated.condenserAmperage != null) {
      const pf = updated.condenserPowerFactor ?? 1;
      updated.condenserPower = Math.round(updated.condenserVoltage * updated.condenserAmperage * pf);
    }
    if (updated.ahuVoltage != null && updated.ahuAmperage != null) {
      const pf = updated.ahuPowerFactor ?? 1;
      updated.ahuPower = Math.round(updated.ahuVoltage * updated.ahuAmperage * pf);
    }

    if (updated.returnTemp != null && updated.supplyTemp != null) {
      updatedP.tempSplitActual = Math.round((updated.returnTemp - updated.supplyTemp) * 10) / 10;
    }
    if (updated.returnTemp != null && updated.outdoorAirTemp != null) {
      const base = 20 - (updated.outdoorAirTemp - 80) * 0.1;
      updatedP.tempSplitTarget = Math.round(base * 10) / 10;
    }

    const cp = updated.condenserPower ?? null;
    const ap = updated.ahuPower ?? null;
    if (cp != null || ap != null) {
      updatedP.totalPower = Math.round((cp || 0) + (ap || 0));
    }

    if (updated.returnTemp != null && updated.supplyTemp != null && updated.airflowEstimated != null) {
      updatedP.sensibleCapacity = Math.round(1.08 * updated.airflowEstimated * (updated.returnTemp - updated.supplyTemp));
    }

    if (updated.returnWetBulb != null && updated.supplyWetBulb != null) {
      updatedP.dehumidification = updated.returnWetBulb > updated.supplyWetBulb ? "Yes" : "No";
    }

    const tons = session?.nominalTonnage || 3;
    const btu = tons * 12000;
    updatedP.nominalCapacityTons = tons;
    updatedP.nominalCapacityBtu = btu;

    if (updated.outdoorAirTemp != null) {
      const normalizedBtu = Math.round(btu * (1 - (updated.outdoorAirTemp - 95) * 0.01));
      updatedP.normalizedCapacityBtu = normalizedBtu;
      updatedP.normalizedCapacityTons = Math.round(normalizedBtu / 12000 * 10) / 10;
    }

    if (updatedP.sensibleCapacity != null && btu > 0) {
      updatedP.sensibleHeatRatio = Math.round((updatedP.sensibleCapacity / btu) * 100) / 100;
    }

    if (updatedP.totalPower && updatedP.totalPower > 0) {
      updatedP.eer = Math.round((btu / updatedP.totalPower) * 10) / 10;
      updatedP.approxSeer = Math.round((btu / updatedP.totalPower) * 1.12 * 10) / 10;
    }

    if (updated.airflowEstimated != null && ap != null && ap > 0) {
      updatedP.fanEfficacy = Math.round((updated.airflowEstimated / ap) * 10) / 10;
    }

    return { readings: updated, perfCalcs: updatedP };
  }, [session]);

  useEffect(() => {
    if (!session || !report) return;
    const handler = setTimeout(() => {
      const { readings: autoR, perfCalcs: autoP } = runAutoCalcs(readings, perfCalcs);
      const readingsChanged = JSON.stringify(autoR) !== JSON.stringify(readings);
      const perfChanged = JSON.stringify(autoP) !== JSON.stringify(perfCalcs);
      if (readingsChanged) setReadings(autoR);
      if (perfChanged) setPerfCalcs(autoP);
    }, 150);
    return () => clearTimeout(handler);
  }, [
    readings.lowPressure, readings.highPressure,
    readings.suctionLineTemp, readings.liquidLineTemp,
    readings.condenserVoltage, readings.condenserAmperage, readings.condenserPowerFactor,
    readings.ahuVoltage, readings.ahuAmperage, readings.ahuPowerFactor,
    readings.returnTemp, readings.supplyTemp, readings.outdoorAirTemp,
    readings.airflowEstimated, readings.returnWetBulb, readings.supplyWetBulb,
    readings.atmosphericPressure,
    session,
  ]);

  const updateReading = (key: string, value: string) => {
    setReadings((prev: Record<string, any>) => ({
      ...prev,
      [key]: value === "" ? null : isNaN(Number(value)) ? value : Number(value),
    }));
  };

  const updatePerfCalc = (key: string, value: string) => {
    setPerfCalcs((prev: Record<string, any>) => ({
      ...prev,
      [key]: value === "" ? null : isNaN(Number(value)) ? value : Number(value),
    }));
  };

  const recalcAll = () => {
    const { readings: autoR, perfCalcs: autoP } = runAutoCalcs(readings, perfCalcs);
    setReadings(autoR);
    setPerfCalcs(autoP);
    toast({ title: "All values recalculated" });
  };

  if (isLoading) {
    return (
      <div className="p-6 max-w-5xl mx-auto space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (!report) {
    return (
      <div className="p-6 max-w-5xl mx-auto">
        <p className="text-muted-foreground">Report not found.</p>
      </div>
    );
  }

  const outdoorFields: [string, string][] = [
    ["lowPressure", "Low Pressure (PSIG)"],
    ["highPressure", "High Pressure (PSIG)"],
    ["lowSatTemp", "Low Sat Temp (°F)"],
    ["highSatTemp", "High Sat Temp (°F)"],
    ["suctionLineTemp", "Suction Line Temp (°F)"],
    ["liquidLineTemp", "Liquid Line Temp (°F)"],
    ["dischargeLineTemp", "Discharge Line Temp (°F)"],
    ["outdoorAirTemp", "Outdoor Air Temp (°F)"],
    ["superheatTarget", "Superheat Target (°F)"],
    ["superheat", "Superheat (°F)"],
    ["subcoolingTarget", "Subcooling Target (°F)"],
    ["subcooling", "Subcooling (°F)"],
    ["compressionRatio", "Compression Ratio"],
    ["condenserVoltage", "Condenser Voltage"],
    ["condenserAmperage", "Condenser Amperage"],
    ["condenserPowerFactor", "Condenser Power Factor"],
    ["condenserPower", "Condenser Power (W)"],
  ];

  const indoorFields: [string, string][] = [
    ["returnTemp", "Return Temp (°F)"],
    ["returnRh", "Return %RH"],
    ["returnWetBulb", "Return Wet Bulb (°F)"],
    ["supplyTemp", "Supply Temp (°F)"],
    ["supplyRh", "Supply %RH"],
    ["supplyWetBulb", "Supply Wet Bulb (°F)"],
    ["airflowEstimated", "Airflow, Estimated (SCFM)"],
    ["supplyStaticPressure", "Supply Static (inH₂O)"],
    ["returnStaticPressure", "Return Static (inH₂O)"],
    ["totalExternalStaticPressure", "Total Ext. Static (inH₂O)"],
    ["ahuVoltage", session?.indoorUnitType?.includes("Furnace") ? "Furnace Voltage" : "AHU Voltage"],
    ["ahuAmperage", "AHU Amperage"],
    ["ahuPowerFactor", "AHU Power Factor"],
    ["ahuPower", "AHU Power (W)"],
  ];

  const weatherFields: [string, string][] = [
    ["atmosphericPressure", "Atmospheric Pressure (PSIA)"],
    ["elevation", "Elevation (ft)"],
    ["weatherTemp", "Temperature (°F)"],
    ["weatherHumidity", "Humidity (%)"],
    ["dewPoint", "Dew Point (°F)"],
  ];

  const perfFields: [string, string][] = [
    ["nominalCapacityTons", "Nominal (Tons)"],
    ["nominalCapacityBtu", "Nominal (Btu/h)"],
    ["normalizedCapacityTons", "Normalized (Tons)"],
    ["normalizedCapacityBtu", "Normalized (Btu/h)"],
    ["sensibleCapacity", "Sensible (Btu/h)"],
    ["sensibleHeatRatio", "Sensible Heat Ratio"],
    ["tempSplitTarget", "Temp Split Target (°F)"],
    ["tempSplitActual", "Temp Split (°F)"],
    ["dehumidification", "Dehumidification"],
    ["fanEfficacy", "Fan Efficacy"],
    ["totalPower", "Total Power (W)"],
    ["eer", "EER"],
    ["approxSeer", "~SEER"],
    ["filterFaceVelocity", "Fltr. Face Velocity (FPM)"],
  ];

  const autoCalcReadingKeys = new Set([
    "lowSatTemp", "highSatTemp", "superheat", "subcooling",
    "compressionRatio", "condenserPower", "ahuPower",
  ]);

  const autoCalcPerfKeys = new Set([
    "tempSplitActual", "tempSplitTarget", "totalPower",
    "sensibleCapacity", "sensibleHeatRatio", "dehumidification",
    "normalizedCapacityTons", "normalizedCapacityBtu",
    "nominalCapacityTons", "nominalCapacityBtu",
    "eer", "approxSeer", "fanEfficacy",
  ]);

  const renderFieldGroup = (
    fields: [string, string][],
    values: Record<string, any>,
    onChange: (key: string, value: string) => void,
    autoKeys?: Set<string>
  ) => (
    <div className="space-y-2">
      {fields.map(([key, label]) => {
        const isAuto = autoKeys?.has(key);
        return (
          <div key={key} className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground w-44 shrink-0 truncate" title={label}>
              {isAuto && <Calculator className="w-3 h-3 inline mr-1 text-blue-500" />}
              {label}
            </label>
            <Input
              type="text"
              value={values[key] ?? ""}
              onChange={(e) => onChange(key, e.target.value)}
              className={`h-7 text-sm ${isAuto ? "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800" : ""}`}
              data-testid={`input-${key}`}
            />
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-5xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={goBack} data-testid="button-back-to-report">
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <h1 className="text-2xl font-extrabold tracking-tight">Edit Report</h1>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={recalcAll}
              data-testid="button-recalculate"
            >
              <Calculator className="w-3.5 h-3.5 mr-1.5" />
              Recalculate
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => regenerateMutation.mutate()}
              disabled={regenerateMutation.isPending}
              data-testid="button-regenerate"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              {regenerateMutation.isPending ? "Regenerating..." : "Regenerate"}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                if (confirm("Delete this report?")) deleteMutation.mutate();
              }}
              data-testid="button-delete-report"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" />
              Delete
            </Button>
            <Button
              size="sm"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              data-testid="button-save-report"
            >
              <Save className="w-3.5 h-3.5 mr-1.5" />
              {saveMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Report Info</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <label className="text-xs text-muted-foreground">Title</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                data-testid="input-title"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Summary</label>
              <Textarea
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                rows={2}
                data-testid="input-summary"
              />
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Outdoor Measurements</CardTitle>
            </CardHeader>
            <CardContent className="pb-4">
              {renderFieldGroup(outdoorFields, readings, updateReading, autoCalcReadingKeys)}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Indoor Measurements</CardTitle>
            </CardHeader>
            <CardContent className="pb-4">
              {renderFieldGroup(indoorFields, readings, updateReading, autoCalcReadingKeys)}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Weather & Environment</CardTitle>
            </CardHeader>
            <CardContent className="pb-4">
              {renderFieldGroup(weatherFields, readings, updateReading)}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Performance Calculations</CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {renderFieldGroup(perfFields, perfCalcs, updatePerfCalc, autoCalcPerfKeys)}
            </div>
          </CardContent>
        </Card>

        {(() => {
          const liveChecks = session ? runDiagnostics(
            readings as any,
            session.refrigerantType,
            session.systemType,
            session.nominalTonnage,
            session.nominalAirflow ?? 400,
            session.meteringDevice,
            session.indoorUnitType
          ) : [];
          const liveStatus = getOverallStatus(liveChecks);
          const liveStructured = generateStructuredRecommendations(liveChecks);
          const failChecks = liveChecks.filter(c => c.status === "fail");
          const warnChecks = liveChecks.filter(c => c.status === "warning");
          const passChecks = liveChecks.filter(c => c.status === "pass");

          const StatusIcon = ({ status }: { status: string }) => {
            if (status === "fail") return <XCircle className="w-4 h-4 text-red-500 shrink-0" />;
            if (status === "warning") return <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />;
            if (status === "pass") return <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />;
            return <Info className="w-4 h-4 text-muted-foreground shrink-0" />;
          };

          const PriorityBadge = ({ priority }: { priority: HvacRecommendation["priority"] }) => {
            const colors: Record<string, string> = {
              critical: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
              high: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
              medium: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
              low: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
            };
            return (
              <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${colors[priority]}`}>
                {priority}
              </span>
            );
          };

          return (
            <>
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm">System Diagnosis</CardTitle>
                    {liveChecks.length > 0 && (
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                        liveStatus === "pass" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300"
                        : liveStatus === "warning" ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                        : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300"
                      }`} data-testid="badge-live-status">
                        {liveStatus === "pass" ? <CheckCircle2 className="w-3 h-3" /> : liveStatus === "warning" ? <AlertTriangle className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                        {liveStatus.toUpperCase()}
                      </span>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="pb-4">
                  {liveChecks.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-4">Enter readings above to see live diagnostics</p>
                  )}
                  {liveChecks.length > 0 && (
                    <div className="space-y-1.5">
                      {failChecks.map((c, i) => (
                        <div key={`fail-${i}`} className="flex items-start gap-2 p-2 rounded bg-red-50 dark:bg-red-900/10" data-testid={`live-check-fail-${i}`}>
                          <StatusIcon status="fail" />
                          <div>
                            <p className="text-xs font-semibold">{c.parameter}: {c.value !== null ? `${c.value} ${c.unit}` : "--"}</p>
                            <p className="text-[11px] text-muted-foreground">{c.message}</p>
                          </div>
                        </div>
                      ))}
                      {warnChecks.map((c, i) => (
                        <div key={`warn-${i}`} className="flex items-start gap-2 p-2 rounded bg-amber-50 dark:bg-amber-900/10" data-testid={`live-check-warn-${i}`}>
                          <StatusIcon status="warning" />
                          <div>
                            <p className="text-xs font-semibold">{c.parameter}: {c.value !== null ? `${c.value} ${c.unit}` : "--"}</p>
                            <p className="text-[11px] text-muted-foreground">{c.message}</p>
                          </div>
                        </div>
                      ))}
                      {passChecks.map((c, i) => (
                        <div key={`pass-${i}`} className="flex items-start gap-2 p-2 rounded" data-testid={`live-check-pass-${i}`}>
                          <StatusIcon status="pass" />
                          <p className="text-xs font-semibold">{c.parameter}: {c.value !== null ? `${c.value} ${c.unit}` : "--"}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {liveStructured.length > 0 && (
                    <>
                      <Separator className="my-3" />
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Recommendations</p>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6 text-[10px]"
                          onClick={() => {
                            const newRecs = generateRecommendations(liveChecks);
                            setRecs(newRecs);
                            toast({ title: "Recommendations updated from diagnosis" });
                          }}
                          data-testid="button-apply-recommendations"
                        >
                          <RefreshCw className="w-3 h-3 mr-1" />
                          Apply to Report
                        </Button>
                      </div>
                      <div className="space-y-3">
                        {liveStructured.map((rec, i) => (
                          <div key={i} className="space-y-1" data-testid={`live-rec-${i}`}>
                            <div className="flex items-center gap-2">
                              <PriorityBadge priority={rec.priority} />
                              <span className="text-xs font-semibold">{rec.title}</span>
                            </div>
                            <p className="text-[11px] text-muted-foreground leading-relaxed pl-1">{rec.detail}</p>
                            <p className="text-[10px] text-muted-foreground/70 italic pl-1">Root cause: {rec.rootCause}</p>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Report Recommendations</CardTitle>
                </CardHeader>
                <CardContent className="pb-4 space-y-2">
                  {recs.map((rec, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <Textarea
                        value={rec}
                        onChange={(e) => {
                          const updated = [...recs];
                          updated[i] = e.target.value;
                          setRecs(updated);
                        }}
                        rows={1}
                        className="text-sm"
                        data-testid={`input-recommendation-${i}`}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="shrink-0"
                        onClick={() => setRecs(recs.filter((_, idx) => idx !== i))}
                        data-testid={`button-remove-rec-${i}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ))}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRecs([...recs, ""])}
                    data-testid="button-add-recommendation"
                  >
                    Add Recommendation
                  </Button>
                </CardContent>
              </Card>
            </>
          );
        })()}

        <div className="flex justify-end pb-8">
          <Button
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
            data-testid="button-save-report-bottom"
          >
            <Save className="w-4 h-4 mr-2" />
            {saveMutation.isPending ? "Saving..." : "Save Report"}
          </Button>
        </div>
      </div>
    </div>
  );
}
