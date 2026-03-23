import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useSearch, useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Gauge, Thermometer, Wind, Zap, Cloud, Upload, Save, FileUp, Info, CheckCircle2, Wifi, WifiOff, RefreshCw, Search, Smartphone, ExternalLink, ArrowLeftRight, MapPin, Loader2, Bluetooth, BluetoothSearching, BluetoothConnected, BluetoothOff, Signal, X, Flame } from "lucide-react";
import { getLocationWeather, getWeatherByAddress } from "@/lib/weather";
import { useState, useRef, useEffect, useCallback } from "react";
import { Badge } from "@/components/ui/badge";
import type { TestSession, Reading, InsertReading } from "@shared/schema";
import { apiRequest, queryClient, resolveUrl } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { parseTestoJson, parseTestoCsv, parseTestoTjf, calcWetBulb, calcDewPoint, calcEnthalpy, calcHumidityRatio, getSatPressure, runQuickCheckDiagnostics, getQuickCheckPotentialCauses, generateQuickCheckRecommendations } from "@/lib/hvac-diagnostics";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  scanForDevices,
  stopScan,
  connectToProbe,
  disconnectProbe,
  discoverServices,
  readCharacteristic,
  identifyTestoModel,
  isCapacitorNative,
  fetchTestoLiveData,
  parseTestoLiveReadings,
  mapTestoReadingsToFields,
  type TestoProbe,
  type TestoLiveData,
} from "@/lib/testo-ble";

