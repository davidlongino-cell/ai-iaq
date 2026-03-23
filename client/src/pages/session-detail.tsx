import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link, useLocation } from "wouter";
import { useGoBack } from "@/hooks/use-go-back";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/status-badge";
import { GaugeDisplay } from "@/components/gauge-display";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getPotentialCauses, calcWetBulb, calcDewPoint, calcEnthalpy, calcHumidityRatio, calcSpecificVolume, getSatPressure } from "@/lib/hvac-diagnostics";
import type { PotentialCause } from "@/lib/hvac-diagnostics";
import { useState, useCallback, useMemo, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { REFRIGERANT_TYPES } from "@shared/schema";
import type { Customer } from "@shared/schema";
import {
  ArrowLeft,
  Plus,
  FileText,
  CheckCircle,
  Thermometer,
  Gauge,
  Wind,
  Zap,
  Cloud,
  TrendingUp,
  Camera,
  Trash2,
  Loader2,
  MapPin,
  RulerIcon,
  Brain,
  Bookmark,
  Sparkles,
  RotateCcw,
} from "lucide-react";
import type { TestSession, Reading, DiagnosticResult, AirflowReading } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { calculatePerformance } from "@/lib/hvac-diagnostics";
import { FadeIn, ProgressTimeline, UpdateDot, useFeatureDot } from "@/components/ui-enhancements";

export default function SessionDetail() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const goBack = useGoBack("/sessions");
  const { toast } = useToast();
  const progressDot = useFeatureDot("session-progress");
  useEffect(() => { progressDot.markSeen(); }, []);

  const { data: session, isLoading: loadingSession } = useQuery<TestSession>({
    queryKey: ["/api/sessions", id],
  });

  const { data: readings, isLoading: loadingReadings } = useQuery<Reading[]>({
    queryKey: ["/api/sessions", id, "readings"],
    refetchInterval: 10000,
  });

  const { data: diagnostics } = useQuery<DiagnosticResult[]>({
    queryKey: ["/api/sessions", id, "diagnostics"],
  });

  const { data: sessionImages } = useQuery<{ id: string; fileName: string; fileType: string; source: string; label: string | null; createdAt: string }[]>({
    queryKey: ["/api/sessions", id, "images"],
  });

  const { data: airflowData } = useQuery<AirflowReading[]>({
    queryKey: ["/api/sessions", id, "airflow-readings"],
  });

  const [afLocation, setAfLocation] = useState("");
  const [afShape, setAfShape] = useState<"round" | "rectangular">("round");
  const [afWidth, setAfWidth] = useState("");
  const [afHeight, setAfHeight] = useState("");
  const [afFpm, setAfFpm] = useState("");
  const [afTemp, setAfTemp] = useState("");

  const [showCompleteDialog, setShowCompleteDialog] = useState(false);
  const [completeDialogCustomerId, setCompleteDialogCustomerId] = useState<string>("");
  const [aiAnalysis, setAiAnalysis] = useState<any>(null);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [baselineSaving, setBaselineSaving] = useState(false);
  const [showBaselinePrompt, setShowBaselinePrompt] = useState(false);
  const [pendingReportId, setPendingReportId] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const { data: sessionBaseline } = useQuery<any>({
    queryKey: ["/api/commissioning/session", id],
    enabled: !!id,
  });

  const { data: customers } = useQuery<Customer[]>({
    queryKey: ["/api/customers"],
  });

  const linkCustomerAndComplete = useCallback(async () => {
    if (completeDialogCustomerId) {
      await apiRequest("PATCH", `/api/sessions/${id}`, { customerId: completeDialogCustomerId });
    }
    await apiRequest("PATCH", `/api/sessions/${id}`, { status: "completed" });
    queryClient.invalidateQueries({ queryKey: ["/api/sessions?slim=true"] });
    queryClient.invalidateQueries({ queryKey: ["/api/sessions", id] });
    queryClient.invalidateQueries({ queryKey: ["/api/dashboard/summary"] });
    toast({ title: "Session Completed", description: "Session has been marked as completed." });
    setShowCompleteDialog(false);
    setCompleteDialogCustomerId("");
  }, [id, completeDialogCustomerId, toast]);

  const addAirflowMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/sessions/${id}/airflow-readings`, {
        location: afLocation,
        ductShape: afShape,
        ductWidth: parseFloat(afWidth),
        ductHeight: afShape === "rectangular" ? parseFloat(afHeight) : null,
        fpm: parseFloat(afFpm),
        tempF: afTemp ? parseFloat(afTemp) : null,
        customerId: session?.customerId || null,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", id, "airflow-readings"] });
      toast({ title: "Duct Reading Added" });
      setAfLocation("");
      setAfFpm("");
      setAfTemp("");
    },
  });

  const deleteAirflowMutation = useMutation({
    mutationFn: async (readingId: string) => {
      await apiRequest("DELETE", `/api/airflow-readings/${readingId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", id, "airflow-readings"] });
      toast({ title: "Duct Reading Removed" });
    },
  });

  const totalCfm = airflowData?.reduce((sum, r) => sum + r.cfm, 0) ?? 0;

  function calcPreviewCfm(): number | null {
    const w = parseFloat(afWidth);
    const fpm = parseFloat(afFpm);
    if (!w || !fpm) return null;
    if (afShape === "rectangular") {
      const h = parseFloat(afHeight);
      if (!h) return null;
      return Math.round(fpm * (w * h) / 144 * 10) / 10;
    }
    const r = (w / 2) / 12;
    return Math.round(fpm * Math.PI * r * r * 10) / 10;
  }

  const completeMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("PATCH", `/api/sessions/${id}`, { status: "completed" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions?slim=true"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", id] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/summary"] });
      toast({ title: "Session Completed", description: "Session has been marked as completed." });
    },
  });

  const reopenMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("PATCH", `/api/sessions/${id}`, { status: "active", completedAt: null });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions?slim=true"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", id] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/summary"] });
      toast({ title: "Session Reopened", description: "You can now edit readings and add new data." });
    },
  });

  const deleteSessionMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", `/api/sessions/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions?slim=true"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/summary"] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports"] });
      toast({ title: "Session Deleted", description: "Session and all related data have been removed." });
      navigate("/sessions");
    },
    onError: (error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const handleCompleteClick = useCallback(() => {
    if (!session) return;
    if (!session.customerId) {
      setCompleteDialogCustomerId("");
      setShowCompleteDialog(true);
    } else {
      completeMutation.mutate();
    }
  }, [session, completeMutation]);

  const handleAiAnalysis = useCallback(async () => {
    if (!session || !readings?.length) return;
    setAiAnalyzing(true);
    try {
      const res = await apiRequest("POST", "/api/commissioning/analyze", {
        sessionId: id,
        customerId: session.customerId,
      });
      const data = await res.json();
      setAiAnalysis(data);
    } catch (err: any) {
      toast({ title: "AI Analysis Failed", description: err.message, variant: "destructive" });
    } finally {
      setAiAnalyzing(false);
    }
  }, [session, readings, id, toast]);

  const handleSaveBaseline = useCallback(async (baselineType: string): Promise<boolean> => {
    if (!session) return false;
    setBaselineSaving(true);
    try {
      await apiRequest("POST", `/api/commissioning/from-session/${id}`, { baselineType });
      queryClient.invalidateQueries({ queryKey: ["/api/commissioning/session", id] });
      toast({ title: "Baseline Updated", description: `This session is now the active ${baselineType === "commissioning" ? "commissioning" : "service"} baseline for future comparisons.` });
      return true;
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
      return false;
    } finally {
      setBaselineSaving(false);
    }
  }, [session, id, toast]);

  const generateReportMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/sessions/${id}/report`);
      return res.json();
    },
    onSuccess: (report) => {
      queryClient.invalidateQueries({ queryKey: ["/api/reports"] });
      toast({ title: "Report Generated", description: "Diagnostic report has been created." });
      setPendingReportId(report.id);
      setShowBaselinePrompt(true);
    },
    onError: (error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const latestReading = readings && readings.length > 0
    ? readings.slice().reverse().find(r => {
        const skip = new Set(["id", "sessionId", "timestamp", "readingType"]);
        return Object.entries(r).some(([k, v]) => !skip.has(k) && v != null);
      }) ?? readings[readings.length - 1]
    : null;

  const performance = latestReading && session
    ? calculatePerformance(latestReading, session.nominalTonnage, session.nominalAirflow)
    : null;

  if (loadingSession) {
    return (
      <div className="p-6 max-w-6xl mx-auto space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <p className="text-muted-foreground">Session not found.</p>
      </div>
    );
  }

  const testTypes: string[] = session.testTypes ?? ["refrigeration", "airflow", "electrical", "temperature", "static_pressure"];
  const hasRefrigeration = testTypes.includes("refrigeration");
  const hasTemperature = testTypes.includes("temperature");
  const hasStaticPressure = testTypes.includes("static_pressure");
  const hasElectrical = testTypes.includes("electrical");
  const hasAirflow = testTypes.includes("airflow");

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-6xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={goBack} data-testid="button-back">
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div>
              <h1 className="text-xl font-bold tracking-tight" data-testid="text-session-name">
                {session.name}
              </h1>
              <div className="flex items-center gap-2 mt-0.5 text-sm text-muted-foreground flex-wrap">
                <span>{session.systemType}</span>
                <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                <Select
                  value={session.refrigerantType || ""}
                  onValueChange={async (val) => {
                    try {
                      await apiRequest("PATCH", `/api/sessions/${id}`, { refrigerantType: val });
                      queryClient.invalidateQueries({ queryKey: ["/api/sessions", id] });
                      toast({ title: "Refrigerant Updated", description: `Changed to ${val}` });
                    } catch (err: any) {
                      toast({ title: "Update Failed", description: err.message, variant: "destructive" });
                    }
                  }}
                >
                  <SelectTrigger className="h-6 w-auto min-w-[90px] border-dashed text-xs px-2 py-0" data-testid="select-refrigerant-inline">
                    <SelectValue placeholder="Refrigerant" />
                  </SelectTrigger>
                  <SelectContent>
                    {REFRIGERANT_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>{type}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {session.meteringDevice && (
                  <>
                    <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                    <span>{session.meteringDevice}</span>
                  </>
                )}
                {session.nominalTonnage && (
                  <>
                    <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                    <span>{session.nominalTonnage} Ton</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <StatusBadge
              status={session.status === "active" ? "info" : session.status === "completed" ? "pass" : "warning"}
              label={session.status}
            />
            <Link href={`/readings?session=${id}`}>
              <Button variant="outline" data-testid="button-add-reading">
                <Plus className="w-4 h-4 mr-2" />
                Add Reading
              </Button>
            </Link>
            {session.status === "active" && (
              <Button
                variant="outline"
                onClick={handleCompleteClick}
                disabled={completeMutation.isPending}
                data-testid="button-complete-session"
              >
                <CheckCircle className="w-4 h-4 mr-2" />
                Complete
              </Button>
            )}
            {session.status === "completed" && (
              <Button
                variant="outline"
                onClick={() => reopenMutation.mutate()}
                disabled={reopenMutation.isPending}
                data-testid="button-reopen-session"
              >
                <RotateCcw className="w-4 h-4 mr-2" />
                {reopenMutation.isPending ? "Reopening..." : "Reopen & Edit"}
              </Button>
            )}
            <Button
              onClick={() => generateReportMutation.mutate()}
              disabled={generateReportMutation.isPending || !readings?.length}
              data-testid="button-generate-report"
            >
              <FileText className="w-4 h-4 mr-2" />
              {generateReportMutation.isPending ? "Generating..." : "Generate Report"}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="text-destructive hover:text-destructive hover:bg-destructive/10"
              onClick={() => setShowDeleteConfirm(true)}
              data-testid="button-delete-session"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
            <Button
              variant="outline"
              onClick={handleAiAnalysis}
              disabled={aiAnalyzing || !readings?.length}
              data-testid="button-ai-analysis"
            >
              <Brain className="w-4 h-4 mr-2" />
              {aiAnalyzing ? "Analyzing..." : "AI Analysis"}
            </Button>
            {session.status === "completed" && readings && readings.length > 0 && (
              <div className="flex items-center gap-2">
                {sessionBaseline && (
                  <Badge className="bg-green-500/20 text-green-700 dark:text-green-400 border-green-500/30" data-testid="badge-baseline-active">
                    <CheckCircle className="w-3 h-3 mr-1" />
                    Active Baseline
                  </Badge>
                )}
                <Button
                  variant="outline"
                  onClick={() => handleSaveBaseline("commissioning")}
                  disabled={baselineSaving}
                  data-testid="button-save-baseline"
                >
                  <Bookmark className="w-4 h-4 mr-2" />
                  {baselineSaving ? "Saving..." : sessionBaseline ? "Update Baseline" : "Save as Baseline"}
                </Button>
              </div>
            )}
          </div>
        </div>

        <FadeIn delay={100}>
          <Card className="relative">
            <UpdateDot show={progressDot.show} />
            <CardContent className="p-4">
              <ProgressTimeline
                steps={[
                  { label: "Created", completed: true },
                  { label: "Readings", completed: (readings?.length ?? 0) > 0, active: session.status === "active" && (readings?.length ?? 0) === 0 },
                  { label: "Diagnostics", completed: (diagnostics?.length ?? 0) > 0, active: (readings?.length ?? 0) > 0 && (diagnostics?.length ?? 0) === 0 },
                  { label: "Analysis", completed: !!aiAnalysis },
                  { label: "Complete", completed: session.status === "completed" },
                  { label: "Report", completed: session.status === "completed" && (diagnostics?.length ?? 0) > 0 },
                ]}
              />
            </CardContent>
          </Card>
        </FadeIn>

        {aiAnalysis && (
          <Card className="border-primary/30 bg-primary/5" data-testid="card-ai-analysis">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                AI Diagnostic Analysis
                {aiAnalysis.hasBaseline ? (
                  <Badge variant="outline" className="text-[10px] ml-auto">vs Commissioning Baseline</Badge>
                ) : (
                  <Badge variant="outline" className="text-[10px] ml-auto">Industry Standards (No Baseline)</Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {aiAnalysis.analysis?.grade && (
                <div className="flex items-center gap-3">
                  <div className={`text-3xl font-black w-12 h-12 rounded-lg flex items-center justify-center ${
                    aiAnalysis.analysis.grade === "A" ? "bg-green-500/20 text-green-600" :
                    aiAnalysis.analysis.grade === "B" ? "bg-blue-500/20 text-blue-600" :
                    aiAnalysis.analysis.grade === "C" ? "bg-yellow-500/20 text-yellow-600" :
                    aiAnalysis.analysis.grade === "D" ? "bg-orange-500/20 text-orange-600" :
                    "bg-red-500/20 text-red-600"
                  }`}>
                    {aiAnalysis.analysis.grade}
                  </div>
                  <p className="text-sm flex-1">{aiAnalysis.analysis.overallAssessment}</p>
                </div>
              )}

              {aiAnalysis.analysis?.trends && aiAnalysis.analysis.trends.length > 0 && (
                <div>
                  <p className="text-xs font-medium mb-1">Trends vs Baseline</p>
                  <div className="space-y-1">
                    {aiAnalysis.analysis.trends.map((t: any, i: number) => (
                      <div key={i} className={`text-xs p-2 rounded-md border ${
                        t.severity === "critical" ? "border-red-500/30 bg-red-500/10" :
                        t.severity === "concern" ? "border-orange-500/30 bg-orange-500/10" :
                        t.severity === "watch" ? "border-yellow-500/30 bg-yellow-500/10" :
                        "border-muted"
                      }`}>
                        <span className="font-medium">{t.parameter}</span>
                        {t.baseline != null && t.current != null && (
                          <span className="text-muted-foreground"> — Baseline: {t.baseline}, Current: {t.current} ({t.direction})</span>
                        )}
                        {t.note && <span className="text-muted-foreground"> — {t.note}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {aiAnalysis.analysis?.observations && aiAnalysis.analysis.observations.length > 0 && (
                <div>
                  <p className="text-xs font-medium mb-1">Key Observations</p>
                  <div className="space-y-1">
                    {aiAnalysis.analysis.observations.map((o: any, i: number) => (
                      <div key={i} className={`text-xs p-2 rounded-md border ${
                        o.assessment === "critical" ? "border-red-500/30 bg-red-500/10" :
                        o.assessment === "concern" ? "border-orange-500/30 bg-orange-500/10" :
                        o.assessment === "acceptable" ? "border-yellow-500/30 bg-yellow-500/10" :
                        "border-green-500/30 bg-green-500/10"
                      }`}>
                        <span className="font-medium">{o.parameter}</span>: {o.value} {o.industryStandard && `(standard: ${o.industryStandard})`}
                        {o.note && <span className="text-muted-foreground"> — {o.note}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                {aiAnalysis.analysis?.refrigerantHealth && (
                  <div className="p-2 rounded-md bg-muted/30">
                    <p className="font-medium mb-0.5">Refrigerant</p>
                    <p className="text-muted-foreground">{aiAnalysis.analysis.refrigerantHealth}</p>
                  </div>
                )}
                {aiAnalysis.analysis?.airflowHealth && (
                  <div className="p-2 rounded-md bg-muted/30">
                    <p className="font-medium mb-0.5">Airflow</p>
                    <p className="text-muted-foreground">{aiAnalysis.analysis.airflowHealth}</p>
                  </div>
                )}
                {aiAnalysis.analysis?.electricalHealth && (
                  <div className="p-2 rounded-md bg-muted/30">
                    <p className="font-medium mb-0.5">Electrical</p>
                    <p className="text-muted-foreground">{aiAnalysis.analysis.electricalHealth}</p>
                  </div>
                )}
              </div>

              {aiAnalysis.analysis?.recommendations && aiAnalysis.analysis.recommendations.length > 0 && (
                <div>
                  <p className="text-xs font-medium mb-1">Recommendations</p>
                  <ul className="text-xs space-y-1 text-muted-foreground">
                    {aiAnalysis.analysis.recommendations.map((r: string, i: number) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="text-primary mt-0.5">•</span>
                        {r}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {aiAnalysis.analysis?.nextService && (
                <p className="text-xs text-muted-foreground"><span className="font-medium">Next Service:</span> {aiAnalysis.analysis.nextService}</p>
              )}

              {!aiAnalysis.hasBaseline && aiAnalysis.analysis?.shouldSaveAsBaseline && (
                <div className="flex items-center gap-2 p-2 rounded-md border border-primary/30 bg-primary/5">
                  <Sparkles className="w-4 h-4 text-primary shrink-0" />
                  <p className="text-xs flex-1">{aiAnalysis.analysis.baselineReason}</p>
                  <Button size="sm" variant="outline" onClick={() => handleSaveBaseline("commissioning")} disabled={baselineSaving} data-testid="button-ai-save-baseline">
                    <Bookmark className="w-3 h-3 mr-1" />
                    Save Baseline
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {session.customerName && (
          <Card>
            <CardContent className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground font-medium">Customer</p>
                  <p className="font-medium mt-0.5">{session.customerName}</p>
                </div>
                {session.customerAddress && (
                  <div>
                    <p className="text-xs text-muted-foreground font-medium">Address</p>
                    <p className="font-medium mt-0.5">{session.customerAddress}</p>
                  </div>
                )}
                {session.technicianName && (
                  <div>
                    <p className="text-xs text-muted-foreground font-medium">Technician</p>
                    <p className="font-medium mt-0.5">{session.technicianName}</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        <Tabs defaultValue="readings">
          <div className="overflow-x-auto -mx-1 px-1 scrollbar-hide">
            <TabsList data-testid="tabs-session" className="w-max min-w-full">
              <TabsTrigger value="readings" data-testid="tab-readings" className="text-xs px-2.5">Readings ({readings?.length || 0})</TabsTrigger>
              <TabsTrigger value="diagnostics" data-testid="tab-diagnostics" className="text-xs px-2.5">Diagnostics ({diagnostics?.length || 0})</TabsTrigger>
              <TabsTrigger value="performance" data-testid="tab-performance" className="text-xs px-2.5">Performance</TabsTrigger>
              {hasAirflow && <TabsTrigger value="airflow" data-testid="tab-airflow" className="text-xs px-2.5">
                <Wind className="w-3 h-3 mr-1" />
                Airflow ({airflowData?.length || 0})
              </TabsTrigger>}
              {sessionImages && sessionImages.length > 0 && (
                <TabsTrigger value="images" data-testid="tab-images" className="text-xs px-2.5">
                  <Camera className="w-3 h-3 mr-1" />
                  Images ({sessionImages.length})
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          <TabsContent value="readings" className="mt-4 space-y-4">
            {loadingReadings ? (
              <Skeleton className="h-48 w-full" />
            ) : latestReading ? (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {hasRefrigeration && <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <Gauge className="w-4 h-4 text-primary" />
                        Outdoor Measurements
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pb-4">
                      <div className="flex flex-wrap gap-4 justify-center">
                        <GaugeDisplay
                          value={latestReading.lowPressure}
                          unit="PSIG"
                          label="Low Pressure"
                          status={latestReading.superheat != null && latestReading.superheat < 5 ? "fail" : "info"}
                          size="sm"
                        />
                        <GaugeDisplay
                          value={latestReading.highPressure}
                          unit="PSIG"
                          label="High Pressure"
                          size="sm"
                        />
                        <GaugeDisplay
                          value={latestReading.suctionLineTemp}
                          unit="°F"
                          label="Suction Line"
                          size="sm"
                        />
                        <GaugeDisplay
                          value={latestReading.liquidLineTemp}
                          unit="°F"
                          label="Liquid Line"
                          size="sm"
                        />
                        <GaugeDisplay
                          value={latestReading.outdoorAirTemp}
                          unit="°F"
                          label="Outdoor Air"
                          size="sm"
                        />
                      </div>
                      <Separator className="my-3" />
                      <div className="flex flex-wrap gap-4 justify-center">
                        <GaugeDisplay
                          value={latestReading.superheat}
                          unit="°F"
                          label="Superheat"
                          status={
                            latestReading.superheat != null
                              ? latestReading.superheat < 5 || latestReading.superheat > 20 ? "fail"
                              : latestReading.superheat < 8 || latestReading.superheat > 15 ? "warning"
                              : "pass"
                              : "info"
                          }
                        />
                        <GaugeDisplay
                          value={latestReading.subcooling}
                          unit="°F"
                          label="Subcooling"
                          status={
                            latestReading.subcooling != null
                              ? latestReading.subcooling < 3 || latestReading.subcooling > 18 ? "fail"
                              : latestReading.subcooling < 5 || latestReading.subcooling > 14 ? "warning"
                              : "pass"
                              : "info"
                          }
                        />
                        <GaugeDisplay
                          value={latestReading.compressionRatio}
                          unit=":1"
                          label="Compression Ratio"
                          status={
                            latestReading.compressionRatio != null
                              ? latestReading.compressionRatio > 4 ? "fail"
                              : latestReading.compressionRatio > 3.5 ? "warning"
                              : "pass"
                              : "info"
                          }
                        />
                      </div>
                    </CardContent>
                  </Card>}

                  {(hasTemperature || hasStaticPressure) && (() => {
                    const r = latestReading;
                    const hasReturnPsych = r.returnTemp != null && r.returnRh != null && r.returnRh > 0;
                    const hasSupplyPsych = r.supplyTemp != null && r.supplyRh != null && r.supplyRh! > 0;
                    const rWB = hasReturnPsych ? calcWetBulb(r.returnTemp!, r.returnRh!) : null;
                    const rDP = hasReturnPsych ? calcDewPoint(r.returnTemp!, r.returnRh!) : null;
                    const rEnt = hasReturnPsych ? calcEnthalpy(r.returnTemp!, r.returnRh!) : null;
                    const rHR_raw = hasReturnPsych ? calcHumidityRatio(r.returnTemp!, r.returnRh!) : null;
                    const rGrains = rHR_raw != null ? Math.round(rHR_raw * 7000 * 10) / 10 : null;
                    const rHR_gkg = rHR_raw != null ? Math.round(rHR_raw * 1000 * 100) / 100 : null;
                    const rSV = hasReturnPsych ? calcSpecificVolume(r.returnTemp!, r.returnRh!) : null;
                    const sWB = hasSupplyPsych ? calcWetBulb(r.supplyTemp!, r.supplyRh!) : null;
                    const sDP = hasSupplyPsych ? calcDewPoint(r.supplyTemp!, r.supplyRh!) : null;
                    const sEnt = hasSupplyPsych ? calcEnthalpy(r.supplyTemp!, r.supplyRh!) : null;
                    const sHR_raw = hasSupplyPsych ? calcHumidityRatio(r.supplyTemp!, r.supplyRh!) : null;
                    const sGrains = sHR_raw != null ? Math.round(sHR_raw * 7000 * 10) / 10 : null;
                    const sHR_gkg = sHR_raw != null ? Math.round(sHR_raw * 1000 * 100) / 100 : null;
                    const sSV = hasSupplyPsych ? calcSpecificVolume(r.supplyTemp!, r.supplyRh!) : null;
                    const tempSplit = (r.returnTemp != null && r.supplyTemp != null) ? Math.round((r.returnTemp - r.supplyTemp) * 10) / 10 : null;
                    const enthDiff = (rEnt != null && sEnt != null) ? Math.round((rEnt - sEnt) * 10) / 10 : null;
                    const grainsRemoved = (rGrains != null && sGrains != null) ? Math.round((rGrains - sGrains) * 10) / 10 : null;

                    const airflow = r.airflowEstimated ?? (session.nominalTonnage ? session.nominalTonnage * 400 : null);
                    const sensibleBtu = (airflow != null && r.returnTemp != null && r.supplyTemp != null) ? Math.round(1.08 * airflow * (r.returnTemp - r.supplyTemp)) : null;
                    const totalBtu = (airflow != null && rEnt != null && sEnt != null) ? Math.round(4.5 * airflow * (rEnt - sEnt)) : null;
                    const latentBtu = (totalBtu != null && sensibleBtu != null) ? totalBtu - sensibleBtu : null;
                    const shr = (sensibleBtu != null && totalBtu != null && totalBtu !== 0) ? Math.round((sensibleBtu / totalBtu) * 100) / 100 : null;

                    const hasNoGauges = r.lowPressure == null && r.highPressure == null;
                    const refrigerant = session.refrigerantType || "R-410A";
                    let estEvapTemp: number | null = null;
                    let estCondTemp: number | null = null;
                    let estLowP: number | null = null;
                    let estHighP: number | null = null;
                    let estSH: number | null = null;
                    let estSC: number | null = null;
                    if (hasNoGauges) {
                      if (sDP != null) estEvapTemp = Math.round((sDP - 2) * 10) / 10;
                      else if (r.supplyTemp != null) estEvapTemp = Math.round((r.supplyTemp - 35) * 10) / 10;
                      if (r.outdoorAirTemp != null) estCondTemp = Math.round((r.outdoorAirTemp + 18) * 10) / 10;
                      if (estEvapTemp != null) estLowP = getSatPressure(estEvapTemp, refrigerant);
                      if (estCondTemp != null) estHighP = getSatPressure(estCondTemp, refrigerant);
                      if (estEvapTemp != null && r.suctionLineTemp != null) estSH = Math.round((r.suctionLineTemp - estEvapTemp) * 10) / 10;
                      if (estCondTemp != null && r.liquidLineTemp != null) estSC = Math.round((estCondTemp - r.liquidLineTemp) * 10) / 10;
                    }

                    const dataRow = (label: string, value: string | null | undefined, unit?: string, estimated?: boolean) => (
                      <div className="flex justify-between items-center py-0.5" data-testid={`row-${label.toLowerCase().replace(/\s/g, "-")}`}>
                        <span className="text-[11px] text-muted-foreground">{label}</span>
                        <span className={`text-[11px] font-mono font-semibold ${estimated ? "text-amber-600 dark:text-amber-400" : ""}`}>
                          {value != null ? `${estimated ? "~" : ""}${value}${unit ? ` ${unit}` : ""}` : `-- ${unit || ""}`}
                        </span>
                      </div>
                    );

                    return (
                    <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <Thermometer className="w-4 h-4 text-primary" />
                        Air-Side Measurements & Psychrometrics
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pb-4 space-y-3">
                      <div className="rounded-md border p-3 space-y-0.5" data-testid="psych-return-air">
                        <p className="text-xs font-bold uppercase tracking-wide mb-1">Return Air</p>
                        {dataRow("Temperature", r.returnTemp?.toFixed(1), "°F")}
                        {dataRow("Relative Humidity", r.returnRh?.toFixed(1), "%")}
                        {dataRow("Wet Bulb", rWB?.toFixed(1), "°F")}
                        {dataRow("Dew Point", rDP?.toFixed(1), "°F")}
                        {dataRow("Enthalpy", rEnt?.toFixed(1), "Btu/lb")}
                        {dataRow("Grains of Moisture", rGrains?.toFixed(1), "gr/lb")}
                        {dataRow("Humidity Ratio", rHR_gkg?.toFixed(2), "g/kg")}
                        {dataRow("Specific Volume", rSV?.toFixed(2), "ft³/lb")}
                      </div>

                      <div className="rounded-md border p-3 space-y-0.5" data-testid="psych-supply-air">
                        <p className="text-xs font-bold uppercase tracking-wide mb-1">Supply Air</p>
                        {dataRow("Temperature", r.supplyTemp?.toFixed(1), "°F")}
                        {dataRow("Relative Humidity", r.supplyRh?.toFixed(1), "%")}
                        {dataRow("Wet Bulb", sWB?.toFixed(1), "°F")}
                        {dataRow("Dew Point", sDP?.toFixed(1), "°F")}
                        {dataRow("Enthalpy", sEnt?.toFixed(1), "Btu/lb")}
                        {dataRow("Grains of Moisture", sGrains?.toFixed(1), "gr/lb")}
                        {dataRow("Humidity Ratio", sHR_gkg?.toFixed(2), "g/kg")}
                        {dataRow("Specific Volume", sSV?.toFixed(2), "ft³/lb")}
                      </div>

                      <div className="rounded-md border p-3 space-y-0.5" data-testid="psych-performance">
                        <p className="text-xs font-bold uppercase tracking-wide mb-1">Performance & Capacity</p>
                        {dataRow("Temperature Split", tempSplit?.toFixed(1), "°F")}
                        {dataRow("Enthalpy Difference", enthDiff?.toFixed(1), "Btu/lb")}
                        {dataRow("Grains Removed", grainsRemoved?.toFixed(1), "gr/lb")}
                        {dataRow("Sensible Capacity", sensibleBtu != null ? sensibleBtu.toLocaleString() : null, "Btu/h")}
                        {dataRow("Latent Capacity", latentBtu != null ? latentBtu.toLocaleString() : null, "Btu/h")}
                        {dataRow("Total Capacity", totalBtu != null ? totalBtu.toLocaleString() : null, "Btu/h")}
                        {dataRow("Sensible Heat Ratio", shr?.toFixed(2), "")}
                        {dataRow("Airflow (Est.)", airflow != null ? Math.round(airflow).toLocaleString() : null, "SCFM")}
                        {dataRow("Total Ext. Static", r.totalExternalStaticPressure?.toFixed(2), "inH₂O")}
                      </div>

                      {hasNoGauges && (estEvapTemp != null || estCondTemp != null) && (
                        <div className="rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-0.5" data-testid="psych-estimates">
                          <p className="text-xs font-bold uppercase tracking-wide mb-1 text-amber-700 dark:text-amber-300">Assumptive Diagnostics (No Gauges)</p>
                          <p className="text-[9px] text-amber-600 dark:text-amber-400 mb-1">Estimated from psychrometrics & line temps — verify with gauges</p>
                          {dataRow("Est. Evaporator Temp", estEvapTemp?.toFixed(1), "°F", true)}
                          {dataRow("Est. Suction Pressure", estLowP?.toFixed(1), "PSIG", true)}
                          {estSH != null && dataRow("Est. Superheat", estSH.toFixed(1), "°F", true)}
                          {dataRow("Est. Condensing Temp", estCondTemp?.toFixed(1), "°F", true)}
                          {dataRow("Est. Head Pressure", estHighP?.toFixed(1), "PSIG", true)}
                          {estSC != null && dataRow("Est. Subcooling", estSC.toFixed(1), "°F", true)}
                        </div>
                      )}

                      {(r.supplyStaticPressure != null || r.returnStaticPressure != null) && (
                        <>
                          <Separator />
                          <div className="flex flex-wrap gap-4 justify-center">
                            <GaugeDisplay value={r.supplyStaticPressure} unit="inH₂O" label="Supply Static" size="sm" />
                            <GaugeDisplay value={r.returnStaticPressure} unit="inH₂O" label="Return Static" size="sm" />
                            <GaugeDisplay
                              value={r.totalExternalStaticPressure}
                              unit="inH₂O"
                              label="Total Static"
                              size="sm"
                              status={r.totalExternalStaticPressure != null ? (r.totalExternalStaticPressure > 0.8 ? "fail" : r.totalExternalStaticPressure > 0.5 ? "warning" : "pass") : "info"}
                            />
                          </div>
                        </>
                      )}
                    </CardContent>
                  </Card>);
                  })()}
                </div>

                {hasElectrical && (latestReading.condenserVoltage != null || latestReading.ahuVoltage != null) && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <Zap className="w-4 h-4 text-primary" />
                        Electrical Measurements
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pb-4">
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                        <div>
                          <p className="text-xs text-muted-foreground">Condenser Voltage</p>
                          <p className="font-semibold">{latestReading.condenserVoltage ?? "--"} V</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Condenser Amps</p>
                          <p className="font-semibold">{latestReading.condenserAmperage ?? "--"} A</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">{session?.indoorUnitType?.includes("Furnace") ? "Furnace" : "AHU"} Voltage</p>
                          <p className="font-semibold">{latestReading.ahuVoltage ?? "--"} V</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">{session?.indoorUnitType?.includes("Furnace") ? "Furnace" : "AHU"} Amps</p>
                          <p className="font-semibold">{latestReading.ahuAmperage ?? "--"} A</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {(latestReading.weatherTemp != null || latestReading.atmosphericPressure != null) && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <Cloud className="w-4 h-4 text-primary" />
                        Weather & Environment
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pb-4">
                      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 text-sm">
                        <div>
                          <p className="text-xs text-muted-foreground">Atmospheric Pressure</p>
                          <p className="font-semibold">{latestReading.atmosphericPressure ?? "--"} PSIA</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Elevation</p>
                          <p className="font-semibold">{latestReading.elevation ?? "--"} ft</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Temperature</p>
                          <p className="font-semibold">{latestReading.weatherTemp ?? "--"} °F</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Humidity</p>
                          <p className="font-semibold">{latestReading.weatherHumidity ?? "--"} %</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Dew Point</p>
                          <p className="font-semibold">{latestReading.dewPoint ?? "--"} °F</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {readings && readings.length >= 1 && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <TrendingUp className="w-4 h-4" />
                        Reading History ({readings.length} {readings.length === 1 ? "reading" : "readings"})
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pb-4">
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b text-muted-foreground">
                              <th className="text-left py-2 pr-3">Date & Time</th>
                              <th className="text-right py-2 px-2">Low P</th>
                              <th className="text-right py-2 px-2">High P</th>
                              <th className="text-right py-2 px-2">SH</th>
                              <th className="text-right py-2 px-2">SC</th>
                              <th className="text-right py-2 px-2">Supply</th>
                              <th className="text-right py-2 px-2">Return</th>
                              <th className="text-right py-2 px-2">Split</th>
                              <th className="text-right py-2 px-2">RH%</th>
                            </tr>
                          </thead>
                          <tbody>
                            {readings.map((r, idx) => {
                              const dt = new Date(r.timestamp);
                              const dateLabel = dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
                              const timeLabel = dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
                              return (
                                <tr key={r.id} className="border-b border-border/50" data-testid={`reading-row-${idx}`}>
                                  <td className="py-2 pr-3 whitespace-nowrap">
                                    <div className="font-medium">{dateLabel}</div>
                                    <div className="text-muted-foreground">{timeLabel}</div>
                                  </td>
                                  <td className="text-right py-2 px-2 tabular-nums">{r.lowPressure ?? "--"}</td>
                                  <td className="text-right py-2 px-2 tabular-nums">{r.highPressure ?? "--"}</td>
                                  <td className="text-right py-2 px-2 tabular-nums">{r.superheat ?? "--"}</td>
                                  <td className="text-right py-2 px-2 tabular-nums">{r.subcooling ?? "--"}</td>
                                  <td className="text-right py-2 px-2 tabular-nums">{r.supplyTemp ?? "--"}</td>
                                  <td className="text-right py-2 px-2 tabular-nums">{r.returnTemp ?? "--"}</td>
                                  <td className="text-right py-2 px-2 tabular-nums">
                                    {r.returnTemp != null && r.supplyTemp != null
                                      ? (r.returnTemp - r.supplyTemp).toFixed(1)
                                      : "--"}
                                  </td>
                                  <td className="text-right py-2 px-2 tabular-nums">{r.returnRh ?? "--"}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </>
            ) : (
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-12">
                  <Gauge className="w-10 h-10 text-muted-foreground/30 mb-3" />
                  <p className="text-muted-foreground">No readings recorded yet</p>
                  <Link href={`/readings?session=${id}`}>
                    <Button className="mt-3" data-testid="button-add-first-reading">
                      <Plus className="w-4 h-4 mr-2" />
                      Add First Reading
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="diagnostics" className="mt-4 space-y-3">
            {diagnostics && diagnostics.length > 0 ? (
              diagnostics.map((diag) => {
                const diagAsCheck = {
                  category: diag.category,
                  parameter: diag.parameter,
                  value: diag.value != null ? Number(diag.value) : null,
                  unit: diag.unit || "",
                  status: diag.status as "pass" | "warning" | "fail" | "info",
                  targetMin: diag.targetMin != null ? Number(diag.targetMin) : null,
                  targetMax: diag.targetMax != null ? Number(diag.targetMax) : null,
                  message: diag.message || "",
                  severity: (diag.status === "fail" ? "critical" : diag.status === "warning" ? "warning" : "info") as "critical" | "warning" | "info",
                };
                const allChecks = diagnostics.map((d) => ({
                  category: d.category,
                  parameter: d.parameter,
                  value: d.value != null ? Number(d.value) : null,
                  unit: d.unit || "",
                  status: d.status as "pass" | "warning" | "fail" | "info",
                  targetMin: d.targetMin != null ? Number(d.targetMin) : null,
                  targetMax: d.targetMax != null ? Number(d.targetMax) : null,
                  message: d.message || "",
                  severity: (d.status === "fail" ? "critical" : d.status === "warning" ? "warning" : "info") as "critical" | "warning" | "info",
                }));
                const causes = getPotentialCauses(diagAsCheck, allChecks);
                const isFail = diag.status === "fail";
                const isWarn = diag.status === "warning";
                const hasIssue = isFail || isWarn;

                return (
                  <Card
                    key={diag.id}
                    data-testid={`card-diag-${diag.id}`}
                    className={hasIssue ? (isFail ? "border-red-200 dark:border-red-800/40" : "border-amber-200 dark:border-amber-800/40") : ""}
                  >
                    <CardContent className={`p-4 ${hasIssue ? (isFail ? "bg-red-50/50 dark:bg-red-900/5" : "bg-amber-50/50 dark:bg-amber-900/5") : ""}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-semibold">{diag.parameter}</p>
                            <StatusBadge status={diag.status as any} size="sm" />
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">{diag.category}</p>
                          {diag.message && (
                            <p className="text-sm mt-2 text-muted-foreground">{diag.message}</p>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          {diag.value != null && (
                            <p className="text-lg font-bold tabular-nums">
                              {diag.value} <span className="text-xs text-muted-foreground">{diag.unit}</span>
                            </p>
                          )}
                          {(diag.targetMin != null || diag.targetMax != null) && (
                            <p className="text-[10px] text-muted-foreground">
                              Target: {diag.targetMin ?? "--"} - {diag.targetMax ?? "--"} {diag.unit}
                            </p>
                          )}
                        </div>
                      </div>
                      {causes.length > 0 && (
                        <div className={`mt-3 pt-3 border-t ${isFail ? "border-red-200 dark:border-red-800/40" : "border-amber-200 dark:border-amber-800/40"}`}>
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">Potential Causes</p>
                          <div className="space-y-2">
                            {causes.map((cause, ci) => (
                              <div key={ci} className="flex items-start gap-2" data-testid={`cause-${diag.id}-${ci}`}>
                                <span className={`shrink-0 flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold mt-0.5 ${isFail ? "bg-red-200 text-red-800 dark:bg-red-800/40 dark:text-red-300" : "bg-amber-200 text-amber-800 dark:bg-amber-800/40 dark:text-amber-300"}`}>{ci + 1}</span>
                                <div>
                                  <p className="text-xs font-medium">{cause.cause}</p>
                                  <p className="text-[11px] text-muted-foreground leading-relaxed">{cause.action}</p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })
            ) : (
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-12">
                  <TrendingUp className="w-10 h-10 text-muted-foreground/30 mb-3" />
                  <p className="text-muted-foreground">No diagnostics available</p>
                  <p className="text-sm text-muted-foreground/70 mt-1">Add readings to generate diagnostics</p>
                </CardContent>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="performance" className="mt-4">
            {performance ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Capacity Calculations</CardTitle>
                  </CardHeader>
                  <CardContent className="pb-4">
                    <div className="space-y-3 text-sm">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Nominal</span>
                        <span className="font-semibold">
                          {performance.nominalCapacityTons} Tons / {performance.nominalCapacityBtu?.toLocaleString()} Btu/h
                        </span>
                      </div>
                      <Separator />
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Sensible Heat Ratio</span>
                        <span className="font-semibold">{performance.sensibleHeatRatio ?? "--"}</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Air-side Performance</CardTitle>
                  </CardHeader>
                  <CardContent className="pb-4">
                    <div className="space-y-3 text-sm">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Temp Split Target</span>
                        <span className="font-semibold">{performance.tempSplitTarget ?? "--"}°F</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Temp Split Actual</span>
                        <span className="font-semibold">{performance.tempSplitActual ?? "--"}°F</span>
                      </div>
                      <Separator />
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Filter Face Velocity</span>
                        <span className="font-semibold">{performance.filterFaceVelocity ?? "--"} FPM</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">System Efficiency</CardTitle>
                  </CardHeader>
                  <CardContent className="pb-4">
                    <div className="space-y-3 text-sm">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Total Power</span>
                        <span className="font-semibold">{performance.totalPower ?? "--"} W</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">EER</span>
                        <span className="font-semibold">{performance.eer ?? "--"}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">~SEER</span>
                        <span className="font-semibold">{performance.approxSeer ?? "--"}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Fan Efficacy</span>
                        <span className="font-semibold">{performance.fanEfficacy ?? "--"}</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            ) : (
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-12">
                  <TrendingUp className="w-10 h-10 text-muted-foreground/30 mb-3" />
                  <p className="text-muted-foreground">No performance data available</p>
                  <p className="text-sm text-muted-foreground/70 mt-1">Add readings to calculate performance</p>
                </CardContent>
              </Card>
            )}
          </TabsContent>

          {hasAirflow && <TabsContent value="airflow" className="mt-4 space-y-4">
            {totalCfm > 0 && (
              <Card className="border-primary/20 bg-primary/5">
                <CardContent className="py-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Wind className="w-5 h-5 text-primary" />
                      <span className="font-semibold text-lg" data-testid="text-total-cfm">Total CFM: {Math.round(totalCfm)}</span>
                    </div>
                    <Badge variant="outline" data-testid="text-duct-count">{airflowData?.length || 0} register{(airflowData?.length || 0) !== 1 ? "s" : ""}</Badge>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Plus className="w-4 h-4" /> Add Register / Duct Reading
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <label className="text-xs font-medium">Location</label>
                  <Input
                    placeholder="Master Bedroom, Kitchen, Hallway..."
                    value={afLocation}
                    onChange={(e) => setAfLocation(e.target.value)}
                    className="mt-1"
                    data-testid="input-airflow-location"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium mb-1 block">Duct Shape</label>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant={afShape === "round" ? "default" : "outline"}
                      onClick={() => setAfShape("round")}
                      data-testid="button-shape-round"
                    >
                      Round
                    </Button>
                    <Button
                      size="sm"
                      variant={afShape === "rectangular" ? "default" : "outline"}
                      onClick={() => setAfShape("rectangular")}
                      data-testid="button-shape-rectangular"
                    >
                      Rectangular
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-medium">{afShape === "round" ? "Diameter (inches)" : "Width (inches)"}</label>
                    <Input
                      type="number"
                      placeholder={afShape === "round" ? "6" : "12"}
                      value={afWidth}
                      onChange={(e) => setAfWidth(e.target.value)}
                      className="mt-1"
                      data-testid="input-airflow-width"
                    />
                  </div>
                  {afShape === "rectangular" && (
                    <div>
                      <label className="text-xs font-medium">Height (inches)</label>
                      <Input
                        type="number"
                        placeholder="8"
                        value={afHeight}
                        onChange={(e) => setAfHeight(e.target.value)}
                        className="mt-1"
                        data-testid="input-airflow-height"
                      />
                    </div>
                  )}
                  <div>
                    <label className="text-xs font-medium">Air Velocity (FPM)</label>
                    <Input
                      type="number"
                      placeholder="500"
                      value={afFpm}
                      onChange={(e) => setAfFpm(e.target.value)}
                      className="mt-1"
                      data-testid="input-airflow-fpm"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium">Temp °F (from Testo)</label>
                    <Input
                      type="number"
                      placeholder="55"
                      value={afTemp}
                      onChange={(e) => setAfTemp(e.target.value)}
                      className="mt-1"
                      data-testid="input-airflow-temp"
                    />
                  </div>
                </div>

                {calcPreviewCfm() !== null && (
                  <div className="text-sm font-medium text-primary bg-primary/5 rounded-lg p-2 text-center" data-testid="text-cfm-preview">
                    Calculated CFM: {calcPreviewCfm()} CFM
                  </div>
                )}

                <Button
                  className="w-full"
                  onClick={() => addAirflowMutation.mutate()}
                  disabled={!afLocation || !afFpm || !afWidth || addAirflowMutation.isPending}
                  data-testid="button-add-airflow"
                >
                  {addAirflowMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
                  Add Reading
                </Button>
              </CardContent>
            </Card>

            {airflowData && airflowData.length > 0 ? (
              <div className="space-y-2">
                {airflowData.map((r) => (
                  <Card key={r.id} data-testid={`card-airflow-${r.id}`}>
                    <CardContent className="py-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <MapPin className="w-4 h-4 text-primary" />
                          <span className="font-medium text-sm">{r.location}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-lg font-bold text-primary" data-testid={`text-cfm-${r.id}`}>{Math.round(r.cfm)} CFM</span>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="text-red-500 hover:text-red-600"
                            onClick={() => deleteAirflowMutation.mutate(r.id)}
                            data-testid={`button-delete-airflow-${r.id}`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-3 mt-2 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <RulerIcon className="w-3 h-3" />
                          {r.ductShape === "round" ? `${r.ductWidth}" round` : `${r.ductWidth}" × ${r.ductHeight}"`}
                        </span>
                        <span className="flex items-center gap-1">
                          <Wind className="w-3 h-3" /> {r.fpm} FPM
                        </span>
                        {r.tempF && (
                          <span className="flex items-center gap-1">
                            <Thermometer className="w-3 h-3" /> {r.tempF}°F
                          </span>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-12">
                  <Wind className="w-10 h-10 text-muted-foreground/30 mb-3" />
                  <p className="text-muted-foreground">No airflow readings yet</p>
                  <p className="text-sm text-muted-foreground/70 mt-1">Use the form above to measure each register</p>
                </CardContent>
              </Card>
            )}
          </TabsContent>}

          <TabsContent value="images" className="mt-4">
            {sessionImages && sessionImages.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {sessionImages.map((img) => (
                  <Card key={img.id}>
                    <CardContent className="p-3 space-y-2">
                      <img
                        src={`/api/images/${img.id}/data`}
                        alt={img.fileName}
                        className="w-full rounded-lg border object-contain max-h-64 bg-muted/30"
                        data-testid={`img-session-${img.id}`}
                      />
                      <div className="flex justify-between items-center">
                        <div className="text-[10px] text-muted-foreground truncate">
                          <p className="font-medium text-xs text-foreground">{img.fileName}</p>
                          <p>{new Date(img.createdAt).toLocaleString()}</p>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={async () => {
                            try {
                              await apiRequest("DELETE", `/api/images/${img.id}`);
                              queryClient.invalidateQueries({ queryKey: ["/api/sessions", id, "images"] });
                              toast({ title: "Image deleted" });
                            } catch (err: any) {
                              toast({ title: "Error", description: err.message, variant: "destructive" });
                            }
                          }}
                          data-testid={`button-delete-image-${img.id}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-12">
                  <Camera className="w-10 h-10 text-muted-foreground/30 mb-3" />
                  <p className="text-muted-foreground">No images attached</p>
                  <p className="text-sm text-muted-foreground/70 mt-1">Share thermal images from Testo Smart to attach them</p>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        </Tabs>
      </div>

      <Dialog open={showCompleteDialog} onOpenChange={setShowCompleteDialog}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-complete-no-customer">
          <DialogHeader>
            <DialogTitle>No Customer Linked</DialogTitle>
            <DialogDescription>
              This session is not linked to a customer. You can assign a customer now or complete it without one.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label htmlFor="complete-customer-select" className="text-sm font-medium">Assign Customer (optional)</Label>
            <Select value={completeDialogCustomerId} onValueChange={setCompleteDialogCustomerId}>
              <SelectTrigger id="complete-customer-select" data-testid="select-complete-customer">
                <SelectValue placeholder="Select a customer..." />
              </SelectTrigger>
              <SelectContent>
                {customers?.map(c => (
                  <SelectItem key={c.id} value={c.id} data-testid={`option-customer-${c.id}`}>
                    {c.name}{c.address ? ` — ${c.address}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setShowCompleteDialog(false)} data-testid="button-cancel-complete">
              Cancel
            </Button>
            <Button
              onClick={linkCustomerAndComplete}
              data-testid="button-confirm-complete"
            >
              {completeDialogCustomerId ? "Link & Complete" : "Complete Without Customer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-delete-session">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="w-5 h-5" />
              Delete Session?
            </DialogTitle>
            <DialogDescription>
              This will permanently delete this session and all associated readings, diagnostics, images, and reports. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setShowDeleteConfirm(false)} data-testid="button-cancel-delete">
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setShowDeleteConfirm(false);
                deleteSessionMutation.mutate();
              }}
              disabled={deleteSessionMutation.isPending}
              data-testid="button-confirm-delete"
            >
              <Trash2 className="w-4 h-4 mr-2" />
              {deleteSessionMutation.isPending ? "Deleting..." : "Delete Session"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showBaselinePrompt} onOpenChange={(open) => {
        if (!open) {
          setShowBaselinePrompt(false);
          if (pendingReportId) navigate(`/reports/${pendingReportId}`);
        }
      }}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-baseline-prompt">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bookmark className="w-5 h-5 text-primary" />
              Update Baseline?
            </DialogTitle>
            <DialogDescription>
              Your report has been generated. Would you like to save this session's readings as the new baseline? Future diagnostics will compare against this data.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            {sessionBaseline && (
              <p className="text-xs text-muted-foreground bg-muted p-2 rounded">
                This session is already the active baseline. You can skip this step.
              </p>
            )}
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => {
                setShowBaselinePrompt(false);
                if (pendingReportId) navigate(`/reports/${pendingReportId}`);
              }}
              data-testid="button-skip-baseline"
            >
              Skip
            </Button>
            <Button
              onClick={async () => {
                const ok = await handleSaveBaseline("commissioning");
                if (ok) {
                  setShowBaselinePrompt(false);
                  if (pendingReportId) navigate(`/reports/${pendingReportId}`);
                }
              }}
              disabled={baselineSaving}
              data-testid="button-confirm-baseline"
            >
              <Bookmark className="w-4 h-4 mr-2" />
              {baselineSaving ? "Saving..." : sessionBaseline ? "Update Baseline" : "Save as Baseline"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
