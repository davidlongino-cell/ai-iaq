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
import { Gauge, Thermometer, Wind, Zap, Cloud, Upload, Save } from "lucide-react";
import { useState } from "react";
import type { TestSession, InsertReading } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { parseTestoJson } from "@/lib/hvac-diagnostics";

export default function Readings() {
  const searchString = useSearch();
  const params = new URLSearchParams(searchString);
  const preselectedSession = params.get("session");
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [testoData, setTestoData] = useState("");

  const { data: sessions, isLoading: loadingSessions } = useQuery<TestSession[]>({
    queryKey: ["/api/sessions"],
  });

  const activeSessions = sessions?.filter((s) => s.status === "active") || [];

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

  const handleTestoImport = () => {
    const data = testoData.trim();
    if (!data) {
      toast({ title: "No Data", description: "Paste Testo JSON data (base64 or raw JSON).", variant: "destructive" });
      return;
    }
    let reading = parseTestoJson(data);
    if (!reading) {
      try {
        const parsed = JSON.parse(data);
        reading = {};
        if (parsed.lowPressure || parsed.low_pressure) reading.lowPressure = parsed.lowPressure || parsed.low_pressure;
        if (parsed.highPressure || parsed.high_pressure) reading.highPressure = parsed.highPressure || parsed.high_pressure;
        if (parsed.suctionLineTemp || parsed.suction_line_temp) reading.suctionLineTemp = parsed.suctionLineTemp || parsed.suction_line_temp;
        if (parsed.liquidLineTemp || parsed.liquid_line_temp) reading.liquidLineTemp = parsed.liquidLineTemp || parsed.liquid_line_temp;
        if (parsed.outdoorAirTemp || parsed.outdoor_air_temp) reading.outdoorAirTemp = parsed.outdoorAirTemp || parsed.outdoor_air_temp;
        if (parsed.returnTemp || parsed.return_temp) reading.returnTemp = parsed.returnTemp || parsed.return_temp;
        if (parsed.supplyTemp || parsed.supply_temp) reading.supplyTemp = parsed.supplyTemp || parsed.supply_temp;
      } catch {
        toast({ title: "Invalid Data", description: "Could not parse the data format.", variant: "destructive" });
        return;
      }
    }
    if (reading) {
      for (const [key, val] of Object.entries(reading)) {
        if (val != null && key !== "id" && key !== "sessionId" && key !== "timestamp") {
          form.setValue(key as any, val as any);
        }
      }
      toast({ title: "Data Imported", description: "Testo measurement data has been loaded into the form." });
    }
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

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Upload className="w-4 h-4 text-primary" />
              Import Testo Data
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            <div className="flex gap-2">
              <Textarea
                placeholder="Paste Testo JSON data (base64 encoded or raw JSON)..."
                value={testoData}
                onChange={(e) => setTestoData(e.target.value)}
                className="min-h-[60px]"
                data-testid="input-testo-data"
              />
              <Button variant="outline" onClick={handleTestoImport} className="shrink-0" data-testid="button-import-testo">
                Import
              </Button>
            </div>
          </CardContent>
        </Card>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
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