export default function Readings() {
  const searchString = useSearch();
  const params = new URLSearchParams(searchString);
  const preselectedSession = params.get("session");
  const editReadingId = params.get("edit");
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [testoData, setTestoData] = useState("");
  const [importResult, setImportResult] = useState<{ fields: number; devices?: string[]; refrigerant?: string | null } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [testoIp, setTestoIp] = useState(() => localStorage.getItem("testoIp") || "");
  const [wifiStatus, setWifiStatus] = useState<"disconnected" | "connecting" | "connected" | "error">("disconnected");
  const [wifiError, setWifiError] = useState("");
  const [livePolling, setLivePolling] = useState(false);
  const [liveDevices, setLiveDevices] = useState<Record<string, any>>({});
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanResults, setScanResults] = useState<{ ip: string; devices: Record<string, any> }[]>([]);
  const [testoLaunched, setTestoLaunched] = useState(false);
  const [fetchingOnReturn, setFetchingOnReturn] = useState(false);
  const [a2aStatus, setA2aStatus] = useState<"idle" | "launched" | "fetching" | "success" | "needs-export">("idle");
  const [pendingImage, setPendingImage] = useState<{ fileName: string; fileType: string; imageData: string } | null>(null);
  const [savingImage, setSavingImage] = useState(false);
  const [readingMode, setReadingMode] = useState<"full" | "quick_check" | "combustion">("full");
  const sessionModeAutoRef = useRef(false);
  const [fetchingWeather, setFetchingWeather] = useState(false);
  const [bleScanning, setBleScanning] = useState(false);
  const [bleDevices, setBleDevices] = useState<TestoProbe[]>([]);
  const [bleConnecting, setBleConnecting] = useState<string | null>(null);
  const [staticTarget, setStaticTarget] = useState<"supply" | "return">("supply");
  const [supplyStaticLocked, setSupplyStaticLocked] = useState(false);
  const [returnStaticLocked, setReturnStaticLocked] = useState(false);
  const [hygroTarget, setHygroTarget] = useState<"return" | "supply" | "outdoor">("return");
  const [returnHygroLocked, setReturnHygroLocked] = useState(false);
  const [supplyHygroLocked, setSupplyHygroLocked] = useState(false);
  const [bleConnected, setBleConnected] = useState<TestoProbe[]>([]);
  const [bleError, setBleError] = useState("");
  const [sauermannScanning, setSauermannScanning] = useState(false);
  const [sauermannDevices, setSauermannDevices] = useState<Array<{ deviceId: string; name: string; rssi: number }>>([]);
  const [sauermannConnecting, setSauermannConnecting] = useState<string | null>(null);
  const [sauermannConnected, setSauermannConnected] = useState(false);
  const [sauermannStreaming, setSauermannStreaming] = useState(false);
  const sauermannIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [dimDialogOpen, setDimDialogOpen] = useState(false);
  const [dimReturnW, setDimReturnW] = useState("");
  const [dimReturnH, setDimReturnH] = useState("");
  const [dimSupplyW, setDimSupplyW] = useState("");
  const [dimSupplyH, setDimSupplyH] = useState("");
  const dimPromptedRef = useRef(false);
  const [probeMapping, setProbeMapping] = useState<Record<string, "return" | "supply" | "outdoor">>({});
  const probeMappingRef = useRef<Record<string, "return" | "supply" | "outdoor">>({});
  probeMappingRef.current = probeMapping;
  const [testoLivePolling, setTestoLivePolling] = useState(false);
  const [testoLiveProbes, setTestoLiveProbes] = useState<Array<{ serial: string; model: string; label: string; readings: Record<string, number | string>; fields: string[] }>>([]);
  const [testoLiveStatus, setTestoLiveStatus] = useState<"idle" | "checking" | "connected" | "unavailable">("idle");
  const testoLiveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoApplyRef = useRef<((probes: Array<{ serial: string; model: string; label: string; readings: Record<string, number | string>; fields: string[] }>) => void) | null>(null);

  const { data: sessions, isLoading: loadingSessions } = useQuery<TestSession[]>({
    queryKey: ["/api/sessions?slim=true"],
  });

  useEffect(() => {
    if (sessionModeAutoRef.current) return;
    const sessionId = preselectedSession || form.getValues("sessionId");
    if (!sessionId || !sessions) return;
    const s = sessions.find(ss => ss.id === sessionId);
    if (s?.sessionMode === "quick_check") {
      setReadingMode("quick_check");
      sessionModeAutoRef.current = true;
    } else if (s?.testTypes?.includes("combustion") && !s?.testTypes?.includes("refrigeration")) {
      setReadingMode("combustion");
      sessionModeAutoRef.current = true;
    }
  }, [sessions, preselectedSession]);

  const activeSessions = sessions?.filter((s) => s.status === "active") || [];
  const allSessions = sessions || [];

  const { data: editReading } = useQuery<Reading>({
    queryKey: ["/api/readings", editReadingId],
    queryFn: async () => {
      const sessionReadings = await (await fetch(resolveUrl(`/api/sessions/${preselectedSession}/readings`))).json();
      return sessionReadings.find((r: Reading) => r.id === editReadingId);
    },
    enabled: !!editReadingId && !!preselectedSession,
  });

  const [editLoaded, setEditLoaded] = useState(false);

  const processTestoDataRef = useRef<((rawData: string) => void) | null>(null);
  const applyImportToFormRef = useRef<((reading: Partial<any>) => number) | null>(null);

  useEffect(() => {
    (window as any).__testoCallbackReady = true;

    const handleTestoCallback = (e: Event) => {
      const base64Data = (e as CustomEvent).detail;
      if (!base64Data) return;
      console.log("[HVAC Pro] Testo A2A callback received, data length:", String(base64Data).length);
      if (processTestoDataRef.current) processTestoDataRef.current(base64Data);
    };

    const handleFileReceived = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail) return;
      console.log("[HVAC Pro] File received:", detail.fileName, detail.fileType, "content length:", detail.content?.length || 0, "base64 length:", detail.base64?.length || 0);
      const content = detail.content;
      const base64Data = detail.base64;

      try {
        if (detail.fileType === "jpg" || detail.fileType === "jpeg" || detail.fileType === "png") {
          if (base64Data) {
            setPendingImage({ fileName: detail.fileName, fileType: detail.fileType, imageData: base64Data });
            toast({ title: "Thermal Image Received", description: `${detail.fileName} ready. Select a session and save to attach it.` });
          } else {
            toast({ title: "Image Received", description: `${detail.fileName} — no image data found.`, variant: "destructive" });
          }
          setA2aStatus("success");
          return;
        }
        if (detail.fileType === "bmt") {
          toast({ title: "BMT File Received", description: `${detail.fileName} — BMT format noted. Use CSV export for measurement data.` });
          setA2aStatus("success");
          return;
        }

        if (!content) {
          toast({ title: "Import Failed", description: `No text content in ${detail.fileName}`, variant: "destructive" });
          return;
        }

        if (detail.fileType === "tjf" || detail.fileType === "json") {
          const result = parseTestoTjf(content);
          if (result) {
            applyImportToFormRef.current?.(result.reading);
            setImportResult({ fields: result.fieldCount, devices: result.devices, refrigerant: result.refrigerant });
            setA2aStatus("success");
            toast({ title: "Testo Data Imported!", description: `Loaded ${result.fieldCount} measurements from ${detail.fileName}` });
            return;
          }
        }
        if (detail.fileType === "csv" || detail.fileType === "txt" || !detail.fileType) {
          const csvReading = parseTestoCsv(content);
          if (csvReading) {
            const isThermal = (csvReading as any).__thermalImage;
            if (isThermal) {
              const avg = (csvReading as any).__thermalAvg;
              const min = (csvReading as any).__thermalMin;
              const max = (csvReading as any).__thermalMax;
              const pixels = (csvReading as any).__thermalPixels;
              delete (csvReading as any).__thermalImage;
              delete (csvReading as any).__thermalMin;
              delete (csvReading as any).__thermalMax;
              delete (csvReading as any).__thermalAvg;
              delete (csvReading as any).__thermalPixels;
              applyImportToFormRef.current?.(csvReading);
              setA2aStatus("success");
              toast({
                title: "Thermal Image Data Imported!",
                description: `860i: Avg ${avg}°F (Min ${min}°F / Max ${max}°F) from ${pixels.toLocaleString()} pixels. Avg applied to Return Temp. Adjust supply/return as needed.`,
              });
              return;
            }
            const fieldCount = Object.keys(csvReading).length;
            applyImportToFormRef.current?.(csvReading);
            setA2aStatus("success");
            toast({ title: "CSV Data Imported!", description: `${fieldCount} measurements loaded from ${detail.fileName}` });
            return;
          }
        }
        const jsonResult = parseTestoTjf(content);
        if (jsonResult) {
          applyImportToFormRef.current?.(jsonResult.reading);
          setImportResult({ fields: jsonResult.fieldCount, devices: jsonResult.devices, refrigerant: jsonResult.refrigerant });
          setA2aStatus("success");
          toast({ title: "Data Imported!", description: `Loaded ${jsonResult.fieldCount} measurements from ${detail.fileName}` });
          return;
        }
        const csvFallback = parseTestoCsv(content);
        if (csvFallback) {
          applyImportToFormRef.current?.(csvFallback);
          setA2aStatus("success");
          toast({ title: "Data Imported!", description: `Measurements loaded from ${detail.fileName}` });
          return;
        }
        toast({ title: "Import Failed", description: `Could not parse ${detail.fileName}. Try CSV export format.`, variant: "destructive" });
      } catch (err) {
        console.error("[HVAC Pro] File parse error:", err);
        toast({ title: "Import Failed", description: `Error parsing ${detail.fileName}`, variant: "destructive" });
      }
    };

    window.addEventListener("testo-callback", handleTestoCallback);
    window.addEventListener("testo-file-received", handleFileReceived);

    const checkPending = setInterval(() => {
      if ((window as any).__pendingTestoData) {
        const pending = (window as any).__pendingTestoData;
        delete (window as any).__pendingTestoData;
        console.log("[HVAC Pro] Processing pending Testo data");
        if (processTestoDataRef.current) processTestoDataRef.current(pending);
      }
    }, 1000);

    return () => {
      window.removeEventListener("testo-callback", handleTestoCallback);
      window.removeEventListener("testo-file-received", handleFileReceived);
      clearInterval(checkPending);
      (window as any).__testoCallbackReady = false;
    };
  }, [toast]);

  const form = useForm<InsertReading>({
    defaultValues: {
      sessionId: preselectedSession || "",
      lowPressure: undefined,
      highPressure: undefined,
      suctionLineTemp: undefined,
      liquidLineTemp: undefined,
      dischargeLineTemp: undefined,
      outdoorAirTemp: undefined,
      returnTemp: undefined,
      returnRh: undefined,
      returnWetBulb: undefined,
      supplyTemp: undefined,
      supplyRh: undefined,
      supplyWetBulb: undefined,
      superheat: undefined,
      subcooling: undefined,
      compressionRatio: undefined,
      supplyStaticPressure: undefined,
      returnStaticPressure: undefined,
      totalExternalStaticPressure: undefined,
      airflowEstimated: undefined,
      returnVelocityFpm: undefined,
      supplyVelocityFpm: undefined,
      returnOpeningWidth: undefined,
      returnOpeningHeight: undefined,
      supplyOpeningWidth: undefined,
      supplyOpeningHeight: undefined,
      returnCfm: undefined,
      supplyCfm: undefined,
      condenserVoltage: undefined,
      condenserAmperage: undefined,
      condenserPowerFactor: undefined,
      condenserPower: undefined,
      compressorAmps: undefined,
      condenserFanAmps: undefined,
      capacitorActualMfd: undefined,
      capacitorRatedMfd: undefined,
      contactorVoltageDrop: undefined,
      indoorBlowerAmps: undefined,
      filterPressureDrop: undefined,
      ahuVoltage: undefined,
      ahuAmperage: undefined,
      ahuPowerFactor: undefined,
      ahuPower: undefined,
      atmosphericPressure: undefined,
      elevation: undefined,
      weatherTemp: undefined,
      weatherHumidity: undefined,
      dewPoint: undefined,
      flueTemp: undefined,
      ambientCOTemp: undefined,
      o2Percent: undefined,
      co2Percent: undefined,
      coPpm: undefined,
      coAdjusted: undefined,
      noxPpm: undefined,
      soPpm: undefined,
      combustionEfficiency: undefined,
      excessAir: undefined,
      stackDraft: undefined,
      overFireDraft: undefined,
    },
  });

  const selectedSessionId = form.watch("sessionId") || preselectedSession || "";
  const selectedSession = sessions?.find(s => s.id === selectedSessionId);
  const selectedTestTypes: string[] = selectedSession?.testTypes?.length
    ? selectedSession.testTypes
    : ["refrigeration", "airflow", "electrical", "temperature", "static_pressure"];
  const hasRefrigeration = selectedTestTypes.includes("refrigeration");
  const hasAirflow = selectedTestTypes.includes("airflow");
  const hasElectrical = selectedTestTypes.includes("electrical");
  const hasTemperature = selectedTestTypes.includes("temperature");
  const hasStaticPressure = selectedTestTypes.includes("static_pressure");
  const hasCombustion = selectedTestTypes.includes("combustion");

  const weatherAutoRef = useRef<string | null>(null);
  useEffect(() => {
    if (editReadingId) return;
    const sessionId = form.getValues("sessionId") || preselectedSession;
    if (!sessionId) return;
    const selectedSession = sessions?.find(s => s.id === sessionId);
    if (!selectedSession?.customerAddress || weatherAutoRef.current === selectedSession.customerAddress) return;
    const hasWeather = form.getValues("atmosphericPressure") || form.getValues("weatherTemp");
    if (hasWeather) return;
    weatherAutoRef.current = selectedSession.customerAddress;
    setFetchingWeather(true);
    getWeatherByAddress(selectedSession.customerAddress)
      .then((w) => {
        form.setValue("outdoorAirTemp", w.weatherTemp);
        form.setValue("atmosphericPressure", w.atmosphericPressure);
        form.setValue("elevation", w.elevation);
        form.setValue("weatherTemp", w.weatherTemp);
        form.setValue("weatherHumidity", w.weatherHumidity);
        form.setValue("dewPoint", w.dewPoint);
        toast({ title: "Weather Auto-Loaded", description: `${w.weatherTemp}°F, ${w.weatherHumidity}% RH at ${selectedSession.customerAddress}` });
      })
      .catch(() => {})
      .finally(() => setFetchingWeather(false));
  }, [preselectedSession, sessions]);

  useEffect(() => {
    if (editReading && !editLoaded) {
      const fields: (keyof InsertReading)[] = [
        "sessionId", "lowPressure", "highPressure", "suctionLineTemp", "liquidLineTemp",
        "dischargeLineTemp", "outdoorAirTemp", "returnTemp", "returnRh", "returnWetBulb",
        "supplyTemp", "supplyRh", "supplyWetBulb", "superheat", "subcooling",
        "compressionRatio", "supplyStaticPressure", "returnStaticPressure",
        "totalExternalStaticPressure", "airflowEstimated",
        "returnVelocityFpm", "supplyVelocityFpm",
        "returnOpeningWidth", "returnOpeningHeight", "supplyOpeningWidth", "supplyOpeningHeight",
        "returnCfm", "supplyCfm",
        "condenserVoltage", "condenserAmperage", "condenserPowerFactor", "condenserPower",
        "compressorAmps", "condenserFanAmps", "capacitorActualMfd", "capacitorRatedMfd",
        "contactorVoltageDrop", "indoorBlowerAmps", "filterPressureDrop",
        "ahuVoltage", "ahuAmperage", "ahuPowerFactor", "ahuPower",
        "atmosphericPressure", "elevation", "weatherTemp", "weatherHumidity", "dewPoint",
        "flueTemp", "ambientCOTemp", "o2Percent", "co2Percent", "coPpm", "coAdjusted",
        "noxPpm", "soPpm", "combustionEfficiency", "excessAir", "stackDraft", "overFireDraft",
      ];
      for (const f of fields) {
        const val = (editReading as any)[f];
        if (val != null) {
          form.setValue(f, val);
        }
      }
      setEditLoaded(true);
    }
  }, [editReading, editLoaded]);

  const watchReturn = form.watch(["returnTemp", "returnRh"]);
  const watchSupply = form.watch(["supplyTemp", "supplyRh"]);

  useEffect(() => {
    const [rt, rr] = watchReturn;
    if (rt != null && rr != null && rt !== "" && rr !== "") {
      const t = typeof rt === "string" ? parseFloat(rt) : rt;
      const h = typeof rr === "string" ? parseFloat(rr) : rr;
      if (!isNaN(t) && !isNaN(h) && h > 0 && h <= 100) {
        form.setValue("returnWetBulb", calcWetBulb(t, h));
      }
    }
  }, [watchReturn[0], watchReturn[1]]);

  useEffect(() => {
    const [st, sr] = watchSupply;
    if (st != null && sr != null && st !== "" && sr !== "") {
      const t = typeof st === "string" ? parseFloat(st) : st;
      const h = typeof sr === "string" ? parseFloat(sr) : sr;
      if (!isNaN(t) && !isNaN(h) && h > 0 && h <= 100) {
        form.setValue("supplyWetBulb", calcWetBulb(t, h));
      }
    }
  }, [watchSupply[0], watchSupply[1]]);

  const saveMutation = useMutation({
    mutationFn: async (data: InsertReading) => {
      const cleaned: any = {};
      for (const [key, val] of Object.entries(data)) {
        if (key === "sessionId" && editReadingId) continue;
        if (val !== undefined && val !== null && val !== "") {
          cleaned[key] = key === "sessionId" ? val : (typeof val === "string" ? parseFloat(val) : val);
        }
      }
      if (!editReadingId) {
        cleaned.sessionId = data.sessionId;
        cleaned.readingType = readingMode;
        const res = await apiRequest("POST", "/api/readings", cleaned);
        return res.json();
      } else {
        const res = await apiRequest("PATCH", `/api/readings/${editReadingId}`, cleaned);
        return res.json();
      }
    },
    onSuccess: async (result) => {
      const sessionId = form.getValues("sessionId") || preselectedSession;
      if (pendingImage) {
        try {
          await apiRequest("POST", `/api/sessions/${sessionId}/images`, {
            fileName: pendingImage.fileName,
            fileType: pendingImage.fileType,
            imageData: pendingImage.imageData,
            source: "testo",
          });
          setPendingImage(null);
          queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId, "images"] });
        } catch (err) {
          console.error("[HVAC Pro] Failed to save image:", err);
        }
      }
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId, "readings"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId, "diagnostics"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId] });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions?slim=true"] });
      queryClient.invalidateQueries({ queryKey: ["/api/diagnostics/recent"] });
      queryClient.invalidateQueries({ queryKey: ["/api/readings", editReadingId] });
      toast({ title: editReadingId ? "Reading Updated" : "Reading Saved", description: editReadingId ? "Measurement data has been updated and diagnostics recalculated." : "Measurement data has been recorded and diagnostics updated." });
      navigate(`/sessions/${sessionId}`);
    },
    onError: (error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const applyImportToForm = (reading: Partial<any>) => {
    let count = 0;
    for (const [key, val] of Object.entries(reading)) {
      if (val != null && key !== "id" && key !== "sessionId" && key !== "timestamp") {
        form.setValue(key as any, val as any);
        count++;
      }
    }
    return count;
  };

  const parseTestoLiveValue = (val: unknown): { num: number; unit: string } | null => {
    if (val == null) return null;
    if (typeof val === "number") return { num: val, unit: "" };
    const s = String(val);
    const unitMatch = s.match(/(°[CF]|bar|psi[ga]?|hPa|Pa|%RH|m\/s|inH2O)/i);
    const unit = unitMatch ? unitMatch[1] : "";
    const cleaned = s.replace(",", ".").replace(/[^0-9.\-]/g, "");
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : { num, unit };
  };

  const convertCtoF = (c: number) => Math.round((c * 9 / 5 + 32) * 10) / 10;
  const convertBarToPsig = (bar: number) => Math.round(bar * 14.5038 * 10) / 10;

  const applyLiveData = useCallback((data: Record<string, any>) => {
    const reading: Partial<InsertReading> = {};
    const devices: string[] = [];

    for (const [serial, device] of Object.entries(data)) {
      if (serial === "AppVersion" || typeof device !== "object") continue;
      const devId = (device.DeviceId || "").toUpperCase();
      devices.push(device.DeviceId || serial);

      const tempToF = (parsed: { num: number; unit: string }) =>
        parsed.unit.includes("°C") ? convertCtoF(parsed.num) : parsed.num;
      const pressureToPsig = (parsed: { num: number; unit: string }) =>
        parsed.unit.toLowerCase().includes("bar") ? convertBarToPsig(parsed.num) : parsed.num;

      const isManifold = devId.includes("549") || devId.includes("550") || devId.includes("557") || devId.includes("552") || devId.includes("570");
      if (isManifold) {
        const lowP = parseTestoLiveValue(device.LowPressure ?? device.Pressure1 ?? device.ND ?? device.SuctionPressure);
        const highP = parseTestoLiveValue(device.HighPressure ?? device.Pressure2 ?? device.HD ?? device.DischargePressure);
        const suctionT = parseTestoLiveValue(device.SuctionLineTemperature ?? device.toh ?? device.Temperature1 ?? device.SuctionTemp);
        const liquidT = parseTestoLiveValue(device.LiquidLineTemperature ?? device.tcu ?? device.Temperature2 ?? device.LiquidTemp);
        const sh = parseTestoLiveValue(device.Superheat ?? device.SH);
        const sc = parseTestoLiveValue(device.Subcooling ?? device.SC);
        const evapT = parseTestoLiveValue(device.EvaporatingTemperature ?? device.EvapTemp ?? device.toh_sat ?? device.SaturationTemperatureLow ?? device.LowSatTemp);
        const condT = parseTestoLiveValue(device.CondensingTemperature ?? device.CondTemp ?? device.tcu_sat ?? device.SaturationTemperatureHigh ?? device.HighSatTemp);

        if (lowP) reading.lowPressure = pressureToPsig(lowP);
        if (highP) reading.highPressure = pressureToPsig(highP);
        if (suctionT) reading.suctionLineTemp = tempToF(suctionT);
        if (liquidT) reading.liquidLineTemp = tempToF(liquidT);
        if (sh) reading.superheat = tempToF(sh);
        if (sc) reading.subcooling = tempToF(sc);
        if (evapT) (reading as any).lowSatTemp = tempToF(evapT);
        if (condT) (reading as any).highSatTemp = tempToF(condT);
      }

      if (devId.includes("115") || devId.includes("905")) {
        const temp = parseTestoLiveValue(device.Temperature ?? device.AirTemperature ?? device.SurfaceTemperature);
        if (temp) {
          const converted = tempToF(temp);
          if (!reading.suctionLineTemp) reading.suctionLineTemp = converted;
          else if (!reading.liquidLineTemp) reading.liquidLineTemp = converted;
          else if (!reading.dischargeLineTemp) reading.dischargeLineTemp = converted;
        }
      }

      const isHygrometer = devId.includes("605") || devId.includes("610") || devId.includes("635");
      if (isHygrometer) {
        const temp = parseTestoLiveValue(device.AirTemperature ?? device.Temperature);
        const humidity = parseTestoLiveValue(device.Humidity ?? device.RelativeHumidity);
        const dewPoint = parseTestoLiveValue(device.DewPointTemperature ?? device.DewPoint);
        const wetBulb = parseTestoLiveValue(device.WetBulbTemperature ?? device.WetBulb);
        if (hygroTarget === "return" && !returnHygroLocked) {
          if (temp) reading.returnTemp = tempToF(temp);
          if (humidity) reading.returnRh = humidity.num;
          if (wetBulb) reading.returnWetBulb = tempToF(wetBulb);
        } else if (hygroTarget === "supply" && !supplyHygroLocked) {
          if (temp) reading.supplyTemp = tempToF(temp);
          if (humidity) reading.supplyRh = humidity.num;
          if (wetBulb) reading.supplyWetBulb = tempToF(wetBulb);
        } else if (hygroTarget === "outdoor") {
          if (temp) reading.outdoorAirTemp = tempToF(temp);
          if (humidity) reading.weatherHumidity = humidity.num;
          if (dewPoint) reading.dewPoint = tempToF(dewPoint);
        }
      }

      const isDiffPressure = devId.includes("510") || devId.includes("512");
      const diffPressure = parseTestoLiveValue(device.DifferentialPressure ?? device.StaticPressure ?? device.Pressure);
      const hasDiffUnit = diffPressure && (diffPressure.unit.toLowerCase().includes("pa") || diffPressure.unit.toLowerCase().includes("mbar") || diffPressure.unit.toLowerCase().includes("inh") || diffPressure.unit.toLowerCase().includes("inwc"));
      const hasDiffKey = !!(device.DifferentialPressure || device.StaticPressure);
      if (isDiffPressure || (!isManifold && (hasDiffUnit || hasDiffKey))) {
        if (diffPressure) {
          const u = diffPressure.unit.toLowerCase();
          let inH2O: number;
          if (u.includes("hpa")) {
            inH2O = Math.round(diffPressure.num * 100 * 0.00401865 * 1000) / 1000;
          } else if (u.includes("mbar")) {
            inH2O = Math.round(diffPressure.num * 0.401865 * 1000) / 1000;
          } else if (u.includes("pa")) {
            inH2O = Math.round(diffPressure.num * 0.00401865 * 1000) / 1000;
          } else {
            inH2O = diffPressure.num;
          }
          if (staticTarget === "supply" && !supplyStaticLocked) {
            reading.supplyStaticPressure = inH2O;
          } else if (staticTarget === "return" && !returnStaticLocked) {
            reading.returnStaticPressure = inH2O;
          }
          const s = reading.supplyStaticPressure ?? form.getValues("supplyStaticPressure");
          const r = reading.returnStaticPressure ?? form.getValues("returnStaticPressure");
          if (s != null && r != null) {
            reading.totalExternalStaticPressure = Math.round((Math.abs(Number(s)) + Math.abs(Number(r))) * 1000) / 1000;
          }
        }
      }

      const isAnemometer = devId.includes("405") || devId.includes("410") || devId.includes("416") || devId.includes("417");
      if (isAnemometer) {
        const temp = parseTestoLiveValue(device.Temperature ?? device.AirTemperature);
        const velocity = parseTestoLiveValue(device.AirVelocity ?? device.Velocity);
        if (hygroTarget === "return" && !returnHygroLocked) {
          if (temp) reading.returnTemp = tempToF(temp);
          if (velocity) {
            reading.returnVelocityFpm = velocity.num;
            const w = Number(form.getValues("returnOpeningWidth") || 0);
            const h = Number(form.getValues("returnOpeningHeight") || 0);
            if (w > 0 && h > 0) reading.returnCfm = Math.round(velocity.num * (w * h) / 144);
          }
        } else if (hygroTarget === "supply" && !supplyHygroLocked) {
          if (temp) reading.supplyTemp = tempToF(temp);
          if (velocity) {
            reading.supplyVelocityFpm = velocity.num;
            const w = Number(form.getValues("supplyOpeningWidth") || 0);
            const h = Number(form.getValues("supplyOpeningHeight") || 0);
            if (w > 0 && h > 0) reading.supplyCfm = Math.round(velocity.num * (w * h) / 144);
          }
        } else if (hygroTarget === "outdoor") {
          if (temp) reading.outdoorAirTemp = tempToF(temp);
        }
      }

      if (devId.includes("440") || devId.includes("420")) {
        const temp = parseTestoLiveValue(device.Temperature ?? device.AirTemperature);
        const humidity = parseTestoLiveValue(device.Humidity ?? device.RelativeHumidity);
        const pressure = parseTestoLiveValue(device.DifferentialPressure ?? device.Pressure);
        const velocity = parseTestoLiveValue(device.AirVelocity ?? device.Velocity);
        if (hygroTarget === "return" && !returnHygroLocked) {
          if (temp) reading.returnTemp = tempToF(temp);
          if (humidity) reading.returnRh = humidity.num;
          if (velocity) {
            reading.returnVelocityFpm = velocity.num;
            const w = Number(form.getValues("returnOpeningWidth") || 0);
            const h = Number(form.getValues("returnOpeningHeight") || 0);
            if (w > 0 && h > 0) reading.returnCfm = Math.round(velocity.num * (w * h) / 144);
          }
        } else if (hygroTarget === "supply" && !supplyHygroLocked) {
          if (temp) reading.supplyTemp = tempToF(temp);
          if (humidity) reading.supplyRh = humidity.num;
          if (velocity) {
            reading.supplyVelocityFpm = velocity.num;
            const w = Number(form.getValues("supplyOpeningWidth") || 0);
            const h = Number(form.getValues("supplyOpeningHeight") || 0);
            if (w > 0 && h > 0) reading.supplyCfm = Math.round(velocity.num * (w * h) / 144);
          }
        } else if (hygroTarget === "outdoor") {
          if (temp) reading.outdoorAirTemp = tempToF(temp);
          if (humidity) reading.weatherHumidity = humidity.num;
        }
        if (pressure) {
          const pu = pressure.unit.toLowerCase();
          let inH2O: number;
          if (pu.includes("hpa")) {
            inH2O = Math.round(pressure.num * 100 * 0.00401865 * 1000) / 1000;
          } else if (pu.includes("mbar")) {
            inH2O = Math.round(pressure.num * 0.401865 * 1000) / 1000;
          } else if (pu.includes("pa")) {
            inH2O = Math.round(pressure.num * 0.00401865 * 1000) / 1000;
          } else {
            inH2O = pressure.num;
          }
          if (staticTarget === "supply" && !supplyStaticLocked) {
            reading.supplyStaticPressure = inH2O;
          } else if (staticTarget === "return" && !returnStaticLocked) {
            reading.returnStaticPressure = inH2O;
          }
          const s = reading.supplyStaticPressure ?? form.getValues("supplyStaticPressure");
          const r = reading.returnStaticPressure ?? form.getValues("returnStaticPressure");
          if (s != null && r != null) {
            reading.totalExternalStaticPressure = Math.round((Math.abs(Number(s)) + Math.abs(Number(r))) * 1000) / 1000;
          }
        }
      }

      const isClampMeter = devId.includes("770");
      if (isClampMeter) {
        const amps = parseTestoLiveValue(device.Current ?? device.Amperage ?? device.ACCurrent ?? device.TrueRMS);
        if (amps) {
          if (!reading.condenserAmperage) reading.condenserAmperage = amps.num;
          else if (!reading.ahuAmperage) reading.ahuAmperage = amps.num;
        }
      }

      const isMultimeter = devId.includes("760") || devId.includes("755") || devId.includes("745");
      if (isMultimeter) {
        const voltage = parseTestoLiveValue(device.Voltage ?? device.ACVoltage ?? device.DCVoltage);
        const amps = parseTestoLiveValue(device.Current ?? device.Amperage ?? device.ACCurrent);
        if (voltage) {
          if (!reading.condenserVoltage) reading.condenserVoltage = voltage.num;
          else if (!reading.ahuVoltage) reading.ahuVoltage = voltage.num;
        }
        if (amps) {
          if (!reading.condenserAmperage) reading.condenserAmperage = amps.num;
          else if (!reading.ahuAmperage) reading.ahuAmperage = amps.num;
        }
      }
    }

    const count = applyImportToForm(reading);
    setLiveDevices(data);
    if (count > 0) {
      setImportResult({ fields: count, devices });
    }
  }, [form]);

  const processTestoData = useCallback((rawData: string) => {
    try {
      const decoded = atob(rawData);
      const result = parseTestoTjf(decoded);
      if (result) {
        applyImportToForm(result.reading);
        setImportResult({ fields: result.fieldCount, devices: result.devices, refrigerant: result.refrigerant });
        setA2aStatus("success");
        toast({ title: "Testo Data Received!", description: `Imported ${result.fieldCount} fields automatically from Testo Smart.` });
        return;
      }
      const parsed = JSON.parse(decoded);
      applyLiveData(parsed);
      setA2aStatus("success");
      toast({ title: "Testo Data Received!", description: "Measurements imported from Testo Smart app." });
    } catch (_e) {
      try {
        const result = parseTestoTjf(rawData);
        if (result) {
          applyImportToForm(result.reading);
          setImportResult({ fields: result.fieldCount, devices: result.devices, refrigerant: result.refrigerant });
          setA2aStatus("success");
          toast({ title: "Testo Data Received!", description: `Imported ${result.fieldCount} fields from Testo Smart.` });
          return;
        }
      } catch (_e2) {}
      console.error("[HVAC Pro] Could not parse Testo data:", rawData.substring(0, 200));
      toast({ title: "Import Error", description: "Could not parse Testo callback data.", variant: "destructive" });
    }
  }, [applyImportToForm, applyLiveData, toast]);

  useEffect(() => {
    processTestoDataRef.current = processTestoData;
    applyImportToFormRef.current = applyImportToForm;
    const testoJsonParam = params.get("testo_json");
    if (testoJsonParam) {
      setTestoData(testoJsonParam);
      processTestoData(testoJsonParam);
    }
    if ((window as any).__pendingTestoData) {
      const pending = (window as any).__pendingTestoData;
      delete (window as any).__pendingTestoData;
      processTestoData(pending);
    }
  }, [processTestoData]);

  const fetchLiveData = useCallback(async () => {
    if (!testoIp) return;
    try {
      let res: Response;
      if (testoIp === "localhost" || testoIp === "127.0.0.1") {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        res = await fetch("http://localhost:54000/api/data/live", { signal: controller.signal });
        clearTimeout(timeout);
      } else {
        res = await fetch(resolveUrl(`/api/testo/live?ip=${encodeURIComponent(testoIp)}`));
      }
      const data = await res.json();
      if (!res.ok) {
        setWifiStatus("error");
        setWifiError(data.error || "Connection failed");
        return;
      }
      setWifiStatus("connected");
      setWifiError("");
      applyLiveData(data);
    } catch (err: any) {
      setWifiStatus("error");
      setWifiError(err.message || "Network error");
    }
  }, [testoIp, applyLiveData]);

  const startPolling = useCallback(() => {
    if (pollingRef.current) clearInterval(pollingRef.current);
    setLivePolling(true);
    fetchLiveData();
    pollingRef.current = setInterval(fetchLiveData, 3000);
  }, [fetchLiveData]);

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
    setLivePolling(false);
  }, []);

  const connectToTesto = useCallback(async () => {
    if (!testoIp) {
      toast({ title: "Enter IP Address", description: "Enter the IP address of the phone running the Testo Smart app.", variant: "destructive" });
      return;
    }
    localStorage.setItem("testoIp", testoIp);
    setWifiStatus("connecting");
    setWifiError("");
    try {
      const res = await fetch(resolveUrl(`/api/testo/live?ip=${encodeURIComponent(testoIp)}`));
      const data = await res.json();
      if (!res.ok) {
        setWifiStatus("error");
        setWifiError(data.error || "Connection failed");
        return;
      }
      setWifiStatus("connected");
      toast({ title: "Connected to Testo Smart", description: "Live data received from Testo probes." });
      applyLiveData(data);
    } catch (err: any) {
      setWifiStatus("error");
      setWifiError(err.message || "Network error");
    }
  }, [testoIp, applyLiveData, toast]);

  const tryLocalhost = useCallback(async (): Promise<boolean> => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const res = await fetch("http://localhost:54000/api/data/live", {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const data = await res.json();
        setTestoIp("localhost");
        localStorage.setItem("testoIp", "localhost");
        setWifiStatus("connected");
        applyLiveData(data);
        toast({ title: "Testo Connected!", description: "Auto-connected to Testo Smart app on this device." });
        return true;
      }
    } catch {
    }
    return false;
  }, [applyLiveData, toast]);

  const launchTestoApp = useCallback(() => {
    setA2aStatus("launched");
    setTestoLaunched(true);
    const testoUrl = "testosmartprobes://start?bundleid=com.absolutebestair.hvacpro&userinfo=0";

    if ((window as any).__launchTestoNative) {
      (window as any).__launchTestoNative(testoUrl);
    } else {
      window.location.href = testoUrl;
    }

    const handleLaunchFailed = () => {
      setA2aStatus("needs-export");
      setTestoLaunched(false);
      toast({ title: "Could not open Testo Smart", description: "Make sure the Testo Smart app is installed on this device.", variant: "destructive" });
    };
    window.addEventListener("testo-launch-failed", handleLaunchFailed, { once: true });
    setTimeout(() => window.removeEventListener("testo-launch-failed", handleLaunchFailed), 5000);
  }, [toast]);

  const fetchTestoOnReturn = useCallback(async () => {
    setA2aStatus("fetching");
    setFetchingOnReturn(true);
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch("http://localhost:54000/api/data/live", {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const data = await res.json();
        applyLiveData(data);
        setWifiStatus("connected");
        setTestoIp("localhost");
        setA2aStatus("success");
        toast({ title: "Testo Data Received!", description: "Measurements imported from Testo Smart app." });
        setFetchingOnReturn(false);
        return;
      }
    } catch (_e) {
    }
    setA2aStatus("needs-export");
    setFetchingOnReturn(false);
  }, [applyLiveData, toast]);

  const returnHandledRef = useRef(false);
  useEffect(() => {
    if (!testoLaunched) return;
    returnHandledRef.current = false;
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && !returnHandledRef.current) {
        returnHandledRef.current = true;
        setTestoLaunched(false);
        setTimeout(() => fetchTestoOnReturn(), 1500);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [testoLaunched, fetchTestoOnReturn]);

  const autoDiscover = useCallback(async () => {
    setScanning(true);
    setScanResults([]);
    setWifiError("");

    const foundLocal = await tryLocalhost();
    if (foundLocal) {
      setScanning(false);
      return;
    }

    const subnets = ["192.168.1", "192.168.0", "10.0.0"];
    const allResults: { ip: string; devices: Record<string, any> }[] = [];
    try {
      for (const subnet of subnets) {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 15000);
          const res = await fetch(resolveUrl(`/api/testo/discover?subnet=${subnet}`), { signal: controller.signal });
          clearTimeout(timeout);
          const data = await res.json();
          if (data.found && data.found.length > 0) {
            allResults.push(...data.found);
          }
        } catch {
        }
        if (allResults.length > 0) break;
      }
      setScanResults(allResults);
      if (allResults.length === 1) {
        setTestoIp(allResults[0].ip);
        localStorage.setItem("testoIp", allResults[0].ip);
        setWifiStatus("connected");
        applyLiveData(allResults[0].devices);
        toast({ title: "Testo Found!", description: `Auto-detected Testo Smart at ${allResults[0].ip}` });
      } else if (allResults.length > 1) {
        toast({ title: "Multiple Devices Found", description: `Found ${allResults.length} Testo devices. Select one below.` });
      } else {
        setWifiStatus("error");
        setWifiError("No Testo Smart app found. Make sure the Testo Smart app is open with probes connected. If on the same phone, check that the app is running in the background.");
      }
    } catch (err: any) {
      setWifiStatus("error");
      setWifiError("Network scan failed: " + (err.message || "Unknown error"));
    }
    setScanning(false);
  }, [applyLiveData, toast, tryLocalhost]);

  const bleScanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const testoActiveRef = useRef(false);
  const testoFailCountRef = useRef(0);

  const pollTestoLiveLoop = useCallback(async () => {
    if (!testoActiveRef.current) return;
    try {
      const data = await fetchTestoLiveData();
      if (data && testoActiveRef.current) {
        const parsed = parseTestoLiveReadings(data);
        setTestoLiveProbes(parsed.probes);
        setTestoLiveStatus("connected");
        testoFailCountRef.current = 0;
        if (autoApplyRef.current && parsed.probes.length > 0) {
          autoApplyRef.current(parsed.probes);
        }
        if (testoActiveRef.current) {
          testoLiveRef.current = setTimeout(pollTestoLiveLoop, 2000) as any;
        }
      } else if (testoActiveRef.current) {
        testoFailCountRef.current++;
        if (testoFailCountRef.current >= 5) {
          setTestoLiveStatus("unavailable");
          setTestoLivePolling(false);
          testoActiveRef.current = false;
        } else {
          setTestoLiveStatus("checking");
          testoLiveRef.current = setTimeout(pollTestoLiveLoop, 3000) as any;
        }
      }
    } catch (err) {
      if (testoActiveRef.current) {
        testoFailCountRef.current++;
        if (testoFailCountRef.current >= 5) {
          setTestoLiveStatus("unavailable");
          setTestoLivePolling(false);
          testoActiveRef.current = false;
        } else {
          testoLiveRef.current = setTimeout(pollTestoLiveLoop, 3000) as any;
        }
      }
    }
  }, []);

  const startTestoLivePolling = useCallback(async () => {
    setTestoLiveStatus("checking");
    const data = await fetchTestoLiveData();
    if (!data) {
      setTestoLiveStatus("unavailable");
      return;
    }
    const parsed = parseTestoLiveReadings(data);
    setTestoLiveProbes(parsed.probes);
    setTestoLiveStatus("connected");
    setTestoLivePolling(true);
    testoActiveRef.current = true;
    testoFailCountRef.current = 0;
    if (autoApplyRef.current && parsed.probes.length > 0) {
      autoApplyRef.current(parsed.probes);
    }

    if (testoLiveRef.current) clearTimeout(testoLiveRef.current as any);
    testoLiveRef.current = setTimeout(pollTestoLiveLoop, 2000) as any;
  }, [pollTestoLiveLoop]);

  const stopTestoLivePolling = useCallback(() => {
    testoActiveRef.current = false;
    setTestoLivePolling(false);
    setTestoLiveStatus("idle");
    if (testoLiveRef.current) {
      clearTimeout(testoLiveRef.current as any);
      testoLiveRef.current = null;
    }
  }, []);

  const applyTestoLiveReadings = useCallback((probeReadings: Record<string, number | string>, model: string, targetOverride?: "return" | "supply" | "outdoor") => {
    const mapped = mapTestoReadingsToFields(probeReadings, model);
    const isDiffPressure = model.includes("510") || model.includes("512") || mapped.totalExternalStaticPressure != null;
    if (isDiffPressure && mapped.totalExternalStaticPressure != null) {
      const inH2O = mapped.totalExternalStaticPressure;
      delete mapped.totalExternalStaticPressure;
      if (staticTarget === "supply" && !supplyStaticLocked) {
        mapped.supplyStaticPressure = inH2O;
      } else if (staticTarget === "return" && !returnStaticLocked) {
        mapped.returnStaticPressure = inH2O;
      }
      const s = mapped.supplyStaticPressure ?? form.getValues("supplyStaticPressure");
      const r = mapped.returnStaticPressure ?? form.getValues("returnStaticPressure");
      if (s != null && r != null) {
        mapped.totalExternalStaticPressure = Math.round((Math.abs(Number(s)) + Math.abs(Number(r))) * 1000) / 1000;
      }
    }
    const isHygrometer = model.includes("605") || model.includes("610") || model.includes("635");
    const isAnemometer = model.includes("405") || model.includes("410") || model.includes("416") || model.includes("417") || model.includes("440") || model.includes("420");
    if ((isHygrometer || isAnemometer) && !dimPromptedRef.current) {
      const rw = form.getValues("returnOpeningWidth");
      const rh = form.getValues("returnOpeningHeight");
      const sw = form.getValues("supplyOpeningWidth");
      const sh = form.getValues("supplyOpeningHeight");
      if (!rw && !rh && !sw && !sh) {
        dimPromptedRef.current = true;
        setDimDialogOpen(true);
      }
    }
    const effectiveTarget = targetOverride || hygroTarget;
    if (isHygrometer || isAnemometer) {
      const tempKey = mapped.outdoorAirTemp != null ? "outdoorAirTemp"
        : mapped.returnTemp != null ? "returnTemp"
        : mapped.supplyTemp != null ? "supplyTemp"
        : mapped.suctionLineTemp != null ? "suctionLineTemp"
        : mapped.liquidLineTemp != null ? "liquidLineTemp"
        : null;
      const rhKey = mapped.weatherHumidity != null ? "weatherHumidity"
        : mapped.returnRh != null ? "returnRh"
        : mapped.supplyRh != null ? "supplyRh"
        : null;
      const velKey = (mapped as any).airVelocityFpm != null ? "airVelocityFpm" : null;
      if (effectiveTarget === "return" && !returnHygroLocked) {
        if (tempKey) { mapped.returnTemp = mapped[tempKey]; if (tempKey !== "returnTemp") delete mapped[tempKey]; }
        if (rhKey) { mapped.returnRh = mapped[rhKey] as number; if (rhKey !== "returnRh") delete mapped[rhKey]; }
        if (velKey) {
          mapped.returnVelocityFpm = (mapped as any)[velKey]; delete (mapped as any)[velKey];
          const w = Number(form.getValues("returnOpeningWidth") || 0);
          const h = Number(form.getValues("returnOpeningHeight") || 0);
          if (w > 0 && h > 0) mapped.returnCfm = Math.round(mapped.returnVelocityFpm * (w * h) / 144);
        }
        delete mapped.dewPoint;
      } else if (effectiveTarget === "supply" && !supplyHygroLocked) {
        if (tempKey) { mapped.supplyTemp = mapped[tempKey]; if (tempKey !== "supplyTemp") delete mapped[tempKey]; }
        if (rhKey) { mapped.supplyRh = mapped[rhKey] as number; if (rhKey !== "supplyRh") delete mapped[rhKey]; }
        if (velKey) {
          mapped.supplyVelocityFpm = (mapped as any)[velKey]; delete (mapped as any)[velKey];
          const w = Number(form.getValues("supplyOpeningWidth") || 0);
          const h = Number(form.getValues("supplyOpeningHeight") || 0);
          if (w > 0 && h > 0) mapped.supplyCfm = Math.round(mapped.supplyVelocityFpm * (w * h) / 144);
        }
        delete mapped.dewPoint;
      } else if (effectiveTarget === "outdoor") {
        if (tempKey && tempKey !== "outdoorAirTemp") { mapped.outdoorAirTemp = mapped[tempKey]; delete mapped[tempKey]; }
        if (velKey) delete (mapped as any)[velKey];
      }
    }
    if (applyImportToFormRef.current) {
      const count = applyImportToFormRef.current(mapped);
      const sideNote = isDiffPressure ? ` (${staticTarget} side)` : (isHygrometer || isAnemometer) ? ` (${effectiveTarget} side)` : "";
      toast({
        title: "Live Readings Applied",
        description: `${count} fields updated from Testo Smart probe.${sideNote}`,
      });
    }
  }, [toast, staticTarget, supplyStaticLocked, returnStaticLocked, hygroTarget, returnHygroLocked, supplyHygroLocked, form]);

  autoApplyRef.current = (probes) => {
    if (!applyImportToFormRef.current) return;
    const mapping = probeMappingRef.current;
    for (const probe of probes) {
      const target = mapping[probe.serial];
      if (!target) continue;
      const mapped = mapTestoReadingsToFields(probe.readings, probe.model);
      const isDiffPressure = probe.model.includes("510") || probe.model.includes("512") || mapped.totalExternalStaticPressure != null;
      if (isDiffPressure && mapped.totalExternalStaticPressure != null) {
        const inH2O = mapped.totalExternalStaticPressure;
        delete mapped.totalExternalStaticPressure;
        if (staticTarget === "supply" && !supplyStaticLocked) {
          mapped.supplyStaticPressure = inH2O;
        } else if (staticTarget === "return" && !returnStaticLocked) {
          mapped.returnStaticPressure = inH2O;
        }
        const s = mapped.supplyStaticPressure ?? form.getValues("supplyStaticPressure");
        const r = mapped.returnStaticPressure ?? form.getValues("returnStaticPressure");
        if (s != null && r != null) {
          mapped.totalExternalStaticPressure = Math.round((Math.abs(Number(s)) + Math.abs(Number(r))) * 1000) / 1000;
        }
      }
      const isHygrometer = probe.model.includes("605") || probe.model.includes("610") || probe.model.includes("635");
      const isAnemometer = probe.model.includes("405") || probe.model.includes("410") || probe.model.includes("416") || probe.model.includes("417") || probe.model.includes("440") || probe.model.includes("420");
      if (isHygrometer || isAnemometer) {
        const tempKey = mapped.outdoorAirTemp != null ? "outdoorAirTemp"
          : mapped.returnTemp != null ? "returnTemp"
          : mapped.supplyTemp != null ? "supplyTemp"
          : mapped.suctionLineTemp != null ? "suctionLineTemp"
          : mapped.liquidLineTemp != null ? "liquidLineTemp"
          : null;
        const rhKey = mapped.weatherHumidity != null ? "weatherHumidity"
          : mapped.returnRh != null ? "returnRh"
          : mapped.supplyRh != null ? "supplyRh"
          : null;
        const velKey = (mapped as any).airVelocityFpm != null ? "airVelocityFpm" : null;
        if (target === "return" && !returnHygroLocked) {
          if (tempKey) { mapped.returnTemp = mapped[tempKey]; if (tempKey !== "returnTemp") delete mapped[tempKey]; }
          if (rhKey) { mapped.returnRh = mapped[rhKey] as number; if (rhKey !== "returnRh") delete mapped[rhKey]; }
          if (velKey) {
            mapped.returnVelocityFpm = (mapped as any)[velKey]; delete (mapped as any)[velKey];
            const w = Number(form.getValues("returnOpeningWidth") || 0);
            const h = Number(form.getValues("returnOpeningHeight") || 0);
            if (w > 0 && h > 0) mapped.returnCfm = Math.round(mapped.returnVelocityFpm * (w * h) / 144);
          }
          delete mapped.dewPoint;
        } else if (target === "supply" && !supplyHygroLocked) {
          if (tempKey) { mapped.supplyTemp = mapped[tempKey]; if (tempKey !== "supplyTemp") delete mapped[tempKey]; }
          if (rhKey) { mapped.supplyRh = mapped[rhKey] as number; if (rhKey !== "supplyRh") delete mapped[rhKey]; }
          if (velKey) {
            mapped.supplyVelocityFpm = (mapped as any)[velKey]; delete (mapped as any)[velKey];
            const w = Number(form.getValues("supplyOpeningWidth") || 0);
            const h = Number(form.getValues("supplyOpeningHeight") || 0);
            if (w > 0 && h > 0) mapped.supplyCfm = Math.round(mapped.supplyVelocityFpm * (w * h) / 144);
          }
          delete mapped.dewPoint;
        } else if (target === "outdoor") {
          if (tempKey && tempKey !== "outdoorAirTemp") { mapped.outdoorAirTemp = mapped[tempKey]; delete mapped[tempKey]; }
          if (velKey) delete (mapped as any)[velKey];
        }
      }
      applyImportToFormRef.current(mapped);
    }
  };

  const startBleScan = useCallback(async () => {
    setBleScanning(true);
    setBleDevices([]);
    setBleError("");
    try {
      console.log("[BLE UI] Starting scan...");
      await scanForDevices((probe) => {
        console.log("[BLE UI] Device found:", probe.name, probe.model, probe.rssi);
        setBleDevices((prev) => {
          if (prev.find((p) => p.deviceId === probe.deviceId)) return prev;
          return [...prev, probe];
        });
        const hasVelocity = probe.model.includes("605") || probe.model.includes("405") || probe.model.includes("410") || probe.model.includes("416") || probe.model.includes("417") || probe.model.includes("440") || probe.model.includes("420");
        if (hasVelocity && !dimPromptedRef.current) {
          const rw = form.getValues("returnOpeningWidth");
          const rh = form.getValues("returnOpeningHeight");
          const sw = form.getValues("supplyOpeningWidth");
          const sh = form.getValues("supplyOpeningHeight");
          if (!rw && !rh && !sw && !sh) {
            dimPromptedRef.current = true;
            setDimDialogOpen(true);
          }
        }
      }, 15000);
      bleScanTimerRef.current = setTimeout(() => {
        console.log("[BLE UI] Scan timer expired, stopping");
        setBleScanning(false);
      }, 15500);
    } catch (err: any) {
      const errorMsg = err.message || "Bluetooth scan failed";
      console.error("[BLE UI] Scan error:", errorMsg);
      setBleError(errorMsg);
      setBleScanning(false);
    }
  }, []);

  const stopBleScan = useCallback(() => {
    console.log("[BLE UI] Stop button pressed, forcing scanning=false");
    setBleScanning(false);
    if (bleScanTimerRef.current) {
      clearTimeout(bleScanTimerRef.current);
      bleScanTimerRef.current = null;
    }
    stopScan().catch((e) => console.warn("[BLE UI] Stop error:", e));
  }, []);

  const handleBleConnect = useCallback(async (probe: TestoProbe) => {
    setBleConnecting(probe.deviceId);
    setBleError("");
    try {
      // Stop scanning before connecting - iOS requires this
      console.log("[BLE UI] Stopping scan before connect...");
      await stopScan();
      setBleScanning(false);
      if (bleScanTimerRef.current) {
        clearTimeout(bleScanTimerRef.current);
        bleScanTimerRef.current = null;
      }

      console.log("[BLE UI] Attempting connect to", probe.name, probe.deviceId);
      const success = await connectToProbe(probe.deviceId);
      if (success) {
        const connectedProbe = { ...probe, connected: true };
        setBleConnected((prev) => [...prev.filter((p) => p.deviceId !== probe.deviceId), connectedProbe]);
        console.log("[BLE UI] Connected! Quick service discovery...");
        const services = await discoverServices(probe.deviceId);
        console.log("[BLE UI] Found", services.length, "services:", JSON.stringify(services));

        // Try to quickly read any readable characteristics before probe times out
        const readData: Record<string, string> = {};
        for (const svc of services) {
          for (const charUuid of svc.characteristics) {
            try {
              const data = await readCharacteristic(probe.deviceId, svc.service, charUuid);
              if (data && data.byteLength > 0) {
                const bytes = new Uint8Array(data.buffer);
                const hex = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join(' ');
                console.log(`[BLE READ] ${svc.service}/${charUuid}: [${hex}] (${data.byteLength} bytes)`);
                readData[`${svc.service.substring(0,8)}/${charUuid.substring(0,8)}`] = hex;
              }
            } catch (e: any) {
              console.log(`[BLE READ] Cannot read ${charUuid.substring(0,8)}: ${e?.message?.substring(0,50) || 'failed'}`);
            }
          }
        }

        const dataPoints = Object.keys(readData).length;
        connectedProbe.readings = { services: services.length, dataPoints };
        toast({
          title: "Probe Connected!",
          description: `Connected to ${probe.name}. Read ${dataPoints} data points from ${services.length} services.`,
        });
      } else {
        setBleError(`Could not connect to ${probe.name}. Make sure the probe is powered on, nearby, and not connected to another app (like Testo Smart).`);
      }
    } catch (err: any) {
      console.error("[BLE UI] Connect error:", err);
      setBleError(err.message || `Connection to ${probe.name} failed`);
    }
    setBleConnecting(null);
  }, [toast]);

  const handleBleDisconnect = useCallback(async (deviceId: string) => {
    await disconnectProbe(deviceId);
    setBleConnected((prev) => prev.filter((p) => p.deviceId !== deviceId));
    toast({ title: "Probe Disconnected" });
  }, [toast]);

  useEffect(() => {
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
      testoActiveRef.current = false;
      if (testoLiveRef.current) {
        clearTimeout(testoLiveRef.current as any);
        testoLiveRef.current = null;
      }
    };
  }, []);

  const handleTestoImport = () => {
    const data = testoData.trim();
    if (!data) {
      toast({ title: "No Data", description: "Paste Testo TJF/JSON data or base64-encoded data from the Testo app.", variant: "destructive" });
      return;
    }

    const tjfResult = parseTestoTjf(data);
    if (tjfResult) {
      applyImportToForm(tjfResult.reading);
      setImportResult({ fields: tjfResult.fieldCount, devices: tjfResult.devices, refrigerant: tjfResult.refrigerant });
      toast({ title: "Testo Data Imported", description: `Loaded ${tjfResult.fieldCount} measurements from TJF data.` });
      return;
    }

    const reading = parseTestoJson(data);
    if (reading) {
      const count = applyImportToForm(reading);
      setImportResult({ fields: count });
      toast({ title: "Data Imported", description: `Loaded ${count} measurements into the form.` });
      return;
    }

    toast({ title: "Invalid Data", description: "Could not parse the data. Accepts Testo TJF format (from App2App), raw JSON, or base64-encoded JSON.", variant: "destructive" });
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      if (!text) return;

      if (file.name.endsWith(".tjf") || file.name.endsWith(".json")) {
        const tjfResult = parseTestoTjf(text);
        if (tjfResult) {
          applyImportToForm(tjfResult.reading);
          setImportResult({ fields: tjfResult.fieldCount, devices: tjfResult.devices, refrigerant: tjfResult.refrigerant });
          toast({ title: "TJF File Imported", description: `Loaded ${tjfResult.fieldCount} measurements from ${file.name}` });
          return;
        }
        const reading = parseTestoJson(text);
        if (reading) {
          const count = applyImportToForm(reading);
          setImportResult({ fields: count });
          toast({ title: "JSON Imported", description: `Loaded ${count} measurements from ${file.name}` });
          return;
        }
      }

      const csvReading = parseTestoCsv(text);
      if (csvReading) {
        const count = applyImportToForm(csvReading);
        setImportResult({ fields: count });
        toast({ title: "CSV Imported", description: `Loaded ${count} measurements from ${file.name}` });
        return;
      }

      toast({ title: "Import Failed", description: `Could not parse ${file.name}. Supported: .tjf, .json, .csv`, variant: "destructive" });
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const onSubmit = (data: InsertReading) => {
    if (!data.sessionId) {
      toast({ title: "Select Session", description: "Please select a test session first.", variant: "destructive" });
      return;
    }
    saveMutation.mutate(data);
  };

  const numField = (name: keyof InsertReading, label: string, placeholder: string, unit: string) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel className="text-xs">{label}</FormLabel>
          <FormControl>
            <div className="relative">
              <Input
                type="number"
                step="0.1"
                placeholder={placeholder}
                {...field}
                value={field.value ?? ""}
                onChange={(e) => field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))}
                data-testid={`input-${name}`}
                className="pr-12"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">
                {unit}
              </span>
            </div>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight" data-testid="text-readings-title">
            {readingMode === "combustion" ? "Combustion Analysis" : readingMode === "quick_check" ? "Quick Check" : "Live Readings"}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {readingMode === "combustion"
              ? "Flue gas, CO, efficiency & draft measurements"
              : readingMode === "quick_check"
              ? "Non-invasive diagnostics — no gauge hookup required"
              : "Enter measurement data manually or import from Testo Smart"}
          </p>
        </div>

        <div className="flex gap-2">
          <Button
            type="button"
            variant={readingMode === "full" ? "default" : "outline"}
            size="sm"
            onClick={() => setReadingMode("full")}
            data-testid="button-mode-full"
          >
            <Gauge className="w-3.5 h-3.5 mr-1.5" />
            Full Diagnostic
          </Button>
          <Button
            type="button"
            variant={readingMode === "quick_check" ? "default" : "outline"}
            size="sm"
            onClick={() => setReadingMode("quick_check")}
            data-testid="button-mode-quick-check"
          >
            <Thermometer className="w-3.5 h-3.5 mr-1.5" />
            Quick Check
          </Button>
          <Button
            type="button"
            variant={readingMode === "combustion" ? "default" : "outline"}
            size="sm"
            onClick={() => setReadingMode("combustion")}
            data-testid="button-mode-combustion"
            className={readingMode === "combustion" ? "bg-orange-600 hover:bg-orange-700 text-white" : ""}
          >
            <Flame className="w-3.5 h-3.5 mr-1.5" />
            Combustion
          </Button>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">

        {readingMode === "full" && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Upload className="w-4 h-4 text-primary" />
              Import from Testo Smart
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-4 space-y-4">
            {importResult && (
              <Alert className="border-green-500/50 bg-green-50 dark:bg-green-950/20">
                <CheckCircle2 className="h-4 w-4 text-green-600" />
                <AlertDescription className="text-green-700 dark:text-green-400">
                  Imported {importResult.fields} measurement fields
                  {importResult.devices && importResult.devices.length > 0 && (
                    <> from {importResult.devices.join(", ")}</>
                  )}
                  {importResult.refrigerant && (
                    <> (Refrigerant: {importResult.refrigerant})</>
                  )}
                </AlertDescription>
              </Alert>
            )}
            <Tabs defaultValue="testo" className="w-full">
              <TabsList className="grid w-full grid-cols-6">
                <TabsTrigger value="testo" data-testid="tab-import-testo">
                  <ArrowLeftRight className="w-3 h-3 mr-1" /> Testo
                </TabsTrigger>
                <TabsTrigger value="fieldpiece" data-testid="tab-import-fieldpiece">
                  <Bluetooth className="w-3 h-3 mr-1" /> FP
                </TabsTrigger>
                <TabsTrigger value="ble" data-testid="tab-import-ble">
                  <Bluetooth className="w-3 h-3 mr-1" /> BLE
                </TabsTrigger>
                <TabsTrigger value="quick" data-testid="tab-import-quick">
                  <Gauge className="w-3 h-3 mr-1" /> Manual
                </TabsTrigger>
                <TabsTrigger value="file" data-testid="tab-import-file">
                  <FileUp className="w-3 h-3 mr-1" /> File
                </TabsTrigger>
                <TabsTrigger value="paste" data-testid="tab-import-paste">
                  <Upload className="w-3 h-3 mr-1" /> Paste
                </TabsTrigger>
              </TabsList>

              <TabsContent value="testo" className="space-y-3 mt-3">
                <p className="text-xs text-muted-foreground">
                  Import measurements from Testo Smart. Choose the method that matches your probe connection.
                </p>

                <div className="rounded-md border p-4 space-y-4">
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <Wifi className="w-4 h-4 text-blue-500" />
                      <p className="text-xs font-semibold">WiFi Probes (860i, 440, etc.)</p>
                    </div>
                    <div className="rounded-md bg-muted/30 p-3 space-y-2">
                      <div className="flex items-start gap-2">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-blue-500/10 text-blue-500 font-bold text-[10px] shrink-0 mt-0.5">1</div>
                        <p className="text-xs text-muted-foreground">Take your measurement in Testo Smart</p>
                      </div>
                      <div className="flex items-start gap-2">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-blue-500/10 text-blue-500 font-bold text-[10px] shrink-0 mt-0.5">2</div>
                        <p className="text-xs text-muted-foreground">Tap <strong>Export</strong> at the bottom of the measurement screen</p>
                      </div>
                      <div className="flex items-start gap-2">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-blue-500/10 text-blue-500 font-bold text-[10px] shrink-0 mt-0.5">3</div>
                        <p className="text-xs text-muted-foreground">Choose <strong>HVAC Pro</strong> from the share sheet — data imports automatically</p>
                      </div>
                    </div>
                  </div>

                  <div className="border-t pt-4">
                    <div className="flex items-center gap-2 mb-2">
                      <Smartphone className="w-4 h-4 text-green-500" />
                      <p className="text-xs font-semibold">Bluetooth Probes (549i, 550i, 557, 115i, 605i, 510i, 405i, 440)</p>
                    </div>
                    <div className="rounded-md bg-muted/30 p-3 space-y-2 mb-3">
                      <div className="flex items-start gap-2">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-green-500/10 text-green-500 font-bold text-[10px] shrink-0 mt-0.5">1</div>
                        <p className="text-xs text-muted-foreground">Tap the button below to open Testo Smart in A2A mode</p>
                      </div>
                      <div className="flex items-start gap-2">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-green-500/10 text-green-500 font-bold text-[10px] shrink-0 mt-0.5">2</div>
                        <p className="text-xs text-muted-foreground">Take your measurement, then tap <strong>Back to app</strong> — data transfers automatically</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={launchTestoApp}
                      disabled={a2aStatus === "launched" || a2aStatus === "fetching"}
                      className="w-full"
                      data-testid="button-launch-testo"
                    >
                      {a2aStatus === "launched" || a2aStatus === "fetching" ? (
                        <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                      ) : (
                        <Smartphone className="w-4 h-4 mr-2" />
                      )}
                      {a2aStatus === "launched" ? "Waiting for Testo Smart..." : a2aStatus === "fetching" ? "Receiving data..." : "Open Testo Smart (Bluetooth)"}
                      {a2aStatus === "idle" && <ExternalLink className="w-3 h-3 ml-2 opacity-50" />}
                    </Button>
                  </div>
                </div>

                {a2aStatus === "success" && (
                  <Alert className="border-green-500/50 bg-green-50 dark:bg-green-950/20">
                    <CheckCircle2 className="h-4 w-4 text-green-600" />
                    <AlertDescription className="text-green-700 dark:text-green-400 text-xs">
                      Testo measurements received and applied to the form below. Select a session and save when ready.
                    </AlertDescription>
                  </Alert>
                )}

                {pendingImage && (
                  <Alert className="border-blue-500/50 bg-blue-50 dark:bg-blue-950/20">
                    <Info className="h-4 w-4 text-blue-600" />
                    <AlertDescription className="text-blue-700 dark:text-blue-400 text-xs">
                      <div className="flex items-start gap-3">
                        <img
                          src={`data:image/${pendingImage.fileType};base64,${pendingImage.imageData}`}
                          alt={pendingImage.fileName}
                          className="w-20 h-20 object-cover rounded border shrink-0"
                          data-testid="img-pending-thermal"
                        />
                        <div className="flex-1 space-y-2">
                          <p className="font-medium">{pendingImage.fileName}</p>
                          <p className="text-[10px] opacity-70">Select a session and tap Save to attach this thermal image.</p>
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            className="w-full"
                            disabled={!form.getValues("sessionId") || savingImage}
                            onClick={async () => {
                              const sessionId = form.getValues("sessionId");
                              if (!sessionId || !pendingImage) return;
                              setSavingImage(true);
                              try {
                                await apiRequest("POST", `/api/sessions/${sessionId}/images`, {
                                  fileName: pendingImage.fileName,
                                  fileType: pendingImage.fileType,
                                  imageData: pendingImage.imageData,
                                  source: "testo",
                                });
                                queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId, "images"] });
                                toast({ title: "Image Saved!", description: `${pendingImage.fileName} attached to session.` });
                                setPendingImage(null);
                              } catch (err: any) {
                                toast({ title: "Save Failed", description: err.message, variant: "destructive" });
                              } finally {
                                setSavingImage(false);
                              }
                            }}
                            data-testid="button-save-thermal-image"
                          >
                            <Save className="w-3 h-3 mr-1" />
                            {savingImage ? "Saving..." : form.getValues("sessionId") ? "Save Image to Session" : "Select a Session First"}
                          </Button>
                        </div>
                      </div>
                    </AlertDescription>
                  </Alert>
                )}

                {a2aStatus === "needs-export" && (
                  <Alert>
                    <Info className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                      A2A callback not received. For WiFi probes, use the <strong>Export</strong> button in Testo Smart and share to HVAC Pro.
                      For Bluetooth probes, make sure to tap <strong>Back to app</strong> after your measurement.
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full mt-2"
                        onClick={() => setA2aStatus("idle")}
                        data-testid="button-retry-testo"
                      >
                        <RefreshCw className="w-3 h-3 mr-1" /> Try Again
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}

                {(a2aStatus === "success" || importResult) && Object.keys(liveDevices).length > 0 && (
                  <div className="rounded-md border p-3 space-y-2 bg-muted/30">
                    {Object.entries(liveDevices).map(([serial, device]) => {
                      if (serial === "AppVersion" || typeof device !== "object") return null;
                      return (
                        <div key={serial} className="text-xs space-y-1">
                          <div className="font-medium flex items-center gap-2">
                            <Thermometer className="w-3 h-3 text-primary" />
                            {device.DeviceId || "Unknown"} <span className="text-muted-foreground">#{serial}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 pl-5 text-muted-foreground">
                            {Object.entries(device as Record<string, string>).map(([key, val]) => {
                              if (key === "DeviceId" || key === "Serial") return null;
                              return (
                                <div key={key} data-testid={`live-${serial}-${key}`}>
                                  <span className="text-foreground">{key}:</span> {val}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    Uses Testo's official App-to-App protocol (<code className="text-[10px]">testosmartprobes://</code>).
                    For fully automatic data return, install HVAC Pro as a native Android app from the <code className="text-[10px]">android/</code> project folder.
                    All readings auto-convert from metric to imperial.
                  </AlertDescription>
                </Alert>
              </TabsContent>

              <TabsContent value="fieldpiece" className="space-y-3 mt-3">
                <p className="text-xs text-muted-foreground">
                  Connect to Fieldpiece wireless instruments via Bluetooth. SMAN manifolds, wireless probes (SDP2, SDT2, SAX5), and clamp meters are supported.
                </p>

                <div className="rounded-md border p-4 space-y-4">
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <Bluetooth className="w-4 h-4 text-orange-500" />
                      <p className="text-xs font-semibold">Fieldpiece Job Link Wireless Instruments</p>
                    </div>
                    <div className="rounded-md bg-muted/30 p-3 space-y-2">
                      <div className="flex items-start gap-2">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-orange-500/10 text-orange-500 font-bold text-[10px] shrink-0 mt-0.5">1</div>
                        <p className="text-xs text-muted-foreground">Turn on your Fieldpiece instrument (SMAN, SDP2, SDT2, etc.)</p>
                      </div>
                      <div className="flex items-start gap-2">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-orange-500/10 text-orange-500 font-bold text-[10px] shrink-0 mt-0.5">2</div>
                        <p className="text-xs text-muted-foreground">Go to the <strong>Live Gauges</strong> session and tap <strong>Fieldpiece Live</strong></p>
                      </div>
                      <div className="flex items-start gap-2">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-orange-500/10 text-orange-500 font-bold text-[10px] shrink-0 mt-0.5">3</div>
                        <p className="text-xs text-muted-foreground">The app scans for nearby Fieldpiece devices and connects automatically</p>
                      </div>
                      <div className="flex items-start gap-2">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-orange-500/10 text-orange-500 font-bold text-[10px] shrink-0 mt-0.5">4</div>
                        <p className="text-xs text-muted-foreground">Assign each probe to the correct measurement (suction, liquid, etc.)</p>
                      </div>
                    </div>
                  </div>

                  <div className="border-t pt-3">
                    <p className="text-xs font-semibold mb-2">Supported Instruments</p>
                    <div className="grid grid-cols-2 gap-1.5 text-[10px] text-muted-foreground">
                      <div><strong>Manifolds:</strong> SMAN480, 460, 380, 360</div>
                      <div><strong>Pressure:</strong> SDP2, SRP2, SDMN6</div>
                      <div><strong>Temperature:</strong> SDT2, SDT1, SPK2, SMDK7</div>
                      <div><strong>Psychrometer:</strong> SAX5, SAX3</div>
                      <div><strong>Anemometer:</strong> STA2, STA1</div>
                      <div><strong>Electrical:</strong> SC680, SC480, SC260</div>
                    </div>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="ble" className="space-y-3 mt-3">
                <div className="rounded-md border border-blue-500/30 bg-blue-50/50 dark:bg-blue-950/20 p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Smartphone className="w-4 h-4 text-blue-600" />
                      <p className="text-xs font-semibold">Testo Smart App Live Bridge</p>
                    </div>
                    {testoLiveStatus === "connected" && (
                      <span className="flex items-center gap-1 text-[10px] text-green-600 font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                        Live
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    Connect your probes in the <strong>Testo Smart</strong> app first, then tap below to pull live readings directly into your form. The Testo app handles the BLE connection — we grab the data via its local API.
                  </p>
                  <Button
                    type="button"
                    variant={testoLivePolling ? "destructive" : "default"}
                    className="w-full"
                    onClick={testoLivePolling ? stopTestoLivePolling : startTestoLivePolling}
                    disabled={testoLiveStatus === "checking"}
                    data-testid="button-testo-live"
                  >
                    {testoLiveStatus === "checking" ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Connecting to Testo Smart...</>
                    ) : testoLivePolling ? (
                      <><RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Streaming Live — Tap to Stop</>
                    ) : (
                      <><Wifi className="w-4 h-4 mr-2" /> Get Live Readings from Testo Smart</>
                    )}
                  </Button>

                  {testoLiveStatus === "unavailable" && (
                    <Alert variant="destructive">
                      <WifiOff className="h-4 w-4" />
                      <AlertDescription className="text-xs">
                        Could not reach the Testo Smart app. Make sure you have the <strong>testo Smart</strong> app (not the old "Smart Probes" app) running with probes connected.
                      </AlertDescription>
                    </Alert>
                  )}

                  {testoLiveProbes.length > 0 && (
                    <div className="space-y-2">
                      {testoLiveProbes.map((probe) => {
                        const needsMapping = ["605","610","635","405","410","416","417","440","420"].some(m => probe.model.includes(m));
                        const currentMapping = probeMapping[probe.serial] || hygroTarget;
                        return (
                        <div key={probe.serial} className="rounded-md border bg-white dark:bg-black/20 p-3 space-y-2" data-testid={`testo-live-probe-${probe.serial}`}>
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-xs font-semibold">{probe.label}</p>
                              <p className="text-[10px] text-muted-foreground">SN: {probe.serial}</p>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => applyTestoLiveReadings(probe.readings, probe.model, probeMapping[probe.serial])}
                              data-testid={`button-apply-testo-live-${probe.serial}`}
                            >
                              <ArrowLeftRight className="w-3 h-3 mr-1" /> Apply
                            </Button>
                          </div>
                          {needsMapping && (
                            <div className="flex gap-1">
                              {(["return", "supply", "outdoor"] as const).map(t => (
                                <Button
                                  key={t}
                                  type="button"
                                  size="sm"
                                  variant={currentMapping === t ? "default" : "outline"}
                                  className={`h-6 text-[10px] flex-1 ${currentMapping === t ? (t === "return" ? "bg-blue-600 hover:bg-blue-700" : t === "supply" ? "bg-orange-600 hover:bg-orange-700" : "bg-green-600 hover:bg-green-700") : ""}`}
                                  onClick={() => setProbeMapping(prev => ({ ...prev, [probe.serial]: t }))}
                                  data-testid={`button-probe-map-${probe.serial}-${t}`}
                                >
                                  {t === "return" ? "Return" : t === "supply" ? "Supply" : "Outdoor"}
                                </Button>
                              ))}
                            </div>
                          )}
                          <div className="grid grid-cols-2 gap-1">
                            {Object.entries(probe.readings)
                              .filter(([k]) => k.endsWith("_display"))
                              .map(([k, v]) => (
                                <div key={k} className="text-[10px] bg-muted/30 rounded px-2 py-1">
                                  <span className="text-muted-foreground">{k.replace("_display", "")}:</span>{" "}
                                  <span className="font-mono font-medium">{String(v)}</span>
                                </div>
                              ))}
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <p className="text-xs text-muted-foreground mt-2">
                  Or scan for probes directly via Bluetooth Low Energy (experimental):
                </p>

                {!isCapacitorNative() && (
                  <Alert>
                    <BluetoothOff className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                      Direct Bluetooth requires the native iOS app. Use the <strong>Testo Smart Live Bridge</strong> above or the <strong>Testo</strong> tab for App-to-App integration.
                    </AlertDescription>
                  </Alert>
                )}

                {isCapacitorNative() && (
                  <div className="space-y-3">
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant={bleScanning ? "destructive" : "outline"}
                        className="flex-1"
                        onClick={bleScanning ? stopBleScan : startBleScan}
                        data-testid="button-ble-scan"
                      >
                        {bleScanning ? (
                          <>
                            <BluetoothSearching className="w-4 h-4 mr-2 animate-pulse" />
                            Scanning... Tap to Stop
                          </>
                        ) : (
                          <>
                            <BluetoothSearching className="w-4 h-4 mr-2" />
                            Scan for Probes
                          </>
                        )}
                      </Button>
                    </div>

                    {bleError && (
                      <Alert variant="destructive">
                        <BluetoothOff className="h-4 w-4" />
                        <AlertDescription className="text-xs">{bleError}</AlertDescription>
                      </Alert>
                    )}

                    {bleConnected.length > 0 && (
                      <div className="rounded-md border border-green-500/50 bg-green-50 dark:bg-green-950/20 p-3 space-y-2">
                        <div className="flex items-center gap-2">
                          <BluetoothConnected className="w-4 h-4 text-green-600" />
                          <p className="text-xs font-semibold text-green-700 dark:text-green-400">Connected Probes</p>
                        </div>
                        {bleConnected.map((probe) => {
                          const info = identifyTestoModel(probe.name);
                          return (
                            <div key={probe.deviceId} className="flex items-center justify-between gap-2 p-2 rounded bg-white dark:bg-black/20" data-testid={`ble-connected-${probe.deviceId}`}>
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">{probe.name}</p>
                                <p className="text-[10px] text-muted-foreground">
                                  {info?.label || "Testo Probe"} {probe.readings?.services ? `• ${probe.readings.services} services` : ""}
                                </p>
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleBleDisconnect(probe.deviceId)}
                                data-testid={`button-ble-disconnect-${probe.deviceId}`}
                              >
                                <X className="w-3 h-3" />
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {bleDevices.length > 0 && (
                      <div className="rounded-md border p-3 space-y-2">
                        <p className="text-xs font-semibold flex items-center gap-2">
                          <Signal className="w-3 h-3" />
                          Discovered Devices ({bleDevices.length})
                        </p>
                        {bleDevices.map((probe) => {
                          const info = identifyTestoModel(probe.name);
                          const isConnected = bleConnected.some((c) => c.deviceId === probe.deviceId);
                          const isConnecting = bleConnecting === probe.deviceId;
                          const needsMapping = ["605","610","635","405","410","416","417","440","420"].some(m => probe.model.includes(m));
                          const currentMapping = probeMapping[probe.deviceId] || hygroTarget;
                          return (
                            <div
                              key={probe.deviceId}
                              className="p-2 rounded-md bg-muted/30 space-y-1.5"
                              data-testid={`ble-device-${probe.deviceId}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className="flex items-center justify-center w-8 h-8 rounded-md bg-blue-500/10 shrink-0">
                                    <Bluetooth className="w-4 h-4 text-blue-500" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium truncate">{probe.name}</p>
                                    <p className="text-[10px] text-muted-foreground">
                                      {info?.label || "Unknown Device"} • Signal: {probe.rssi} dBm
                                    </p>
                                  </div>
                                </div>
                                <Button
                                  type="button"
                                  variant={isConnected ? "secondary" : "outline"}
                                  size="sm"
                                  disabled={isConnected || isConnecting}
                                  onClick={() => handleBleConnect(probe)}
                                  data-testid={`button-ble-connect-${probe.deviceId}`}
                                >
                                  {isConnecting ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : isConnected ? (
                                    <CheckCircle2 className="w-3 h-3 text-green-500" />
                                  ) : (
                                    "Connect"
                                  )}
                                </Button>
                              </div>
                              {needsMapping && (
                                <div className="flex gap-1 ml-10">
                                  {(["return", "supply", "outdoor"] as const).map(t => (
                                    <Button
                                      key={t}
                                      type="button"
                                      size="sm"
                                      variant={currentMapping === t ? "default" : "outline"}
                                      className={`h-5 text-[9px] flex-1 ${currentMapping === t ? (t === "return" ? "bg-blue-600 hover:bg-blue-700" : t === "supply" ? "bg-orange-600 hover:bg-orange-700" : "bg-green-600 hover:bg-green-700") : ""}`}
                                      onClick={() => setProbeMapping(prev => ({ ...prev, [probe.deviceId]: t }))}
                                      data-testid={`button-ble-map-${probe.deviceId}-${t}`}
                                    >
                                      {t === "return" ? "Return" : t === "supply" ? "Supply" : "Outdoor"}
                                    </Button>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {!bleScanning && bleDevices.length === 0 && bleConnected.length === 0 && (
                      <div className="flex flex-col items-center justify-center py-6 text-center">
                        <Bluetooth className="w-8 h-8 text-muted-foreground/30 mb-2" />
                        <p className="text-xs text-muted-foreground">No probes found yet</p>
                        <p className="text-[10px] text-muted-foreground/70 mt-1">
                          Turn on your Testo probes and tap "Scan for Probes"
                        </p>
                      </div>
                    )}

                    <Alert>
                      <Info className="h-4 w-4" />
                      <AlertDescription className="text-xs">
                        Direct BLE connects to Testo Smart Probes without the Testo app. Make sure Bluetooth is enabled and probes are powered on.
                        Supported: 549i, 550i/s, 557, 552, 570, 115i, 905i, 605i, 610, 635, 510i, 512, 405i, 410i, 416, 417, 420, 440, 770-3, 760-3, 755, 745, 860i-872 thermal imagers.
                      </AlertDescription>
                    </Alert>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="quick" className="space-y-3 mt-3">
                <p className="text-xs text-muted-foreground">
                  Enter the readings shown on your Testo Smart app screen. The key values from your probes go here — everything else is calculated automatically.
                </p>
                {hasRefrigeration && (
                <>
                <div className="grid grid-cols-2 gap-3">
                  {numField("lowPressure", "Low Side (PSIG)", "", "PSIG")}
                  {numField("highPressure", "High Side (PSIG)", "", "PSIG")}
                  {numField("suctionLineTemp", "Suction Line (°F)", "", "°F")}
                  {numField("liquidLineTemp", "Liquid Line (°F)", "", "°F")}
                  {numField("outdoorAirTemp", "Outdoor Temp (°F)", "", "°F")}
                  {numField("dischargeLineTemp", "Discharge (°F)", "", "°F")}
                </div>
                </>
                )}
                {hasTemperature && (
                <>
                {hasRefrigeration && <Separator />}
                <p className="text-xs text-muted-foreground">Indoor readings{hasRefrigeration ? " (if available)" : ""}:</p>
                <div className="grid grid-cols-2 gap-3">
                  {numField("returnTemp", "Return Temp (°F)", "", "°F")}
                  {numField("returnRh", "Return %RH", "", "%")}
                  {numField("supplyTemp", "Supply Temp (°F)", "", "°F")}
                  {numField("supplyRh", "Supply %RH", "", "%")}
                  {!hasRefrigeration && numField("outdoorAirTemp", "Outdoor Temp (°F)", "", "°F")}
                </div>
                </>
                )}
                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    {hasRefrigeration
                      ? "Superheat, subcooling, and compression ratio are auto-calculated from your pressures and temps when you save. Scroll down to fill in additional fields or save with just the basics above."
                      : "Scroll down to fill in additional fields or save with just the basics above."}
                  </AlertDescription>
                </Alert>
              </TabsContent>

              <TabsContent value="file" className="space-y-3 mt-3">
                <p className="text-xs text-muted-foreground">
                  Upload a file exported from the Testo Smart app. Supports TJF (.tjf), JSON (.json), and CSV (.csv) files.
                </p>
                <input
                  type="file"
                  ref={fileInputRef}
                  accept=".tjf,.json,.csv"
                  onChange={handleCsvUpload}
                  className="hidden"
                  data-testid="input-file-upload"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full"
                  data-testid="button-upload-file"
                >
                  <FileUp className="w-4 h-4 mr-2" />
                  Choose File (.tjf, .json, .csv)
                </Button>
              </TabsContent>

              <TabsContent value="paste" className="space-y-3 mt-3">
                <p className="text-xs text-muted-foreground">
                  Paste TJF data, raw JSON, or base64-encoded measurement data from the Testo app callback.
                </p>
                <div className="flex gap-2">
                  <Textarea
                    placeholder='Paste Testo data here (TJF JSON with "channels", base64, or key-value JSON)...'
                    value={testoData}
                    onChange={(e) => { setTestoData(e.target.value); setImportResult(null); }}
                    className="min-h-[80px] font-mono text-xs"
                    data-testid="input-testo-data"
                  />
                </div>
                <Button type="button" variant="outline" onClick={handleTestoImport} className="w-full" data-testid="button-import-testo">
                  <Upload className="w-4 h-4 mr-2" />
                  Import Data
                </Button>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
        )}

        {readingMode === "quick_check" && (
          <Card className="border-blue-200 dark:border-blue-800">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Thermometer className="w-4 h-4 text-blue-500" />
                Quick Check — Non-Invasive Measurements
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Alert className="border-blue-200 bg-blue-50 dark:bg-blue-950/20">
                <Info className="h-4 w-4 text-blue-500" />
                <AlertDescription className="text-xs text-blue-700 dark:text-blue-300">
                  No gauge hookup needed. Use clamp-on pipe temps and indoor/outdoor air measurements to evaluate system performance. Enthalpy, wet bulb, dew point, and temperature split are calculated automatically.
                </AlertDescription>
              </Alert>

              <div className="rounded-md border border-green-500/30 bg-green-50/50 dark:bg-green-950/20 p-3 space-y-3">
                <div className="flex items-center gap-2">
                  <Bluetooth className="w-4 h-4 text-green-600" />
                  <p className="text-xs font-semibold">Testo Probe Auto-Fill</p>
                </div>

                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant={testoLivePolling ? "destructive" : "default"}
                    size="sm"
                    className="flex-1"
                    onClick={testoLivePolling ? stopTestoLivePolling : startTestoLivePolling}
                    disabled={testoLiveStatus === "checking"}
                    data-testid="button-qc-testo-live"
                  >
                    {testoLiveStatus === "checking" ? (
                      <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Connecting...</>
                    ) : testoLivePolling ? (
                      <><RefreshCw className="w-3 h-3 mr-1 animate-spin" /> Live — Stop</>
                    ) : (
                      <><Wifi className="w-3 h-3 mr-1" /> Testo Smart Live</>
                    )}
                  </Button>
                  {isCapacitorNative() && (
                    <Button
                      type="button"
                      variant={bleScanning ? "destructive" : "outline"}
                      size="sm"
                      className="flex-1"
                      onClick={bleScanning ? stopBleScan : startBleScan}
                      data-testid="button-qc-ble-scan"
                    >
                      {bleScanning ? (
                        <><BluetoothSearching className="w-3 h-3 mr-1 animate-pulse" /> Scanning...</>
                      ) : (
                        <><BluetoothSearching className="w-3 h-3 mr-1" /> BLE Scan</>
                      )}
                    </Button>
                  )}
                </div>

                {testoLiveStatus === "unavailable" && (
                  <p className="text-[10px] text-destructive">Could not reach Testo Smart app. Make sure it's running with probes connected.</p>
                )}

                {testoLiveProbes.length > 0 && (
                  <div className="space-y-2">
                    {testoLiveProbes.map((probe) => {
                      const needsMapping = ["605","610","635","405","410","416","417","440","420"].some(m => probe.model.includes(m));
                      const currentMapping = probeMapping[probe.serial] || hygroTarget;
                      return (
                      <div key={probe.serial} className="rounded border bg-white dark:bg-black/20 p-2 space-y-1.5" data-testid={`qc-live-probe-${probe.serial}`}>
                        <div className="flex items-center justify-between">
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold truncate">{probe.label}</p>
                            <div className="flex flex-wrap gap-1 mt-0.5">
                              {Object.entries(probe.readings)
                                .filter(([k]) => k.endsWith("_display"))
                                .slice(0, 3)
                                .map(([k, v]) => (
                                  <span key={k} className="text-[9px] bg-muted/50 rounded px-1 py-0.5 font-mono">{String(v)}</span>
                                ))}
                            </div>
                          </div>
                          <Button type="button" variant="outline" size="sm" className="h-6 text-[10px] shrink-0 ml-2" onClick={() => applyTestoLiveReadings(probe.readings, probe.model, probeMapping[probe.serial])} data-testid={`button-qc-apply-${probe.serial}`}>
                            Apply
                          </Button>
                        </div>
                        {needsMapping && (
                          <div className="flex gap-1">
                            {(["return", "supply", "outdoor"] as const).map(t => (
                              <button
                                key={t}
                                type="button"
                                className={`h-5 text-[9px] flex-1 rounded font-medium transition-colors ${currentMapping === t ? (t === "return" ? "bg-blue-600 text-white" : t === "supply" ? "bg-orange-600 text-white" : "bg-green-600 text-white") : "bg-muted/50 text-muted-foreground hover:bg-muted"}`}
                                onClick={() => setProbeMapping(prev => ({ ...prev, [probe.serial]: t }))}
                                data-testid={`button-qc-probe-map-${probe.serial}-${t}`}
                              >
                                {t === "return" ? "Return" : t === "supply" ? "Supply" : "Outdoor"}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      );
                    })}
                  </div>
                )}

                {bleDevices.length > 0 && (
                  <div className="space-y-1">
                    {bleDevices.map((device) => {
                      const needsMapping = ["605","610","635","405","410","416","417","440","420"].some(m => device.model.includes(m));
                      const currentMapping = probeMapping[device.deviceId] || hygroTarget;
                      return (
                      <div key={device.deviceId} className="rounded border bg-white dark:bg-black/20 p-2 space-y-1.5" data-testid={`qc-ble-device-${device.deviceId}`}>
                        <div className="flex items-center justify-between">
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold truncate">{device.name || device.model}</p>
                            <p className="text-[9px] text-muted-foreground">{device.model} • {device.rssi}dBm</p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-6 text-[10px] shrink-0 ml-2"
                            disabled={bleConnecting === device.deviceId}
                            onClick={async () => {
                              setBleConnecting(device.deviceId);
                              try {
                                const { connectAndRead } = await import("@/lib/testo-ble");
                                const readings = await connectAndRead(device.deviceId);
                                if (readings && Object.keys(readings).length > 0) {
                                  applyTestoLiveReadings(readings, device.model, probeMapping[device.deviceId]);
                                }
                              } catch (err: any) {
                                toast({ title: "BLE Error", description: err.message, variant: "destructive" });
                              } finally {
                                setBleConnecting(null);
                              }
                            }}
                            data-testid={`button-qc-connect-${device.deviceId}`}
                          >
                            {bleConnecting === device.deviceId ? <Loader2 className="w-3 h-3 animate-spin" /> : "Read"}
                          </Button>
                        </div>
                        {needsMapping && (
                          <div className="flex gap-1">
                            {(["return", "supply", "outdoor"] as const).map(t => (
                              <button
                                key={t}
                                type="button"
                                className={`h-5 text-[9px] flex-1 rounded font-medium transition-colors ${currentMapping === t ? (t === "return" ? "bg-blue-600 text-white" : t === "supply" ? "bg-orange-600 text-white" : "bg-green-600 text-white") : "bg-muted/50 text-muted-foreground hover:bg-muted"}`}
                                onClick={() => setProbeMapping(prev => ({ ...prev, [device.deviceId]: t }))}
                                data-testid={`button-qc-ble-map-${device.deviceId}-${t}`}
                              >
                                {t === "return" ? "Return" : t === "supply" ? "Supply" : "Outdoor"}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="border rounded-lg p-2 bg-muted/30 space-y-2">
                <p className="text-[10px] font-semibold text-muted-foreground">BLE Probe Placement (605i / 410i / 405i)</p>
                <div className="flex gap-1.5">
                  <Button type="button" size="sm" variant={hygroTarget === "return" ? "default" : "outline"} className="h-7 text-xs flex-1" onClick={() => setHygroTarget("return")} data-testid="button-hygro-return">
                    Return
                  </Button>
                  <Button type="button" size="sm" variant={hygroTarget === "supply" ? "default" : "outline"} className="h-7 text-xs flex-1" onClick={() => setHygroTarget("supply")} data-testid="button-hygro-supply">
                    Supply
                  </Button>
                  <Button type="button" size="sm" variant={hygroTarget === "outdoor" ? "default" : "outline"} className="h-7 text-xs flex-1" onClick={() => setHygroTarget("outdoor")} data-testid="button-hygro-outdoor">
                    Outdoor
                  </Button>
                </div>
                <div className="flex gap-1.5">
                  <Button type="button" size="sm" variant={returnHygroLocked ? "default" : "outline"} className="h-6 text-[10px] flex-1" onClick={() => setReturnHygroLocked(!returnHygroLocked)} data-testid="button-lock-return-hygro">
                    {returnHygroLocked ? "Return Locked" : "Lock Return"}
                  </Button>
                  <Button type="button" size="sm" variant={supplyHygroLocked ? "default" : "outline"} className="h-6 text-[10px] flex-1" onClick={() => setSupplyHygroLocked(!supplyHygroLocked)} data-testid="button-lock-supply-hygro">
                    {supplyHygroLocked ? "Supply Locked" : "Lock Supply"}
                  </Button>
                </div>
              </div>

              {(() => {
                const activeProbeMappings = Object.values(probeMapping);
                const hasAnyProbe = testoLiveProbes.length > 0 || bleDevices.length > 0;
                const hasReturnProbe = hasAnyProbe && (activeProbeMappings.includes("return") || (activeProbeMappings.length === 0 && hygroTarget === "return"));
                const hasSupplyProbe = hasAnyProbe && (activeProbeMappings.includes("supply") || (activeProbeMappings.length === 0 && hygroTarget === "supply"));
                const hasOutdoorProbe = hasAnyProbe && (activeProbeMappings.includes("outdoor") || (activeProbeMappings.length === 0 && hygroTarget === "outdoor"));

                const rtVal = form.watch("returnTemp");
                const rrVal = form.watch("returnRh");
                const stVal = form.watch("supplyTemp");
                const srVal = form.watch("supplyRh");
                const rt = typeof rtVal === "string" ? parseFloat(rtVal) : rtVal;
                const rr = typeof rrVal === "string" ? parseFloat(rrVal) : rrVal;
                const st = typeof stVal === "string" ? parseFloat(stVal) : stVal;
                const sr = typeof srVal === "string" ? parseFloat(srVal) : srVal;

                const toGrains = (w: number | null) => w != null ? Math.round(w * 7000 * 10) / 10 : null;
                const returnPsych = (rt != null && rr != null && !isNaN(rt) && !isNaN(rr) && rr > 0) ? {
                  wetBulb: calcWetBulb(rt, rr),
                  dewPoint: calcDewPoint(rt, rr),
                  enthalpy: calcEnthalpy(rt, rr),
                  humidityRatio: toGrains(calcHumidityRatio(rt, rr)),
                } : null;

                const supplyPsych = (st != null && sr != null && !isNaN(st) && !isNaN(sr) && sr > 0) ? {
                  wetBulb: calcWetBulb(st, sr),
                  dewPoint: calcDewPoint(st, sr),
                  enthalpy: calcEnthalpy(st, sr),
                  humidityRatio: toGrains(calcHumidityRatio(st, sr)),
                } : null;

                const psychBox = (label: string, data: { wetBulb: number | null; dewPoint: number | null; enthalpy: number | null; humidityRatio: number | null }, color: string) => (
                  <div className={`rounded-md border ${color} p-2 space-y-1`} data-testid={`psych-box-${label.toLowerCase()}`}>
                    <p className="text-[10px] font-bold">{label} Psychrometrics</p>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
                      <div className="flex justify-between"><span className="text-[9px] text-muted-foreground">Wet Bulb</span><span className="text-[10px] font-mono font-semibold">{data.wetBulb != null ? `${data.wetBulb.toFixed(1)}°F` : "—"}</span></div>
                      <div className="flex justify-between"><span className="text-[9px] text-muted-foreground">Dew Point</span><span className="text-[10px] font-mono font-semibold">{data.dewPoint != null ? `${data.dewPoint.toFixed(1)}°F` : "—"}</span></div>
                      <div className="flex justify-between"><span className="text-[9px] text-muted-foreground">Enthalpy</span><span className="text-[10px] font-mono font-semibold">{data.enthalpy != null ? `${data.enthalpy.toFixed(1)} BTU/lb` : "—"}</span></div>
                      <div className="flex justify-between"><span className="text-[9px] text-muted-foreground">Hum. Ratio</span><span className="text-[10px] font-mono font-semibold">{data.humidityRatio != null ? `${data.humidityRatio.toFixed(1)} gr/lb` : "—"}</span></div>
                    </div>
                  </div>
                );

                const tempSplit = (rt != null && st != null && !isNaN(rt) && !isNaN(st)) ? Math.round((rt - st) * 10) / 10 : null;
                const enthalpyDiff = (returnPsych?.enthalpy != null && supplyPsych?.enthalpy != null) ? Math.round((returnPsych.enthalpy - supplyPsych.enthalpy) * 10) / 10 : null;

                return (
                  <>
                    <div className={`rounded-lg border p-3 space-y-2 transition-colors ${hasReturnProbe ? "border-blue-400 bg-blue-50/30 dark:bg-blue-950/20" : "border-border"}`}>
                      <p className="text-xs font-semibold flex items-center gap-1.5">
                        {hasReturnProbe && <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />}
                        Return Air
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        {numField("returnTemp", "Temp (°F)", "", "°F")}
                        {numField("returnRh", "%RH", "", "%")}
                      </div>
                      {returnPsych && psychBox("Return", returnPsych, "border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30")}
                    </div>

                    <div className={`rounded-lg border p-3 space-y-2 transition-colors ${hasSupplyProbe ? "border-orange-400 bg-orange-50/30 dark:bg-orange-950/20" : "border-border"}`}>
                      <p className="text-xs font-semibold flex items-center gap-1.5">
                        {hasSupplyProbe && <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />}
                        Supply Air
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        {numField("supplyTemp", "Temp (°F)", "", "°F")}
                        {numField("supplyRh", "%RH", "", "%")}
                      </div>
                      {supplyPsych && psychBox("Supply", supplyPsych, "border-orange-200 dark:border-orange-800 bg-orange-50/50 dark:bg-orange-950/30")}
                    </div>

                    {(tempSplit != null || enthalpyDiff != null) && (
                      <div className="rounded-md border border-purple-200 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-950/30 p-2" data-testid="psych-box-performance">
                        <p className="text-[10px] font-bold mb-1">Live Performance</p>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
                          {tempSplit != null && (
                            <div className="flex justify-between">
                              <span className="text-[9px] text-muted-foreground">Temp Split</span>
                              <span className={`text-[10px] font-mono font-semibold ${tempSplit < 14 || tempSplit > 22 ? "text-red-600" : tempSplit < 16 || tempSplit > 20 ? "text-amber-600" : "text-emerald-600"}`}>{tempSplit}°F</span>
                            </div>
                          )}
                          {enthalpyDiff != null && (
                            <div className="flex justify-between">
                              <span className="text-[9px] text-muted-foreground">ΔEnthalpy</span>
                              <span className="text-[10px] font-mono font-semibold">{enthalpyDiff} BTU/lb</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {(() => {
                      const slt = parseFloat(form.getValues("suctionLineTemp") as any);
                      const llt = parseFloat(form.getValues("liquidLineTemp") as any);
                      const oat = parseFloat(form.getValues("outdoorAirTemp") as any) || parseFloat(form.getValues("weatherTemp") as any);
                      const hasSuctionOrLiquid = (!isNaN(slt) || !isNaN(llt));
                      const hasRealPressures = !isNaN(parseFloat(form.getValues("lowPressure") as any)) || !isNaN(parseFloat(form.getValues("highPressure") as any));
                      if (!hasSuctionOrLiquid || hasRealPressures) return null;
                      const refrigerant = selectedSession?.refrigerantType || "R-410A";
                      let eEvap: number | null = null;
                      if (supplyPsych?.dewPoint != null) eEvap = Math.round((supplyPsych.dewPoint - 2) * 10) / 10;
                      else if (st != null && !isNaN(st)) eEvap = Math.round((st - 35) * 10) / 10;
                      let eCond: number | null = null;
                      if (!isNaN(oat)) eCond = Math.round((oat + 18) * 10) / 10;
                      const eLowP = eEvap != null ? getSatPressure(eEvap, refrigerant) : null;
                      const eHighP = eCond != null ? getSatPressure(eCond, refrigerant) : null;
                      const eSH = (eEvap != null && !isNaN(slt)) ? Math.round((slt - eEvap) * 10) / 10 : null;
                      const eSC = (eCond != null && !isNaN(llt)) ? Math.round((eCond - llt) * 10) / 10 : null;
                      if (eEvap == null && eCond == null) return null;
                      const estRow = (label: string, val: number | null, unit: string) => (
                        <div className="flex justify-between py-0.5">
                          <span className="text-[9px] text-amber-700 dark:text-amber-300">{label}</span>
                          <span className="text-[10px] font-mono font-semibold text-amber-600 dark:text-amber-400">{val != null ? `~${val.toFixed(1)} ${unit}` : `-- ${unit}`}</span>
                        </div>
                      );
                      return (
                        <div className="rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20 p-2" data-testid="live-assumptive-diag">
                          <p className="text-[10px] font-bold text-amber-700 dark:text-amber-300 mb-0.5">Assumptive Diagnostics (No Gauges)</p>
                          <p className="text-[8px] text-amber-600 dark:text-amber-400 mb-1">From psychrometrics & line temps — verify with gauges</p>
                          {estRow("Est. Evap Temp", eEvap, "°F")}
                          {estRow("Est. Suction Pressure", eLowP, "PSIG")}
                          {eSH != null && estRow("Est. Superheat", eSH, "°F")}
                          {estRow("Est. Condensing Temp", eCond, "°F")}
                          {estRow("Est. Head Pressure", eHighP, "PSIG")}
                          {eSC != null && estRow("Est. Subcooling", eSC, "°F")}
                        </div>
                      );
                    })()}
                  </>
                );
              })()}

              <Separator />
              <p className="text-xs font-semibold text-muted-foreground">Line Temps (clamp-on, no gauges)</p>
              <div className="grid grid-cols-2 gap-3">
                {numField("suctionLineTemp", "Suction Line (°F)", "", "°F")}
                {numField("liquidLineTemp", "Liquid Line (°F)", "", "°F")}
              </div>
              <Separator />
              <p className="text-xs font-semibold text-muted-foreground">Outdoor / Environment</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full mb-2"
                disabled={fetchingWeather}
                onClick={async () => {
                  setFetchingWeather(true);
                  try {
                    const w = await getLocationWeather();
                    form.setValue("outdoorAirTemp", w.weatherTemp);
                    form.setValue("atmosphericPressure", w.atmosphericPressure);
                    form.setValue("elevation", w.elevation);
                    form.setValue("weatherTemp", w.weatherTemp);
                    form.setValue("weatherHumidity", w.weatherHumidity);
                    form.setValue("dewPoint", w.dewPoint);
                    toast({ title: "Weather Updated", description: `Outdoor: ${w.weatherTemp}°F, ${w.weatherHumidity}% RH, ${w.atmosphericPressure} PSIA, Elev: ${w.elevation} ft` });
                  } catch (err: any) {
                    toast({ title: "Weather Failed", description: err.message || "Could not get location/weather", variant: "destructive" });
                  } finally {
                    setFetchingWeather(false);
                  }
                }}
                data-testid="button-quick-check-weather"
              >
                {fetchingWeather ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <MapPin className="w-3 h-3 mr-1" />}
                {fetchingWeather ? "Getting Weather..." : "Get Weather Data (GPS)"}
              </Button>
              <div className="grid grid-cols-2 gap-3">
                {numField("outdoorAirTemp", "Outdoor Temp (°F)", "", "°F")}
                {numField("weatherHumidity", "Outdoor %RH", "", "%")}
                {numField("atmosphericPressure", "Barometric (PSIA)", "", "PSIA")}
                {numField("elevation", "Elevation (ft)", "", "ft")}
                {numField("dewPoint", "Dew Point (°F)", "", "°F")}
                {numField("weatherTemp", "Weather Temp (°F)", "", "°F")}
              </div>
            </CardContent>
          </Card>
        )}

        {readingMode === "combustion" && (
          <Card className="border-orange-200 dark:border-orange-800">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Flame className="w-4 h-4 text-orange-500" />
                Combustion Analysis — Flue Gas Readings
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Alert className="border-orange-200 bg-orange-50 dark:bg-orange-950/20">
                <Info className="h-4 w-4 text-orange-500" />
                <AlertDescription className="text-xs text-orange-700 dark:text-orange-300">
                  Enter readings from your combustion analyzer or connect via BLE to auto-fill.
                </AlertDescription>
              </Alert>

              <div className="rounded-md border border-orange-500/30 bg-orange-50/50 dark:bg-orange-950/20 p-3 space-y-3">
                <div className="flex items-center gap-2">
                  <Bluetooth className="w-4 h-4 text-orange-600" />
                  <p className="text-xs font-semibold">Sauermann BLE Auto-Fill</p>
                  {sauermannConnected && (
                    <Badge variant="outline" className="text-[9px] h-4 border-green-500 text-green-600">Connected</Badge>
                  )}
                </div>

                <div className="flex gap-2">
                  {!sauermannConnected ? (
                    <Button
                      type="button"
                      variant={sauermannScanning ? "destructive" : "default"}
                      size="sm"
                      className={`flex-1 ${!sauermannScanning ? "bg-orange-600 hover:bg-orange-700 text-white" : ""}`}
                      onClick={async () => {
                        if (sauermannScanning) {
                          const { stopScan } = await import("@/lib/sauermann-ble");
                          await stopScan();
                          setSauermannScanning(false);
                          return;
                        }
                        setSauermannScanning(true);
                        setSauermannDevices([]);
                        try {
                          const { scanForSauermannDevices } = await import("@/lib/sauermann-ble");
                          await scanForSauermannDevices((device) => {
                            setSauermannDevices(prev => {
                              if (prev.some(d => d.deviceId === device.deviceId)) return prev;
                              return [...prev, { deviceId: device.deviceId, name: device.name, rssi: device.rssi }];
                            });
                          });
                        } catch (err: any) {
                          toast({ title: "BLE Scan Error", description: err.message, variant: "destructive" });
                        } finally {
                          setSauermannScanning(false);
                        }
                      }}
                      data-testid="button-sauermann-scan"
                    >
                      {sauermannScanning ? (
                        <><BluetoothSearching className="w-3 h-3 mr-1 animate-pulse" /> Scanning...</>
                      ) : (
                        <><BluetoothSearching className="w-3 h-3 mr-1" /> Scan for Analyzer</>
                      )}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      className="flex-1"
                      onClick={async () => {
                        if (sauermannIntervalRef.current) {
                          clearInterval(sauermannIntervalRef.current);
                          sauermannIntervalRef.current = null;
                        }
                        try {
                          const { getConnectedDevices, disconnectProbe } = await import("@/lib/sauermann-ble");
                          for (const d of getConnectedDevices()) {
                            await disconnectProbe(d.deviceId);
                          }
                        } catch {}
                        setSauermannConnected(false);
                        setSauermannStreaming(false);
                        toast({ title: "Disconnected", description: "Sauermann analyzer disconnected" });
                      }}
                      data-testid="button-sauermann-disconnect"
                    >
                      <BluetoothOff className="w-3 h-3 mr-1" /> Disconnect
                    </Button>
                  )}
                </div>

                {sauermannDevices.length > 0 && !sauermannConnected && (
                  <div className="space-y-1">
                    {sauermannDevices.map((device) => (
                      <div key={device.deviceId} className="rounded border bg-white dark:bg-black/20 p-2 flex items-center justify-between">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold truncate">{device.name}</p>
                          <p className="text-[9px] text-muted-foreground">{device.rssi}dBm</p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[10px] shrink-0 ml-2"
                          disabled={sauermannConnecting === device.deviceId}
                          onClick={async () => {
                            setSauermannConnecting(device.deviceId);
                            try {
                              const { connectAndSubscribe, getConnectedDevices } = await import("@/lib/sauermann-ble");
                              await connectAndSubscribe(device.deviceId, device.name, (readings) => {
                                if (readings.flueTemp != null) form.setValue("flueTemp", readings.flueTemp);
                                if (readings.ambientCOTemp != null) form.setValue("ambientCOTemp", readings.ambientCOTemp);
                                if (readings.o2Percent != null) form.setValue("o2Percent", readings.o2Percent);
                                if (readings.co2Percent != null) form.setValue("co2Percent", readings.co2Percent);
                                if (readings.coPpm != null) form.setValue("coPpm", readings.coPpm);
                                if (readings.coAdjusted != null) form.setValue("coAdjusted", readings.coAdjusted);
                                if (readings.noxPpm != null) form.setValue("noxPpm", readings.noxPpm);
                                if (readings.soPpm != null) form.setValue("soPpm", readings.soPpm);
                                if (readings.combustionEfficiency != null) form.setValue("combustionEfficiency", readings.combustionEfficiency);
                                if (readings.excessAir != null) form.setValue("excessAir", readings.excessAir);
                                if (readings.stackDraft != null) form.setValue("stackDraft", readings.stackDraft);
                                if (readings.overFireDraft != null) form.setValue("overFireDraft", readings.overFireDraft);
                              });
                              setSauermannConnected(true);
                              setSauermannStreaming(true);
                              toast({ title: "Connected", description: `Streaming from ${device.name}` });
                            } catch (err: any) {
                              toast({ title: "Connection Failed", description: err.message, variant: "destructive" });
                            } finally {
                              setSauermannConnecting(null);
                            }
                          }}
                          data-testid={`button-sauermann-connect-${device.deviceId}`}
                        >
                          {sauermannConnecting === device.deviceId ? <Loader2 className="w-3 h-3 animate-spin" /> : "Connect"}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {sauermannStreaming && (
                  <div className="flex items-center gap-2 text-[10px] text-green-600 dark:text-green-400">
                    <Signal className="w-3 h-3 animate-pulse" />
                    <span>Live data streaming — fields auto-updating</span>
                  </div>
                )}
              </div>

              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-3">Flue Gas:</p>
                <div className="grid grid-cols-2 gap-3">
                  {numField("flueTemp", "Flue Temp", "", "°F")}
                  {numField("ambientCOTemp", "Ambient CO Temp", "", "°F")}
                  {numField("o2Percent", "O₂", "", "%")}
                  {numField("co2Percent", "CO₂", "", "%")}
                  {numField("coPpm", "CO", "", "ppm")}
                  {numField("coAdjusted", "CO Air-Free", "", "ppm")}
                </div>
              </div>

              <Separator />

              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-3">Efficiency & Draft:</p>
                <div className="grid grid-cols-2 gap-3">
                  {numField("combustionEfficiency", "Efficiency", "", "%")}
                  {numField("excessAir", "Excess Air", "", "%")}
                  {numField("stackDraft", "Stack Draft", "", "inWC")}
                  {numField("overFireDraft", "Over-Fire Draft", "", "inWC")}
                </div>
              </div>

              <Separator />

              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-3">Emissions (if available):</p>
                <div className="grid grid-cols-2 gap-3">
                  {numField("noxPpm", "NOx", "", "ppm")}
                  {numField("soPpm", "SO₂", "", "ppm")}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

            <Card>
              <CardContent className="p-4">
                <FormField
                  control={form.control}
                  name="sessionId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Test Session</FormLabel>
                      {loadingSessions ? (
                        <Skeleton className="h-9 w-full" />
                      ) : (
                        <Select onValueChange={field.onChange} value={field.value || ""}>
                          <FormControl>
                            <SelectTrigger data-testid="select-session">
                              <SelectValue placeholder="Select a test session" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {activeSessions.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {s.name} ({s.systemType} - {s.refrigerantType})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {readingMode === "full" && (
            <Accordion type="multiple" defaultValue={["outdoor", "indoor", "combustion"]} className="space-y-3">
              {(hasRefrigeration || hasElectrical || hasTemperature) && (
              <AccordionItem value="outdoor" className="border rounded-md bg-card px-4">
                <AccordionTrigger className="py-3 hover:no-underline">
                  <div className="flex items-center gap-2">
                    <Gauge className="w-4 h-4 text-primary" />
                    <span className="text-sm font-semibold">Outdoor Measurements</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pb-4">
                  {hasRefrigeration && (
                  <>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("lowPressure", "Low Pressure", "", "PSIG")}
                    {numField("highPressure", "High Pressure", "", "PSIG")}
                    {numField("suctionLineTemp", "Suction Line Temp", "", "°F")}
                    {numField("liquidLineTemp", "Liquid Line Temp", "", "°F")}
                    {numField("dischargeLineTemp", "Discharge Line Temp", "", "°F")}
                    {(hasTemperature || hasRefrigeration) && numField("outdoorAirTemp", "Outdoor Air Temp", "", "°F")}
                  </div>
                  <Separator className="my-4" />
                  <p className="text-xs text-muted-foreground mb-3">
                    Calculated values (leave blank to auto-calculate):
                  </p>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("superheat", "Superheat", "", "°F")}
                    {numField("subcooling", "Subcooling", "", "°F")}
                    {numField("compressionRatio", "Compression Ratio", "", ":1")}
                  </div>
                  </>
                  )}
                  {!hasRefrigeration && hasTemperature && (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("outdoorAirTemp", "Outdoor Air Temp", "", "°F")}
                  </div>
                  )}
                  {hasElectrical && (
                  <>
                  <Separator className="my-4" />
                  <p className="text-xs text-muted-foreground mb-3">Condenser Electrical:</p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {numField("condenserVoltage", "Voltage", "", "V")}
                    {numField("condenserAmperage", "Amperage", "", "A")}
                    {numField("condenserPowerFactor", "Power Factor", "", "")}
                    {numField("condenserPower", "Power", "", "W")}
                  </div>
                  <Separator className="my-4" />
                  <p className="text-xs text-muted-foreground mb-3">Component Diagnostics:</p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {numField("compressorAmps", "Compressor Amps", "", "A")}
                    {numField("condenserFanAmps", "Condenser Fan Amps", "", "A")}
                    {numField("capacitorActualMfd", "Cap Actual MFD", "", "MFD")}
                    {numField("capacitorRatedMfd", "Cap Rated MFD", "", "MFD")}
                    {numField("contactorVoltageDrop", "Contactor V-Drop", "", "V")}
                    {numField("indoorBlowerAmps", "Blower Amps", "", "A")}
                    {numField("filterPressureDrop", "Filter Drop", "", "inWC")}
                  </div>
                  </>
                  )}
                </AccordionContent>
              </AccordionItem>
              )}

              {(hasTemperature || hasAirflow || hasStaticPressure || hasElectrical) && (
              <AccordionItem value="indoor" className="border rounded-md bg-card px-4">
                <AccordionTrigger className="py-3 hover:no-underline">
                  <div className="flex items-center gap-2">
                    <Thermometer className="w-4 h-4 text-primary" />
                    <span className="text-sm font-semibold">Indoor Measurements</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pb-4">
                  {(hasTemperature || hasAirflow) && (
                  <div className="border rounded-lg p-2 bg-muted/30 space-y-2 mb-4">
                    <p className="text-[10px] font-semibold text-muted-foreground">BLE Probe Placement (605i / 410i / 405i)</p>
                    <div className="flex gap-1.5">
                      <Button type="button" size="sm" variant={hygroTarget === "return" ? "default" : "outline"} className="h-7 text-xs flex-1" onClick={() => setHygroTarget("return")} data-testid="button-hygro-return-full">
                        Return
                      </Button>
                      <Button type="button" size="sm" variant={hygroTarget === "supply" ? "default" : "outline"} className="h-7 text-xs flex-1" onClick={() => setHygroTarget("supply")} data-testid="button-hygro-supply-full">
                        Supply
                      </Button>
                      <Button type="button" size="sm" variant={hygroTarget === "outdoor" ? "default" : "outline"} className="h-7 text-xs flex-1" onClick={() => setHygroTarget("outdoor")} data-testid="button-hygro-outdoor-full">
                        Outdoor
                      </Button>
                    </div>
                    <div className="flex gap-1.5">
                      <Button type="button" size="sm" variant={returnHygroLocked ? "default" : "outline"} className="h-6 text-[10px] flex-1" onClick={() => setReturnHygroLocked(!returnHygroLocked)} data-testid="button-lock-return-hygro-full">
                        {returnHygroLocked ? "Return Locked" : "Lock Return"}
                      </Button>
                      <Button type="button" size="sm" variant={supplyHygroLocked ? "default" : "outline"} className="h-6 text-[10px] flex-1" onClick={() => setSupplyHygroLocked(!supplyHygroLocked)} data-testid="button-lock-supply-hygro-full">
                        {supplyHygroLocked ? "Supply Locked" : "Lock Supply"}
                      </Button>
                    </div>
                  </div>
                  )}
                  {hasTemperature && (
                  <>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("returnTemp", "Return Temp", "", "°F")}
                    {numField("returnRh", "Return %RH", "", "%")}
                    {numField("returnWetBulb", "Return Wet Bulb", "", "°F")}
                    {numField("supplyTemp", "Supply Temp", "", "°F")}
                    {numField("supplyRh", "Supply %RH", "", "%")}
                    {numField("supplyWetBulb", "Supply Wet Bulb", "", "°F")}
                  </div>
                  </>
                  )}
                  {hasAirflow && (
                  <>
                  {hasTemperature && <Separator className="my-4" />}
                  <p className="text-xs text-muted-foreground mb-3">Velocity & Opening Dimensions (BLE probes):</p>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2 border rounded-lg p-3 bg-muted/20">
                      <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">Return Opening</p>
                      {numField("returnVelocityFpm", "Velocity (FPM)", "", "FPM")}
                      <div className="grid grid-cols-2 gap-2">
                        {numField("returnOpeningWidth", "Width (in)", "", "in")}
                        {numField("returnOpeningHeight", "Height (in)", "", "in")}
                      </div>
                      {numField("returnCfm", "Return CFM", "", "CFM")}
                      <Button type="button" size="sm" variant="outline" className="w-full h-6 text-[10px]" onClick={() => {
                        const fpm = Number(form.getValues("returnVelocityFpm") || 0);
                        const w = Number(form.getValues("returnOpeningWidth") || 0);
                        const h = Number(form.getValues("returnOpeningHeight") || 0);
                        if (fpm > 0 && w > 0 && h > 0) form.setValue("returnCfm", Math.round(fpm * (w * h) / 144));
                      }} data-testid="button-calc-return-cfm-full">
                        Calc Return CFM
                      </Button>
                    </div>
                    <div className="space-y-2 border rounded-lg p-3 bg-muted/20">
                      <p className="text-[10px] font-semibold text-orange-600 dark:text-orange-400">Supply Opening ({selectedSession?.indoorUnitType?.includes("Furnace") ? "Furnace" : "AHU"})</p>
                      {numField("supplyVelocityFpm", "Velocity (FPM)", "", "FPM")}
                      <div className="grid grid-cols-2 gap-2">
                        {numField("supplyOpeningWidth", "Width (in)", "", "in")}
                        {numField("supplyOpeningHeight", "Height (in)", "", "in")}
                      </div>
                      {numField("supplyCfm", "Supply CFM", "", "CFM")}
                      <Button type="button" size="sm" variant="outline" className="w-full h-6 text-[10px]" onClick={() => {
                        const fpm = Number(form.getValues("supplyVelocityFpm") || 0);
                        const w = Number(form.getValues("supplyOpeningWidth") || 0);
                        const h = Number(form.getValues("supplyOpeningHeight") || 0);
                        if (fpm > 0 && w > 0 && h > 0) form.setValue("supplyCfm", Math.round(fpm * (w * h) / 144));
                      }} data-testid="button-calc-supply-cfm-full">
                        Calc Supply CFM
                      </Button>
                    </div>
                  </div>
                  <div className="mt-3 space-y-2">
                    <Button type="button" size="sm" variant="outline" className="w-full h-7 text-xs" onClick={() => {
                      const rCfm = Number(form.getValues("returnCfm") || 0);
                      const sCfm = Number(form.getValues("supplyCfm") || 0);
                      const avgCfm = rCfm > 0 && sCfm > 0 ? Math.round((rCfm + sCfm) / 2) : rCfm > 0 ? rCfm : sCfm;
                      if (avgCfm > 0) form.setValue("airflowEstimated", avgCfm);
                    }} data-testid="button-avg-cfm-full">
                      Set Estimated Airflow (avg of Return + Supply CFM)
                    </Button>
                    {numField("airflowEstimated", "Estimated Airflow", "", "SCFM")}
                  </div>
                  </>
                  )}
                  {hasStaticPressure && (
                  <>
                  {(hasTemperature || hasAirflow) && <Separator className="my-4" />}
                  <p className="text-xs text-muted-foreground mb-3">Static Pressure (510i):</p>
                  <div className="flex gap-2 mb-3">
                    <Button type="button" size="sm" variant={staticTarget === "supply" ? "default" : "outline"} onClick={() => setStaticTarget("supply")} data-testid="button-static-supply-full">
                      Supply Side
                    </Button>
                    <Button type="button" size="sm" variant={staticTarget === "return" ? "default" : "outline"} onClick={() => setStaticTarget("return")} data-testid="button-static-return-full">
                      Return Side
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      {numField("supplyStaticPressure", "Supply Static", "", "inH₂O")}
                      <Button type="button" size="sm" variant={supplyStaticLocked ? "default" : "outline"} className="h-6 text-[10px] w-full" onClick={() => setSupplyStaticLocked(!supplyStaticLocked)} data-testid="button-lock-supply-static-full">
                        {supplyStaticLocked ? "Locked" : "Lock Reading"}
                      </Button>
                    </div>
                    <div className="space-y-1">
                      {numField("returnStaticPressure", "Return Static", "", "inH₂O")}
                      <Button type="button" size="sm" variant={returnStaticLocked ? "default" : "outline"} className="h-6 text-[10px] w-full" onClick={() => setReturnStaticLocked(!returnStaticLocked)} data-testid="button-lock-return-static-full">
                        {returnStaticLocked ? "Locked" : "Lock Reading"}
                      </Button>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-4 items-end">
                    {numField("totalExternalStaticPressure", "Total Ext. Static", "", "inH₂O")}
                    {form.watch("supplyStaticPressure") != null && form.watch("returnStaticPressure") != null && (
                      <Button type="button" size="sm" variant="outline" className="h-9" onClick={() => {
                        const s = Math.abs(Number(form.getValues("supplyStaticPressure") ?? 0));
                        const r = Math.abs(Number(form.getValues("returnStaticPressure") ?? 0));
                        form.setValue("totalExternalStaticPressure", Math.round((s + r) * 1000) / 1000);
                      }} data-testid="button-calc-total-static-full">
                        Calculate Total
                      </Button>
                    )}
                  </div>
                  </>
                  )}
                  {hasElectrical && (
                  <>
                  {(hasTemperature || hasAirflow || hasStaticPressure) && <Separator className="my-4" />}
                  <p className="text-xs text-muted-foreground mb-3">{selectedSession?.indoorUnitType?.includes("Furnace") ? "Furnace" : "AHU"} Electrical:</p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {numField("ahuVoltage", "Voltage", "", "V")}
                    {numField("ahuAmperage", "Amperage", "", "A")}
                    {numField("ahuPowerFactor", "Power Factor", "", "")}
                    {numField("ahuPower", "Power", "", "W")}
                  </div>
                  </>
                  )}
                </AccordionContent>
              </AccordionItem>
              )}

              {hasCombustion && (
              <AccordionItem value="combustion" className="border rounded-md bg-card px-4">
                <AccordionTrigger className="py-3 hover:no-underline">
                  <div className="flex items-center gap-2">
                    <Flame className="w-4 h-4 text-orange-500" />
                    <span className="text-sm font-semibold">Combustion Analysis</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pb-4">
                  <p className="text-xs text-muted-foreground mb-3">Flue Gas Readings:</p>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("flueTemp", "Flue Temp", "", "°F")}
                    {numField("ambientCOTemp", "Ambient CO Temp", "", "°F")}
                    {numField("o2Percent", "O₂", "", "%")}
                    {numField("co2Percent", "CO₂", "", "%")}
                    {numField("coPpm", "CO", "", "ppm")}
                    {numField("coAdjusted", "CO Air-Free", "", "ppm")}
                  </div>
                  <Separator className="my-4" />
                  <p className="text-xs text-muted-foreground mb-3">Efficiency & Draft:</p>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("combustionEfficiency", "Efficiency", "", "%")}
                    {numField("excessAir", "Excess Air", "", "%")}
                    {numField("stackDraft", "Stack Draft", "", "inWC")}
                    {numField("overFireDraft", "Over-Fire Draft", "", "inWC")}
                  </div>
                  <Separator className="my-4" />
                  <p className="text-xs text-muted-foreground mb-3">Emissions (if available):</p>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("noxPpm", "NOx", "", "ppm")}
                    {numField("soPpm", "SO₂", "", "ppm")}
                  </div>
                </AccordionContent>
              </AccordionItem>
              )}

              <AccordionItem value="weather" className="border rounded-md bg-card px-4">
                <AccordionTrigger className="py-3 hover:no-underline">
                  <div className="flex items-center gap-2">
                    <Cloud className="w-4 h-4 text-primary" />
                    <span className="text-sm font-semibold">Weather & Environment</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pb-4 space-y-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full"
                    disabled={fetchingWeather}
                    onClick={async () => {
                      setFetchingWeather(true);
                      try {
                        const w = await getLocationWeather();
                        form.setValue("atmosphericPressure", w.atmosphericPressure);
                        form.setValue("elevation", w.elevation);
                        form.setValue("weatherTemp", w.weatherTemp);
                        form.setValue("weatherHumidity", w.weatherHumidity);
                        form.setValue("dewPoint", w.dewPoint);
                        toast({ title: "Weather Updated", description: `${w.weatherTemp}°F, ${w.weatherHumidity}% RH at ${w.latitude.toFixed(4)}, ${w.longitude.toFixed(4)}` });
                      } catch (err: any) {
                        toast({ title: "Weather Failed", description: err.message || "Could not get location/weather", variant: "destructive" });
                      } finally {
                        setFetchingWeather(false);
                      }
                    }}
                    data-testid="button-get-weather"
                  >
                    {fetchingWeather ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <MapPin className="w-3 h-3 mr-1" />}
                    {fetchingWeather ? "Getting Location..." : "Get Weather from Location"}
                  </Button>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("atmosphericPressure", "Atmospheric Pressure", "", "PSIA")}
                    {numField("elevation", "Elevation", "", "ft")}
                    {numField("weatherTemp", "Temperature", "", "°F")}
                    {numField("weatherHumidity", "Humidity", "", "%")}
                    {numField("dewPoint", "Dew Point", "", "°F")}
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="submit" disabled={saveMutation.isPending} data-testid="button-save-reading">
                <Save className="w-4 h-4 mr-2" />
                {saveMutation.isPending ? "Saving..." : readingMode === "combustion" ? "Save Combustion Analysis" : readingMode === "quick_check" ? "Save Quick Check" : "Save Reading & Run Diagnostics"}
              </Button>
            </div>
          </form>
        </Form>
      </div>

      <Dialog open={dimDialogOpen} onOpenChange={setDimDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Duct Opening Dimensions</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            A velocity probe was detected. Enter duct opening dimensions to calculate CFM automatically.
          </p>
          <div className="space-y-3">
            <div>
              <p className="text-xs font-semibold text-muted-foreground mb-1">Return Opening</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-muted-foreground">Width (in)</label>
                  <Input
                    type="number"
                    step="0.1"
                    placeholder="e.g. 20"
                    value={dimReturnW}
                    onChange={(e) => setDimReturnW(e.target.value)}
                    data-testid="input-dim-return-width"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Height (in)</label>
                  <Input
                    type="number"
                    step="0.1"
                    placeholder="e.g. 20"
                    value={dimReturnH}
                    onChange={(e) => setDimReturnH(e.target.value)}
                    data-testid="input-dim-return-height"
                  />
                </div>
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold text-muted-foreground mb-1">Supply Opening</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-muted-foreground">Width (in)</label>
                  <Input
                    type="number"
                    step="0.1"
                    placeholder="e.g. 14"
                    value={dimSupplyW}
                    onChange={(e) => setDimSupplyW(e.target.value)}
                    data-testid="input-dim-supply-width"
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Height (in)</label>
                  <Input
                    type="number"
                    step="0.1"
                    placeholder="e.g. 14"
                    value={dimSupplyH}
                    onChange={(e) => setDimSupplyH(e.target.value)}
                    data-testid="input-dim-supply-height"
                  />
                </div>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDimDialogOpen(false)}
              data-testid="button-dim-skip"
            >
              Skip
            </Button>
            <Button
              type="button"
              onClick={() => {
                const rw = parseFloat(dimReturnW);
                const rh = parseFloat(dimReturnH);
                const sw = parseFloat(dimSupplyW);
                const sh = parseFloat(dimSupplyH);
                if (rw > 0) form.setValue("returnOpeningWidth" as any, rw);
                if (rh > 0) form.setValue("returnOpeningHeight" as any, rh);
                if (sw > 0) form.setValue("supplyOpeningWidth" as any, sw);
                if (sh > 0) form.setValue("supplyOpeningHeight" as any, sh);
                setDimDialogOpen(false);
                toast({ title: "Dimensions Set", description: "Duct opening dimensions have been saved to this reading." });
              }}
              data-testid="button-dim-save"
            >
              Save Dimensions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
