import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link, useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { ArrowLeft, Save, RotateCcw, Trash2 } from "lucide-react";
import { useState, useEffect } from "react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Report, TestSession } from "@shared/schema";

export default function ReportEdit() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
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
      return apiRequest("PATCH", `/api/reports/${id}`, {
        title,
        summary,
        readingsSummary: readings,
        performanceCalcs: perfCalcs,
        recommendations: recs,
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
    ["totalExternalStaticPressure", "Total Ext. Static Pres (inH2O)"],
    ["ahuVoltage", "AHU Voltage"],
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

  const renderFieldGroup = (
    fields: [string, string][],
    values: Record<string, any>,
    onChange: (key: string, value: string) => void
  ) => (
    <div className="space-y-2">
      {fields.map(([key, label]) => (
        <div key={key} className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground w-44 shrink-0 truncate">{label}</label>
          <Input
            type="text"
            value={values[key] ?? ""}
            onChange={(e) => onChange(key, e.target.value)}
            className="h-7 text-sm"
            data-testid={`input-${key}`}
          />
        </div>
      ))}
    </div>
  );

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-5xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <Link href={`/reports/${id}`}>
              <Button variant="ghost" size="icon" data-testid="button-back-to-report">
                <ArrowLeft className="w-4 h-4" />
              </Button>
            </Link>
            <h1 className="text-xl font-bold tracking-tight">Edit Report</h1>
          </div>
          <div className="flex items-center gap-2">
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
              {renderFieldGroup(outdoorFields, readings, updateReading)}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Indoor Measurements</CardTitle>
            </CardHeader>
            <CardContent className="pb-4">
              {renderFieldGroup(indoorFields, readings, updateReading)}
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
              {renderFieldGroup(perfFields, perfCalcs, updatePerfCalc)}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Recommendations</CardTitle>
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
