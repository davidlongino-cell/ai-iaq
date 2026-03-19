import { useQuery } from "@tanstack/react-query";
import { useParams, Link } from "wouter";
import { useGoBack } from "@/hooks/use-go-back";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { isCapacitorNative } from "@/lib/testo-ble";
import { resolveUrl } from "@/lib/queryClient";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  Download,
  Share2,
  FileText,
  Pencil,
  Thermometer,
  Gauge,
  Wind,
  Zap,
  Cloud,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Camera,
  Clipboard,
  Loader2,
  Search,
  Briefcase,
} from "lucide-react";
import { useState, useEffect } from "react";
import type { Report, TestSession } from "@shared/schema";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { FadeIn, UpdateDot } from "@/components/ui-enhancements";

interface SessionImage {
  id: string;
  sessionId: string;
  fileName: string;
  fileType: string;
  source: string;
  label: string | null;
  createdAt: string;
}

export default function ReportDetail() {
  const { id } = useParams<{ id: string }>();
  const goBack = useGoBack("/reports");

  const { data: report, isLoading } = useQuery<Report>({
    queryKey: ["/api/reports", id],
  });

  const { data: session } = useQuery<TestSession>({
    queryKey: ["/api/sessions", report?.sessionId],
    enabled: !!report?.sessionId,
  });

  const { data: sessionImages } = useQuery<SessionImage[]>({
    queryKey: ["/api/sessions", report?.sessionId, "images"],
    enabled: !!report?.sessionId,
  });

  const { data: sessionBaseline } = useQuery<any>({
    queryKey: ["/api/commissioning/session", report?.sessionId],
    enabled: !!report?.sessionId,
  });

  const { toast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const [showJobberDialog, setShowJobberDialog] = useState(false);
  const [jobberSearch, setJobberSearch] = useState("");
  const [jobberJobs, setJobberJobs] = useState<any[]>([]);
  const [jobberSearching, setJobberSearching] = useState(false);
  const [selectedJob, setSelectedJob] = useState<any>(null);
  const [jobberSending, setJobberSending] = useState(false);
  const [jobberConnected, setJobberConnected] = useState<boolean | null>(null);

  useEffect(() => {
    fetch(resolveUrl("/api/jobber/status"))
      .then(r => r.json())
      .then(d => setJobberConnected(d.connected))
      .catch(() => setJobberConnected(false));
  }, []);

  const searchJobber = async () => {
    if (!jobberSearch.trim()) return;
    setJobberSearching(true);
    try {
      const resp = await fetch(resolveUrl(`/api/jobber/jobs/search?q=${encodeURIComponent(jobberSearch.trim())}`));
      if (!resp.ok) throw new Error(await resp.text());
      const data = await resp.json();
      setJobberJobs(data);
      if (data.length === 0) {
        toast({ title: "No jobs found", description: `No Jobber jobs matching "${jobberSearch}"` });
      }
    } catch (err: any) {
      toast({ title: "Search failed", description: err.message, variant: "destructive" });
    } finally {
      setJobberSearching(false);
    }
  };

  const sendToJobber = async () => {
    if (!selectedJob || !report) return;
    setJobberSending(true);
    try {
      const diagnosticData = (report.diagnosticData as any[]) || [];
      const readingsSummary = (report.readingsSummary as any) || {};

      let noteBody = `📋 AI IAQ Diagnostic Report\n`;
      noteBody += `📅 ${new Date(report.createdAt).toLocaleString()}\n`;
      noteBody += `🔧 Status: ${(report.overallStatus || "").toUpperCase()}\n\n`;

      if (session) {
        noteBody += `System: ${session.systemType || "N/A"}\n`;
        noteBody += `Refrigerant: ${session.refrigerantType || "N/A"}\n`;
        if (session.nominalTonnage) noteBody += `Tonnage: ${session.nominalTonnage} Ton\n`;
        noteBody += `\n`;
      }

      if (readingsSummary.lowPressure != null || readingsSummary.highPressure != null) {
        noteBody += `── Measurements ──\n`;
        if (readingsSummary.lowPressure != null) noteBody += `Low PSI: ${readingsSummary.lowPressure}\n`;
        if (readingsSummary.highPressure != null) noteBody += `High PSI: ${readingsSummary.highPressure}\n`;
        if (readingsSummary.superheat != null) noteBody += `Superheat: ${readingsSummary.superheat}°F\n`;
        if (readingsSummary.subcooling != null) noteBody += `Subcooling: ${readingsSummary.subcooling}°F\n`;
        if (readingsSummary.returnAirTemp != null) noteBody += `Return Air: ${readingsSummary.returnAirTemp}°F\n`;
        if (readingsSummary.supplyAirTemp != null) noteBody += `Supply Air: ${readingsSummary.supplyAirTemp}°F\n`;
        noteBody += `\n`;
      }

      const issues = diagnosticData.filter((d: any) => d.status === "fail" || d.status === "warning");
      if (issues.length > 0) {
        noteBody += `── Issues Found ──\n`;
        issues.forEach((d: any) => {
          noteBody += `${d.status === "fail" ? "❌" : "⚠️"} ${d.parameter}: ${d.value}${d.unit || ""} (${d.status})\n`;
        });
        noteBody += `\n`;
      }

      const recs = (report.recommendations as string[]) || [];
      if (recs.length > 0) {
        noteBody += `── Recommendations ──\n`;
        recs.forEach((r: string) => {
          noteBody += `• ${r}\n`;
        });
        noteBody += `\n`;
      }

      noteBody += `PDF report attached.`;

      await apiRequest("POST", `/api/jobber/jobs/${selectedJob.id}/note`, {
        message: noteBody,
        reportId: id,
      });

      toast({
        title: "Sent to Jobber!",
        description: `Report attached to Job #${selectedJob.jobNumber}`,
      });
      setShowJobberDialog(false);
      setSelectedJob(null);
      setJobberJobs([]);
      setJobberSearch("");
    } catch (err: any) {
      toast({ title: "Failed to send", description: err.message, variant: "destructive" });
    } finally {
      setJobberSending(false);
    }
  };

  const handleSharePdf = async () => {
    setShowJobberDialog(true);
    if (session?.jobberJobNumber) {
      setJobberSearch(session.jobberJobNumber);
      setJobberSearching(true);
      try {
        const resp = await fetch(resolveUrl(`/api/jobber/jobs/search?q=${encodeURIComponent(session.jobberJobNumber)}`));
        if (!resp.ok) throw new Error(await resp.text());
        const data = await resp.json();
        setJobberJobs(data);
        if (data.length === 1) {
          setSelectedJob(data[0]);
        }
      } catch (err: any) {
        console.error("Auto-search failed:", err);
      } finally {
        setJobberSearching(false);
      }
    }
  };

  const handleDownloadPdf = async () => {
    if (!report) return;
    setDownloading(true);
    try {
      const pdfUrl = resolveUrl(`/api/reports/${report.id}/pdf`);
      const fileName = `HVAC_Pro_Report_${new Date(report.createdAt).toISOString().slice(0, 10)}.pdf`;

      if (isCapacitorNative()) {
        const response = await fetch(pdfUrl);
        if (!response.ok) throw new Error("Failed to generate PDF");
        const blob = await response.blob();
        const file = new File([blob], fileName, { type: "application/pdf" });

        if (navigator.share && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: fileName });
        } else {
          const url = URL.createObjectURL(blob);
          window.open(url, "_blank");
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
      } else {
        const response = await fetch(pdfUrl);
        if (!response.ok) throw new Error("Failed to generate PDF");
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      console.error("PDF download failed:", e);
    } finally {
      setDownloading(false);
    }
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

  const diagnosticData = (report.diagnosticData as any[]) || [];
  const readingsSummary = (report.readingsSummary as any) || {};
  const recommendations = (report.recommendations as string[]) || [];
  const performanceCalcs = (report.performanceCalcs as any) || {};

  const categoryOrder = ["Refrigerant Charge", "Compressor", "Air Distribution", "Electrical System", "Psychrometric Estimates", "Air Performance", "Psychrometrics", "Air Quality", "Line Temps", "Environment"];
  const groupedDiagnostics: Record<string, any[]> = {};
  for (const d of diagnosticData) {
    if (!groupedDiagnostics[d.category]) groupedDiagnostics[d.category] = [];
    groupedDiagnostics[d.category].push(d);
  }

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-5xl mx-auto space-y-6 print:p-0">
        <div className="flex items-center justify-between gap-4 flex-wrap print:hidden">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={goBack} data-testid="button-back">
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight" data-testid="text-report-title">
                {report.title}
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Generated {new Date(report.createdAt).toLocaleString()}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={report.overallStatus as any} />
            {sessionBaseline && (
              <Badge className="bg-green-500/20 text-green-700 dark:text-green-400 border-green-500/30" data-testid="badge-report-baseline">
                <CheckCircle className="w-3 h-3 mr-1" />
                Baseline Report
              </Badge>
            )}
            <Link href={`/reports/${report.id}/edit`}>
              <Button variant="outline" size="sm" data-testid="button-edit-report">
                <Pencil className="w-4 h-4 mr-1" />
                Edit
              </Button>
            </Link>
            <Button variant="outline" size="sm" onClick={handleDownloadPdf} disabled={downloading} data-testid="button-download-pdf">
              {isCapacitorNative() ? <Share2 className="w-4 h-4 mr-1" /> : <Download className="w-4 h-4 mr-1" />}
              {downloading ? "Generating..." : isCapacitorNative() ? "Share PDF" : "Download PDF"}
            </Button>
            {jobberConnected && (
              <Button variant="outline" size="sm" onClick={handleSharePdf} data-testid="button-send-jobber">
                <Briefcase className="w-4 h-4 mr-1" />
                Send to Jobber
              </Button>
            )}
          </div>
        </div>

        <div className="print:block">
          <div className="hidden print:flex print:items-center print:justify-between print:mb-6 print:border-b print:pb-4">
            <div className="flex items-center gap-3">
              <Thermometer className="w-8 h-8" />
              <div>
                <h1 className="text-xl font-bold">HVAC Pro Diagnostic Report</h1>
                <p className="text-sm text-gray-600">A/C System Test {new Date(report.createdAt).toLocaleString()}</p>
              </div>
            </div>
          </div>

          {session && (
            <Card className="print:border print:shadow-none">
              <CardContent className="p-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-2 text-sm">
                  {session.customerName && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Customer:</span>
                      <span className="font-medium">{session.customerName}</span>
                    </div>
                  )}
                  {session.customerAddress && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Address:</span>
                      <span className="font-medium">{session.customerAddress}</span>
                    </div>
                  )}
                  {session.technicianName && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Technician:</span>
                      <span className="font-medium">{session.technicianName}</span>
                    </div>
                  )}
                  {session.equipmentInfo && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Equipment:</span>
                      <span className="font-medium">{session.equipmentInfo}</span>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {session && (session.outdoorUnitMake || session.indoorUnitMake) && (
            <Card className="mt-4 print:border print:shadow-none">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Clipboard className="w-4 h-4 text-primary print:text-black" />
                  Equipment Information
                </CardTitle>
              </CardHeader>
              <CardContent className="pb-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {session.outdoorUnitMake && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Outdoor Unit</p>
                      <div className="space-y-1.5 text-sm">
                        <DataRow label="Manufacturer" value={session.outdoorUnitMake} />
                        {session.outdoorUnitModel && <DataRow label="Model" value={session.outdoorUnitModel} />}
                        {session.outdoorUnitSerial && <DataRow label="Serial" value={session.outdoorUnitSerial} />}
                        {session.outdoorUnitSpecs && typeof session.outdoorUnitSpecs === "object" && (() => {
                          const s = session.outdoorUnitSpecs as any;
                          return (
                            <>
                              {s.refrigerantType && <DataRow label="Refrigerant" value={s.refrigerantType} />}
                              {s.tonnage && <DataRow label="Tonnage" value={`${s.tonnage} Ton`} />}
                              {s.seerRating && <DataRow label="SEER" value={s.seerRating} />}
                              {s.voltage && <DataRow label="Voltage" value={s.voltage} />}
                              {s.minCircuitAmpacity && <DataRow label="MCA" value={`${s.minCircuitAmpacity}A`} />}
                              {s.maxFuseSize && <DataRow label="Max Fuse/MOCP" value={`${s.maxFuseSize}A`} />}
                              {s.rla && <DataRow label="RLA" value={`${s.rla}A`} />}
                              {s.lra && <DataRow label="LRA" value={`${s.lra}A`} />}
                              {s.yearManufactured && <DataRow label="Year" value={s.yearManufactured} />}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                  {session.indoorUnitMake && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Indoor Unit</p>
                      <div className="space-y-1.5 text-sm">
                        <DataRow label="Manufacturer" value={session.indoorUnitMake} />
                        {session.indoorUnitModel && <DataRow label="Model" value={session.indoorUnitModel} />}
                        {session.indoorUnitSerial && <DataRow label="Serial" value={session.indoorUnitSerial} />}
                        {session.indoorUnitSpecs && typeof session.indoorUnitSpecs === "object" && (() => {
                          const s = session.indoorUnitSpecs as any;
                          return (
                            <>
                              {s.voltage && <DataRow label="Voltage" value={s.voltage} />}
                              {s.rla && <DataRow label="RLA" value={`${s.rla}A`} />}
                              {s.lra && <DataRow label="LRA" value={`${s.lra}A`} />}
                              {s.yearManufactured && <DataRow label="Year" value={s.yearManufactured} />}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {Object.keys(readingsSummary).length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
              <Card className="print:border print:shadow-none">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Gauge className="w-4 h-4 text-primary print:text-black" />
                    Outdoor Measurements
                  </CardTitle>
                </CardHeader>
                <CardContent className="pb-4">
                  <div className="space-y-1.5 text-sm">
                    {readingsSummary.lowPressure != null && (
                      <DataRow label="Low Pressure (PSIG/°F)" value={`${readingsSummary.lowPressure} / ${readingsSummary.lowSatTemp ?? "--"}`} />
                    )}
                    {readingsSummary.highPressure != null && (
                      <DataRow label="High Pressure (PSIG/°F)" value={`${readingsSummary.highPressure} / ${readingsSummary.highSatTemp ?? "--"}`} />
                    )}
                    {readingsSummary.estimatedLowPressure != null && readingsSummary.lowPressure == null && (
                      <>
                        <DataRow label="Est. Evap Temp (°F)" value={readingsSummary.estimatedEvapTemp} highlight />
                        <DataRow label="Est. Low Pressure (PSIG)" value={`~${readingsSummary.estimatedLowPressure}`} highlight />
                      </>
                    )}
                    {readingsSummary.estimatedHighPressure != null && readingsSummary.highPressure == null && (
                      <>
                        <DataRow label="Est. Cond Temp (°F)" value={readingsSummary.estimatedCondTemp} highlight />
                        <DataRow label="Est. High Pressure (PSIG)" value={`~${readingsSummary.estimatedHighPressure}`} highlight />
                      </>
                    )}
                    <DataRow label="Suction Line Temp (°F)" value={readingsSummary.suctionLineTemp} />
                    <DataRow label="Liquid Line Temp (°F)" value={readingsSummary.liquidLineTemp} />
                    <DataRow label="Discharge Line Temp (°F)" value={readingsSummary.dischargeLineTemp} />
                    <DataRow label="Outdoor Air Temp (°F)" value={readingsSummary.outdoorAirTemp} />
                    <Separator className="my-2" />
                    {readingsSummary.superheat != null && (
                      <>
                        <DataRow label="Superheat Target (°F)" value={readingsSummary.superheatTarget} />
                        <DataRow label="Superheat (°F)" value={readingsSummary.superheat} highlight />
                      </>
                    )}
                    {readingsSummary.estimatedSuperheat != null && readingsSummary.superheat == null && (
                      <DataRow label="Est. Superheat (°F)" value={`~${readingsSummary.estimatedSuperheat}`} highlight />
                    )}
                    {readingsSummary.subcooling != null && (
                      <>
                        <DataRow label="Subcooling Target (°F)" value={readingsSummary.subcoolingTarget} />
                        <DataRow label="Subcooling (°F)" value={readingsSummary.subcooling} highlight />
                      </>
                    )}
                    {readingsSummary.estimatedSubcooling != null && readingsSummary.subcooling == null && (
                      <DataRow label="Est. Subcooling (°F)" value={`~${readingsSummary.estimatedSubcooling}`} highlight />
                    )}
                    {readingsSummary.compressionRatio != null && (
                      <DataRow label="Compression Ratio" value={readingsSummary.compressionRatio} />
                    )}
                    {(readingsSummary.isQuickCheck || (readingsSummary.estimatedLowPressure != null && readingsSummary.lowPressure == null)) && (
                      <>
                        <Separator className="my-2" />
                        <p className="text-[10px] text-muted-foreground italic">* Estimated values derived from psychrometric analysis of air-side measurements. Verify with gauge readings for definitive diagnosis.</p>
                      </>
                    )}
                    <Separator className="my-2" />
                    <DataRow label="Condenser Voltage" value={readingsSummary.condenserVoltage} />
                    <DataRow label="Condenser Amperage" value={readingsSummary.condenserAmperage} />
                    <DataRow label="Condenser Power Factor" value={readingsSummary.condenserPowerFactor} />
                    <DataRow label="Condenser Power (W)" value={readingsSummary.condenserPower} />
                  </div>
                </CardContent>
              </Card>

              <Card className="print:border print:shadow-none">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Thermometer className="w-4 h-4 text-primary print:text-black" />
                    Indoor Measurements
                  </CardTitle>
                </CardHeader>
                <CardContent className="pb-4">
                  <div className="space-y-1.5 text-sm">
                    <DataRow label="Return Temp (°F)" value={readingsSummary.returnTemp} />
                    <DataRow label="Return %RH" value={readingsSummary.returnRh} />
                    <DataRow label="Return Wet Bulb (°F)" value={readingsSummary.returnWetBulb} />
                    <DataRow label="Supply Temp (°F)" value={readingsSummary.supplyTemp} />
                    <DataRow label="Supply %RH" value={readingsSummary.supplyRh} />
                    <DataRow label="Supply Wet Bulb (°F)" value={readingsSummary.supplyWetBulb} />
                    <Separator className="my-2" />
                    <DataRow label="Airflow, Estimated (SCFM)" value={readingsSummary.airflowEstimated ? readingsSummary.airflowEstimated.toLocaleString() : null} />
                    <DataRow label="Supply Static (inH₂O)" value={readingsSummary.supplyStaticPressure} />
                    <DataRow label="Return Static (inH₂O)" value={readingsSummary.returnStaticPressure} />
                    <DataRow label="Total Ext. Static (inH₂O)" value={readingsSummary.totalExternalStaticPressure} />
                    <Separator className="my-2" />
                    <DataRow label={`${session?.indoorUnitType?.includes("Furnace") ? "Furnace" : "AHU"} Voltage`} value={readingsSummary.ahuVoltage} />
                    <DataRow label={`${session?.indoorUnitType?.includes("Furnace") ? "Furnace" : "AHU"} Amperage`} value={readingsSummary.ahuAmperage} />
                    <DataRow label={`${session?.indoorUnitType?.includes("Furnace") ? "Furnace" : "AHU"} Power Factor`} value={readingsSummary.ahuPowerFactor} />
                    <DataRow label={`${session?.indoorUnitType?.includes("Furnace") ? "Furnace" : "AHU"} Power (W)`} value={readingsSummary.ahuPower} />
                  </div>
                </CardContent>
              </Card>

              <Card className="print:border print:shadow-none">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Cloud className="w-4 h-4 text-primary print:text-black" />
                    System Profile & Weather Data
                  </CardTitle>
                </CardHeader>
                <CardContent className="pb-4">
                  <div className="space-y-1.5 text-sm">
                    {session && (
                      <>
                        <DataRow label="System Type" value={session.systemType} />
                        <DataRow label="Indoor Unit" value={session.indoorUnitType} />
                        <DataRow label="Nominal Tonnage" value={session.nominalTonnage} />
                        <DataRow label="Refrigerant" value={session.refrigerantType} />
                        <DataRow label="Nom. Airflow (SCFM/Ton)" value={session.nominalAirflow ?? 400} />
                        <DataRow label="SEER" value={session.seerRating} />
                        <DataRow label="Metering Device" value={session.meteringDevice} />
                        <Separator className="my-2" />
                      </>
                    )}
                    <DataRow label="Atmospheric Pressure (PSIA)" value={readingsSummary.atmosphericPressure} />
                    <DataRow label="Elevation (ft)" value={readingsSummary.elevation} />
                    <DataRow label="Temperature (°F)" value={readingsSummary.weatherTemp} />
                    <DataRow label="Humidity (%)" value={readingsSummary.weatherHumidity} />
                    <DataRow label="Dew Point (°F)" value={readingsSummary.dewPoint} />
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {performanceCalcs && Object.keys(performanceCalcs).length > 0 && (
            <Card className="mt-4 print:border print:shadow-none">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Performance Calculations</CardTitle>
              </CardHeader>
              <CardContent className="pb-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
                  <div>
                    <p className="font-medium text-xs text-muted-foreground mb-2 uppercase tracking-wider">Capacity Calculations</p>
                    <DataRow label="Nominal" value={
                      performanceCalcs.nominalCapacityTons
                        ? `${performanceCalcs.nominalCapacityTons} Tons / ${performanceCalcs.nominalCapacityBtu?.toLocaleString()} Btu/h`
                        : "--"
                    } />
                    <DataRow label="Normalized" value={
                      performanceCalcs.normalizedCapacityTons
                        ? `${performanceCalcs.normalizedCapacityTons} Tons / ${performanceCalcs.normalizedCapacityBtu?.toLocaleString()} Btu/h`
                        : "--"
                    } />
                    <DataRow label="Sensible" value={
                      performanceCalcs.sensibleCapacity
                        ? `${performanceCalcs.sensibleCapacity.toLocaleString()} Btu/h`
                        : "--"
                    } />
                    <DataRow label="Sensible Heat Ratio" value={performanceCalcs.sensibleHeatRatio} />
                  </div>
                  <div>
                    <p className="font-medium text-xs text-muted-foreground mb-2 uppercase tracking-wider">Air-side Performance</p>
                    <DataRow label="Temp Split Target" value={performanceCalcs.tempSplitTarget ? `${performanceCalcs.tempSplitTarget}°F` : "--"} />
                    <DataRow label="Temp Split" value={performanceCalcs.tempSplitActual ? `${performanceCalcs.tempSplitActual}°F` : "--"} highlight />
                    <DataRow label="Dehumidification" value={performanceCalcs.dehumidification ?? "--"} />
                    {performanceCalcs.estimatedEvapTemp != null && (
                      <>
                        <Separator className="my-2" />
                        <p className="font-medium text-[10px] text-muted-foreground mb-1 uppercase tracking-wider">Psychrometric Estimates*</p>
                        <DataRow label="Est. Evap Temp" value={`~${performanceCalcs.estimatedEvapTemp}°F`} />
                        {performanceCalcs.estimatedLowPressure != null && (
                          <DataRow label="Est. Low Pressure" value={`~${performanceCalcs.estimatedLowPressure} PSIG`} />
                        )}
                        {performanceCalcs.estimatedCondTemp != null && (
                          <DataRow label="Est. Cond Temp" value={`~${performanceCalcs.estimatedCondTemp}°F`} />
                        )}
                        {performanceCalcs.estimatedHighPressure != null && (
                          <DataRow label="Est. High Pressure" value={`~${performanceCalcs.estimatedHighPressure} PSIG`} />
                        )}
                        {performanceCalcs.estimatedSuperheat != null && (
                          <DataRow label="Est. Superheat" value={`~${performanceCalcs.estimatedSuperheat}°F`} highlight />
                        )}
                        {performanceCalcs.estimatedSubcooling != null && (
                          <DataRow label="Est. Subcooling" value={`~${performanceCalcs.estimatedSubcooling}°F`} highlight />
                        )}
                      </>
                    )}
                  </div>
                  <div>
                    <p className="font-medium text-xs text-muted-foreground mb-2 uppercase tracking-wider">System Efficiency</p>
                    <DataRow label="Fan Efficacy" value={performanceCalcs.fanEfficacy} />
                    <DataRow label="Total Power" value={performanceCalcs.totalPower ? `${performanceCalcs.totalPower} W` : "--"} />
                    <DataRow label="EER" value={performanceCalcs.eer} />
                    <DataRow label="~SEER" value={performanceCalcs.approxSeer} />
                    <DataRow label="Fltr. Face Velocity" value={performanceCalcs.filterFaceVelocity ? `${performanceCalcs.filterFaceVelocity} FPM` : "--"} />
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {diagnosticData.length > 0 && (
            <>
              <FadeIn delay={100}>
                <Card className="mt-4 print:border print:shadow-none relative">
                  <UpdateDot />
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Diagnostic Summary</CardTitle>
                  </CardHeader>
                  <CardContent className="pb-4">
                    {(() => {
                      const passCount = diagnosticData.filter((d: any) => d.status === "pass").length;
                      const warnCount = diagnosticData.filter((d: any) => d.status === "warning").length;
                      const failCount = diagnosticData.filter((d: any) => d.status === "fail").length;
                      const total = diagnosticData.length;
                      return (
                        <div className="space-y-3">
                          <div className="flex gap-2 h-4 rounded-full overflow-hidden bg-muted">
                            {passCount > 0 && (
                              <div
                                className="bg-emerald-500 transition-all duration-700 rounded-l-full"
                                style={{ width: `${(passCount / total) * 100}%` }}
                              />
                            )}
                            {warnCount > 0 && (
                              <div
                                className="bg-amber-500 transition-all duration-700"
                                style={{ width: `${(warnCount / total) * 100}%` }}
                              />
                            )}
                            {failCount > 0 && (
                              <div
                                className="bg-red-500 transition-all duration-700 rounded-r-full"
                                style={{ width: `${(failCount / total) * 100}%` }}
                              />
                            )}
                          </div>
                          <div className="flex items-center gap-4 text-xs">
                            <div className="flex items-center gap-1.5">
                              <div className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                              <span className="text-muted-foreground">Pass ({passCount})</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <div className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                              <span className="text-muted-foreground">Warning ({warnCount})</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <div className="w-2.5 h-2.5 rounded-full bg-red-500" />
                              <span className="text-muted-foreground">Fail ({failCount})</span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </CardContent>
                </Card>
              </FadeIn>

              <Card className="mt-4 print:border print:shadow-none">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Diagnostic Results</CardTitle>
                </CardHeader>
                <CardContent className="pb-4">
                  <div className="space-y-4">
                    {categoryOrder.map((cat) => {
                      const items = groupedDiagnostics[cat];
                      if (!items || items.length === 0) return null;
                      return (
                        <div key={cat}>
                          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">{cat}</p>
                          <div className="space-y-2">
                            {items.map((d: any, i: number) => (
                              <div key={i} className="flex items-center justify-between gap-2 py-1.5 border-b border-border/30 last:border-0">
                                <div className="flex items-center gap-2 min-w-0">
                                  {d.status === "pass" && <CheckCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                                  {d.status === "warning" && <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />}
                                  {d.status === "fail" && <XCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />}
                                  <span className="text-sm">{d.parameter}</span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {d.value != null && (
                                    <span className="text-sm font-semibold tabular-nums">
                                      {d.value} {d.unit}
                                    </span>
                                  )}
                                  <StatusBadge status={d.status} size="sm" />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            </>
          )}

          {sessionImages && sessionImages.length > 0 && (
            <Card className="mt-4 print:border print:shadow-none">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Camera className="w-4 h-4 text-primary print:text-black" />
                  Thermal Images ({sessionImages.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="pb-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {sessionImages.map((img) => (
                    <div key={img.id} className="space-y-1.5">
                      <img
                        src={`/api/images/${img.id}/data`}
                        alt={img.fileName}
                        className="w-full rounded-lg border object-contain max-h-64 bg-muted/30"
                        data-testid={`img-thermal-${img.id}`}
                      />
                      <div className="flex justify-between items-center text-[10px] text-muted-foreground">
                        <span className="truncate">{img.fileName}</span>
                        <span className="shrink-0 ml-2">{new Date(img.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {recommendations.length > 0 && (
            <Card className="mt-4 print:border print:shadow-none">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  Recommendations
                </CardTitle>
              </CardHeader>
              <CardContent className="pb-4">
                <ul className="space-y-2">
                  {recommendations.map((rec, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      <span className="text-muted-foreground mt-1 shrink-0">-</span>
                      <span>{rec}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          <div className="mt-6 text-center text-[10px] text-muted-foreground border-t pt-4 print:border-t print:mt-4">
            <p>
              DISCLAIMER: THIS REPORT WAS PREPARED BY YOUR SERVICE TECHNICIAN WHO IS SOLELY
              RESPONSIBLE FOR ITS CONTENT. THIS REPORT IS PROVIDED "AS-IS" EXCLUDING ALL WARRANTIES
              EXPRESSED OR IMPLIED INCLUDING WITHOUT LIMITATION THE WARRANTY OF MERCHANTABILITY.
            </p>
          </div>
        </div>
      </div>

      <Dialog open={showJobberDialog} onOpenChange={setShowJobberDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Briefcase className="w-5 h-5" />
              Send Report to Jobber
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex gap-2">
              <Input
                placeholder="Search by job number or client name..."
                value={jobberSearch}
                onChange={(e) => setJobberSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && searchJobber()}
                data-testid="input-jobber-search"
              />
              <Button onClick={searchJobber} disabled={jobberSearching} size="icon" variant="outline" data-testid="button-jobber-search">
                {jobberSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              </Button>
            </div>

            {jobberJobs.length > 0 && (
              <div className="max-h-60 overflow-y-auto space-y-2">
                {jobberJobs.map((job: any) => (
                  <div
                    key={job.id}
                    onClick={() => setSelectedJob(job)}
                    className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                      selectedJob?.id === job.id ? "border-primary bg-primary/5" : "hover:bg-muted"
                    }`}
                    data-testid={`jobber-job-${job.jobNumber}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium">Job #{job.jobNumber}</span>
                      <Badge variant={job.jobStatus === "active" ? "default" : "secondary"}>
                        {job.jobStatus}
                      </Badge>
                    </div>
                    <div className="text-sm text-muted-foreground mt-1">
                      {job.title || "Untitled"}
                    </div>
                    {job.client && (
                      <div className="text-xs text-muted-foreground">
                        {job.client.firstName} {job.client.lastName}
                        {job.client.companyName ? ` — ${job.client.companyName}` : ""}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowJobberDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={sendToJobber}
              disabled={!selectedJob || jobberSending}
              data-testid="button-jobber-send"
            >
              {jobberSending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Sending...
                </>
              ) : (
                <>
                  <Briefcase className="w-4 h-4 mr-2" />
                  Send to Job #{selectedJob?.jobNumber || "..."}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DataRow({ label, value, highlight }: { label: string; value: any; highlight?: boolean }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-muted-foreground truncate">{label}:</span>
      <span className={highlight ? "font-semibold" : "font-medium"}>
        {value ?? "--"}
      </span>
    </div>
  );
}
