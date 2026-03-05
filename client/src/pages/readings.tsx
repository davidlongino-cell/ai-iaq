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
import { Gauge, Thermometer, Wind, Zap, Cloud, Upload, Save, FileUp, Info, CheckCircle2 } from "lucide-react";
import { useState, useRef, useEffect } from "react";
import type { TestSession, InsertReading } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { parseTestoJson, parseTestoCsv, parseTestoTjf } from "@/lib/hvac-diagnostics";
import { Alert, AlertDescription } from "@/components/ui/alert";

export default function Readings() {
  const searchString = useSearch();
  const params = new URLSearchParams(searchString);
  const preselectedSession = params.get("session");
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [testoData, setTestoData] = useState("");
  const [importResult, setImportResult] = useState<{ fields: number; devices?: string[]; refrigerant?: string | null } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: sessions, isLoading: loadingSessions } = useQuery<TestSession[]>({
    queryKey: ["/api/sessions"],
  });

  const activeSessions = sessions?.filter((s) => s.status === "active") || [];

  useEffect(() => {
    const testoJsonParam = params.get("testo_json");
    if (testoJsonParam) {
      setTestoData(testoJsonParam);
      const result = parseTestoTjf(testoJsonParam);
      if (result) {
        applyImportToForm(result.reading);
        setImportResult({ fields: result.fieldCount, devices: result.devices, refrigerant: result.refrigerant });
        toast({ title: "Testo Data Received", description: `Imported ${result.fieldCount} fields from Testo Smart app.` });
      }
    }
  }, []);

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
      totalExternalStaticPressure: undefined,
      airflowEstimated: undefined,
      condenserVoltage: undefined,
      condenserAmperage: undefined,
      condenserPowerFactor: undefined,
      condenserPower: undefined,
      ahuVoltage: undefined,
      ahuAmperage: undefined,
      ahuPowerFactor: undefined,
      ahuPower: undefined,
      atmosphericPressure: undefined,
      elevation: undefined,
      weatherTemp: undefined,
      weatherHumidity: undefined,
      dewPoint: undefined,
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (data: InsertReading) => {
      const cleaned: any = { sessionId: data.sessionId };
      for (const [key, val] of Object.entries(data)) {
        if (key === "sessionId") continue;
        if (val !== undefined && val !== null && val !== "") {
          cleaned[key] = typeof val === "string" ? parseFloat(val) : val;
        }
      }
      const res = await apiRequest("POST", "/api/readings", cleaned);
      return res.json();
    },
    onSuccess: (result) => {
      const sessionId = form.getValues("sessionId");
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId, "readings"] });
      queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId, "diagnostics"] });
      queryClient.invalidateQueries({ queryKey: ["/api/diagnostics/recent"] });
      toast({ title: "Reading Saved", description: "Measurement data has been recorded and diagnostics updated." });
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
          <h1 className="text-2xl font-bold tracking-tight" data-testid="text-readings-title">
            Live Readings
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Enter measurement data manually or import from Testo Smart
          </p>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">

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
            <Tabs defaultValue="quick" className="w-full">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="quick" data-testid="tab-import-quick">
                  <Gauge className="w-3 h-3 mr-1" /> Quick Entry
                </TabsTrigger>
                <TabsTrigger value="file" data-testid="tab-import-file">
                  <FileUp className="w-3 h-3 mr-1" /> File
                </TabsTrigger>
                <TabsTrigger value="paste" data-testid="tab-import-paste">
                  <Upload className="w-3 h-3 mr-1" /> Paste
                </TabsTrigger>
              </TabsList>

              <TabsContent value="quick" className="space-y-3 mt-3">
                <p className="text-xs text-muted-foreground">
                  Enter the readings shown on your Testo Smart app screen. The key values from your 549i and 115i probes go here — everything else is calculated automatically.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  {numField("lowPressure", "Low Side (PSIG)", "127", "PSIG")}
                  {numField("highPressure", "High Side (PSIG)", "310", "PSIG")}
                  {numField("suctionLineTemp", "Suction Line (°F)", "58", "°F")}
                  {numField("liquidLineTemp", "Liquid Line (°F)", "90", "°F")}
                  {numField("outdoorAirTemp", "Outdoor Temp (°F)", "80", "°F")}
                  {numField("dischargeLineTemp", "Discharge (°F)", "175", "°F")}
                </div>
                <Separator />
                <p className="text-xs text-muted-foreground">Indoor readings (if available):</p>
                <div className="grid grid-cols-2 gap-3">
                  {numField("returnTemp", "Return Air (°F)", "77", "°F")}
                  {numField("supplyTemp", "Supply Air (°F)", "57", "°F")}
                </div>
                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription className="text-xs">
                    Superheat, subcooling, and compression ratio are auto-calculated from your pressures and temps when you save. 
                    Scroll down to fill in additional fields (electrical, airflow, weather) or save with just the basics above.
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

            <Accordion type="multiple" defaultValue={["outdoor", "indoor"]} className="space-y-3">
              <AccordionItem value="outdoor" className="border rounded-md bg-card px-4">
                <AccordionTrigger className="py-3 hover:no-underline">
                  <div className="flex items-center gap-2">
                    <Gauge className="w-4 h-4 text-primary" />
                    <span className="text-sm font-semibold">Outdoor Measurements</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pb-4">
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("lowPressure", "Low Pressure", "127.0", "PSIG")}
                    {numField("highPressure", "High Pressure", "310.0", "PSIG")}
                    {numField("suctionLineTemp", "Suction Line Temp", "58.3", "°F")}
                    {numField("liquidLineTemp", "Liquid Line Temp", "89.5", "°F")}
                    {numField("dischargeLineTemp", "Discharge Line Temp", "", "°F")}
                    {numField("outdoorAirTemp", "Outdoor Air Temp", "80.0", "°F")}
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
                  <Separator className="my-4" />
                  <p className="text-xs text-muted-foreground mb-3">Electrical:</p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {numField("condenserVoltage", "Voltage", "", "V")}
                    {numField("condenserAmperage", "Amperage", "", "A")}
                    {numField("condenserPowerFactor", "Power Factor", "0.95", "")}
                    {numField("condenserPower", "Power", "", "W")}
                  </div>
                </AccordionContent>
              </AccordionItem>

              <AccordionItem value="indoor" className="border rounded-md bg-card px-4">
                <AccordionTrigger className="py-3 hover:no-underline">
                  <div className="flex items-center gap-2">
                    <Thermometer className="w-4 h-4 text-primary" />
                    <span className="text-sm font-semibold">Indoor Measurements</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pb-4">
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("returnTemp", "Return Temp", "77.0", "°F")}
                    {numField("returnRh", "Return %RH", "", "%")}
                    {numField("returnWetBulb", "Return Wet Bulb", "", "°F")}
                    {numField("supplyTemp", "Supply Temp", "57.0", "°F")}
                    {numField("supplyRh", "Supply %RH", "", "%")}
                    {numField("supplyWetBulb", "Supply Wet Bulb", "", "°F")}
                  </div>
                  <Separator className="my-4" />
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("airflowEstimated", "Airflow Estimated", "1169", "SCFM")}
                    {numField("totalExternalStaticPressure", "Total Ext. Static Press.", "", "inH2O")}
                  </div>
                  <Separator className="my-4" />
                  <p className="text-xs text-muted-foreground mb-3">AHU Electrical:</p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {numField("ahuVoltage", "Voltage", "", "V")}
                    {numField("ahuAmperage", "Amperage", "", "A")}
                    {numField("ahuPowerFactor", "Power Factor", "0.95", "")}
                    {numField("ahuPower", "Power", "", "W")}
                  </div>
                </AccordionContent>
              </AccordionItem>

              <AccordionItem value="weather" className="border rounded-md bg-card px-4">
                <AccordionTrigger className="py-3 hover:no-underline">
                  <div className="flex items-center gap-2">
                    <Cloud className="w-4 h-4 text-primary" />
                    <span className="text-sm font-semibold">Weather & Environment</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pb-4">
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {numField("atmosphericPressure", "Atmospheric Pressure", "14.241", "PSIA")}
                    {numField("elevation", "Elevation", "867", "ft")}
                    {numField("weatherTemp", "Temperature", "77.1", "°F")}
                    {numField("weatherHumidity", "Humidity", "55.0", "%")}
                    {numField("dewPoint", "Dew Point", "59.7", "°F")}
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="submit" disabled={saveMutation.isPending} data-testid="button-save-reading">
                <Save className="w-4 h-4 mr-2" />
                {saveMutation.isPending ? "Saving..." : "Save Reading & Run Diagnostics"}
              </Button>
            </div>
          </form>
        </Form>
      </div>
    </div>
  );
}
