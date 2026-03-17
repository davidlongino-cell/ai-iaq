import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link } from "wouter";
import { Capacitor } from "@capacitor/core";
import { useGoBack } from "@/hooks/use-go-back";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/status-badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  ArrowLeft,
  MapPin,
  Phone,
  Mail,
  Wrench,
  ClipboardList,
  FileText,
  Edit,
  Save,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Calendar,
  Loader2,
  Trash2,
  Wifi,
  WifiOff,
  Radio,
  Zap,
  Thermometer,
  Search,
  Layers,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Gauge,
  Cpu,
  Check,
  ChevronRight,
} from "lucide-react";
import type { Customer, Equipment, TestSession, Report, ShellyDevice, PredictiveAlert } from "@shared/schema";
import { apiRequest, queryClient, resolveUrl } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useState, useEffect, useRef, useCallback } from "react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from "recharts";
import { BarChart3, TrendingUp, ExternalLink, Settings, RotateCw, Power, Globe, Download, Cloud, Bluetooth } from "lucide-react";

function ArduinoBleSetup({ customerId, onDone, onBack }: { customerId: string; onDone: () => void; onBack: () => void }) {
  const { toast } = useToast();
  const [step, setStep] = useState<"start" | "configure" | "sending" | "saving" | "done">("start");
  const [selectedBle, setSelectedBle] = useState<any>(null);
  const [deviceName, setDeviceName] = useState("");
  const [wifiSsid, setWifiSsid] = useState("");
  const [wifiPass, setWifiPass] = useState("");
  const [sendWifi, setSendWifi] = useState(false);
  const [scanning, setScanning] = useState(false);

  const handleFind = async () => {
    setScanning(true);
    try {
      const { initBle, scanAndConnect } = await import("@/lib/arduino-ble");
      const ok = await initBle();
      if (!ok) {
        toast({ title: "Bluetooth not available", description: "Make sure Bluetooth is enabled", variant: "destructive" });
        setScanning(false);
        return;
      }
      const device = await scanAndConnect();
      if (!device) {
        setScanning(false);
        return;
      }
      setSelectedBle(device);
      setStep("configure");
    } catch (e: any) {
      toast({ title: "Bluetooth error", description: e.message, variant: "destructive" });
    }
    setScanning(false);
  };

  const handleAdd = async () => {
    if (!selectedBle || !deviceName) return;

    if (sendWifi && wifiSsid && wifiPass) {
      setStep("sending");
      try {
        const { sendWifiConfig } = await import("@/lib/arduino-ble");
        const result = await sendWifiConfig(selectedBle.deviceId, {
          ssid: wifiSsid,
          password: wifiPass,
          serverHost: "hvacpro.replit.app",
          deviceId: "pending",
        });
        if (!result.success) {
          toast({ title: "WiFi send failed", description: result.error || "Could not send WiFi config. Device will be added anyway — configure WiFi in firmware.", variant: "destructive" });
        } else {
          toast({ title: "WiFi sent!", description: "Credentials sent to Arduino via Bluetooth." });
        }
      } catch (e: any) {
        toast({ title: "WiFi send failed", description: "Could not send WiFi. Device will be added anyway.", variant: "destructive" });
      }
    }

    setStep("saving");
    try {
      await apiRequest("POST", "/api/shelly/devices", {
        name: deviceName,
        deviceIp: selectedBle.deviceId,
        deviceType: "arduino_r4",
        customerId,
      });

      setStep("done");
      toast({ title: "Arduino added!", description: "Device registered. It will auto-link when it starts sending data." });
      setTimeout(() => onDone(), 2000);
    } catch (e: any) {
      toast({ title: "Failed to add", description: e.message, variant: "destructive" });
      setStep("configure");
    }
  };

  return (
    <div className="space-y-3">
      {step === "start" && (
        <>
          <div className="bg-cyan-500/5 border border-cyan-500/20 rounded-lg p-3">
            <div className="text-xs font-medium text-cyan-600 mb-1">Add Arduino via Bluetooth</div>
            <div className="text-xs text-muted-foreground">Find a nearby Arduino to add it to this customer. You can also send WiFi credentials if this is a new install.</div>
          </div>
          <Button
            className="w-full"
            onClick={handleFind}
            disabled={scanning}
            data-testid="button-ble-scan"
          >
            {scanning ? <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Searching...</> : <><Bluetooth className="w-4 h-4 mr-2" /> Find Arduino</>}
          </Button>
          <Button variant="outline" className="w-full" onClick={onBack} data-testid="button-back-ble">Back</Button>
        </>
      )}

      {step === "configure" && selectedBle && (
        <>
          <div className="bg-green-500/5 border border-green-500/20 rounded-lg p-3">
            <div className="flex items-center gap-2">
              <Check className="w-4 h-4 text-green-500" />
              <div className="text-xs font-medium text-green-600">Found {selectedBle.name}</div>
            </div>
          </div>
          <div>
            <label className="text-xs font-medium">Device Name</label>
            <Input
              placeholder="Attic, Garage, Air Handler..."
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="mt-1"
              data-testid="input-ble-device-name"
            />
          </div>

          <div className="border rounded-lg p-3 space-y-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={sendWifi}
                onChange={(e) => setSendWifi(e.target.checked)}
                className="rounded"
                data-testid="checkbox-send-wifi"
              />
              <span className="text-xs font-medium">Send WiFi credentials via Bluetooth</span>
            </label>
            {sendWifi && (
              <div className="space-y-2 pt-1">
                <div className="text-[10px] text-muted-foreground">For new installs — sends the customer's WiFi to the Arduino so it can connect.</div>
                <Input
                  placeholder="WiFi network name"
                  value={wifiSsid}
                  onChange={(e) => setWifiSsid(e.target.value)}
                  className="h-8 text-xs"
                  data-testid="input-ble-wifi-ssid"
                />
                <Input
                  type="password"
                  placeholder="WiFi password"
                  value={wifiPass}
                  onChange={(e) => setWifiPass(e.target.value)}
                  className="h-8 text-xs"
                  data-testid="input-ble-wifi-pass"
                />
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setStep("start")} data-testid="button-ble-back-configure">Back</Button>
            <Button
              className="flex-1"
              disabled={!deviceName || (sendWifi && (!wifiSsid || !wifiPass))}
              onClick={handleAdd}
              data-testid="button-ble-add"
            >
              <Plus className="w-4 h-4 mr-2" /> Add Arduino
            </Button>
          </div>
        </>
      )}

      {step === "sending" && (
        <div className="flex flex-col items-center gap-3 py-6">
          <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
          <div className="text-sm font-medium">Sending WiFi config...</div>
          <div className="text-xs text-muted-foreground">Transmitting credentials via Bluetooth</div>
        </div>
      )}

      {step === "saving" && (
        <div className="flex flex-col items-center gap-3 py-6">
          <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
          <div className="text-sm font-medium">Registering device...</div>
        </div>
      )}

      {step === "done" && (
        <div className="flex flex-col items-center gap-3 py-6">
          <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center">
            <Check className="w-6 h-6 text-green-600" />
          </div>
          <div className="text-sm font-medium">Arduino Added!</div>
          <div className="text-xs text-muted-foreground text-center">The device will auto-link and show data once it connects to WiFi.</div>
        </div>
      )}
    </div>
  );
}

function ArduinoCloudSetup({ customerId, onDone, onBack }: { customerId: string; onDone: () => void; onBack: () => void }) {
  const { toast } = useToast();
  const [mode, setMode] = useState<"choose" | "link" | "provision">("choose");
  const [discovering, setDiscovering] = useState(false);
  const [things, setThings] = useState<any[]>([]);
  const [selectedThing, setSelectedThing] = useState<any>(null);
  const [locationName, setLocationName] = useState("");
  const [adding, setAdding] = useState(false);
  const [provisionResult, setProvisionResult] = useState<any>(null);

  const { data: customer } = useQuery<Customer>({
    queryKey: ["/api/customers", customerId],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/customers/${customerId}`));
      return res.json();
    },
    enabled: !!customerId,
  });

  const discover = async () => {
    setDiscovering(true);
    try {
      const resp = await fetch(resolveUrl("/api/arduino/cloud/discover"));
      if (!resp.ok) throw new Error(await resp.text());
      const data = await resp.json();
      setThings(data);
      if (data.length === 0) {
        toast({ title: "No Things found", description: "No existing Things in your Arduino Cloud account" });
      }
    } catch (err: any) {
      toast({ title: "Discovery failed", description: err.message, variant: "destructive" });
    } finally {
      setDiscovering(false);
    }
  };

  const addCloudDevice = async () => {
    if (!selectedThing || !locationName) return;
    setAdding(true);
    try {
      const resp = await apiRequest("POST", "/api/shelly/devices", {
        name: locationName,
        deviceType: "arduino_cloud",
        customerId,
        cloudDeviceId: selectedThing.deviceId || selectedThing.thingId,
        cloudEnabled: "true",
      });
      const device = await resp.json();

      await apiRequest("PATCH", `/api/shelly/devices/${device.id}/last-status`, {
        arduinoCloud: {
          thingId: selectedThing.thingId,
          thingName: selectedThing.thingName,
          deviceId: selectedThing.deviceId,
          deviceName: selectedThing.deviceName,
        },
      });

      toast({
        title: "Arduino Cloud device linked!",
        description: `${selectedThing.thingName} → ${locationName}`,
      });
      onDone();
    } catch (err: any) {
      toast({ title: "Failed to add", description: err.message, variant: "destructive" });
    } finally {
      setAdding(false);
    }
  };

  const provisionNew = async () => {
    if (!locationName) return;
    setAdding(true);
    try {
      const resp = await apiRequest("POST", "/api/arduino/cloud/provision", {
        customerName: customer?.name || "Customer",
        locationName,
        customerId,
      });
      const data = await resp.json();
      setProvisionResult(data);
      toast({
        title: "Arduino Cloud setup complete!",
        description: `Created "${data.arduinoCloud.thingName}" with ${data.arduinoCloud.propertiesCreated} sensor variables`,
      });
      onDone();
    } catch (err: any) {
      toast({ title: "Provisioning failed", description: err.message, variant: "destructive" });
    } finally {
      setAdding(false);
    }
  };

  if (mode === "choose") {
    return (
      <div className="space-y-3">
        <div className="bg-violet-500/5 border border-violet-500/20 rounded-lg p-3">
          <div className="text-xs font-medium text-violet-600 mb-1">Arduino IoT Cloud</div>
          <div className="text-[10px] text-muted-foreground">
            Set up an Arduino Cloud sensor hub for this customer. Everything is configured from here.
          </div>
        </div>
        <button
          className="w-full text-left border rounded-lg p-3 hover:bg-accent transition-colors cursor-pointer"
          onClick={() => setMode("provision")}
          data-testid="button-provision-new"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-violet-500/10 flex items-center justify-center">
              <Plus className="w-4 h-4 text-violet-500" />
            </div>
            <div>
              <div className="font-medium text-xs">Create New Sensor Hub</div>
              <div className="text-[10px] text-muted-foreground">Auto-creates a Thing with all HVAC sensor variables in Arduino Cloud</div>
            </div>
          </div>
        </button>
        <button
          className="w-full text-left border rounded-lg p-3 hover:bg-accent transition-colors cursor-pointer"
          onClick={() => { setMode("link"); discover(); }}
          data-testid="button-link-existing"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-blue-500/10 flex items-center justify-center">
              <Search className="w-4 h-4 text-blue-500" />
            </div>
            <div>
              <div className="font-medium text-xs">Link Existing Thing</div>
              <div className="text-[10px] text-muted-foreground">Connect a Thing that's already set up in Arduino Cloud</div>
            </div>
          </div>
        </button>
        <Button variant="outline" className="w-full" onClick={onBack} data-testid="button-back-arduino-cloud">Back</Button>
      </div>
    );
  }

  if (mode === "provision") {
    return (
      <div className="space-y-3">
        <div className="bg-violet-500/5 border border-violet-500/20 rounded-lg p-3 space-y-2">
          <div className="text-xs font-medium text-violet-600">Create HVAC Sensor Hub</div>
          <div className="text-[10px] text-muted-foreground">
            This will create a new Thing in Arduino Cloud for <span className="font-medium">{customer?.name || "this customer"}</span> with all HVAC sensor variables pre-configured:
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground mt-1">
            <div>• CT Amps / Watts</div>
            <div>• Supply Temp</div>
            <div>• Return Temp</div>
            <div>• Suction Temp</div>
            <div>• Liquid Temp</div>
            <div>• Ambient Temp</div>
            <div>• Ambient Humidity</div>
            <div>• Suction PSI</div>
            <div>• Discharge PSI</div>
          </div>
        </div>
        <div>
          <label className="text-xs font-medium">Install Location</label>
          <Input
            placeholder="Condenser, Air Handler, Attic..."
            value={locationName}
            onChange={(e) => setLocationName(e.target.value)}
            className="mt-1"
            data-testid="input-provision-location"
          />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => setMode("choose")} data-testid="button-back-provision">Back</Button>
          <Button
            className="flex-1"
            disabled={!locationName || adding}
            onClick={provisionNew}
            data-testid="button-create-hub"
          >
            {adding ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Cpu className="w-4 h-4 mr-2" />}
            {adding ? "Creating..." : "Create Hub"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="bg-blue-500/5 border border-blue-500/20 rounded-lg p-3">
        <div className="text-xs font-medium text-blue-600 mb-1">Link Existing Thing</div>
        <div className="text-[10px] text-muted-foreground">
          Select a Thing from your Arduino Cloud account to link to this customer.
        </div>
      </div>

      {things.length === 0 && discovering && (
        <div className="flex items-center justify-center py-4 text-xs text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin mr-2" /> Discovering Things...
        </div>
      )}

      {things.length === 0 && !discovering && (
        <Button className="w-full" variant="outline" onClick={discover} data-testid="button-retry-discover">
          <Search className="w-4 h-4 mr-2" /> Retry Discovery
        </Button>
      )}

      {things.length > 0 && (
        <div className="space-y-2 max-h-48 overflow-y-auto">
          {things.map((t: any) => (
            <button
              key={t.thingId}
              className={`w-full text-left border rounded-lg p-2.5 transition-colors cursor-pointer ${
                selectedThing?.thingId === t.thingId
                  ? "border-violet-500 bg-violet-500/5"
                  : "hover:bg-accent"
              }`}
              onClick={() => setSelectedThing(t)}
              data-testid={`thing-${t.thingId}`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium text-xs">{t.thingName}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {t.deviceName || "No device"} · {t.sensorProperties?.length || 0} sensor properties
                  </div>
                </div>
                {selectedThing?.thingId === t.thingId && (
                  <Badge variant="default" className="text-[10px]">Selected</Badge>
                )}
              </div>
              {t.sensorProperties?.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {t.sensorProperties.slice(0, 6).map((p: any) => (
                    <Badge key={p.id} variant="outline" className="text-[9px] font-mono">
                      {p.variable_name}: {p.last_value != null ? (typeof p.last_value === "number" ? p.last_value.toFixed(1) : p.last_value) : "—"}
                    </Badge>
                  ))}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {selectedThing && (
        <div>
          <label className="text-xs font-medium">Install Location</label>
          <Input
            placeholder="Condenser, Air Handler, Attic..."
            value={locationName}
            onChange={(e) => setLocationName(e.target.value)}
            className="mt-1"
            data-testid="input-arduino-cloud-name"
          />
        </div>
      )}

      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={() => setMode("choose")} data-testid="button-back-link">Back</Button>
        {selectedThing && (
          <Button
            className="flex-1"
            disabled={!locationName || adding}
            onClick={addCloudDevice}
            data-testid="button-add-arduino-cloud"
          >
            {adding ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Cloud className="w-4 h-4 mr-2" />}
            Link Thing
          </Button>
        )}
      </div>
    </div>
  );
}

function WarrantyBadge({ equipId }: { equipId: string }) {
  const { data: warranty, isLoading } = useQuery<any>({
    queryKey: ["/api/equipment", equipId, "warranty"],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/equipment/${equipId}/warranty`));
      return res.json();
    },
  });

  if (isLoading) return <Loader2 className="w-3 h-3 animate-spin" />;
  if (!warranty) return null;

  if (warranty.warrantyStatus === "active") {
    return (
      <div className="space-y-1">
        <Badge className="bg-green-500/10 text-green-600 border-green-500/30 gap-1" data-testid={`badge-warranty-${equipId}`}>
          <ShieldCheck className="w-3 h-3" /> Warranty Active
        </Badge>
        <div className="text-xs text-muted-foreground space-y-0.5 pl-1">
          {warranty.partsWarranty && (
            <p>Parts: {warranty.partsWarranty.remainingYears > 0 ? `${warranty.partsWarranty.remainingYears}yr remaining` : "Expired"} ({warranty.partsWarranty.totalYears}yr total)</p>
          )}
          {warranty.compressorWarranty && (
            <p>Compressor: {warranty.compressorWarranty.remainingYears > 0 ? `${warranty.compressorWarranty.remainingYears}yr remaining` : "Expired"} ({warranty.compressorWarranty.totalYears}yr total)</p>
          )}
          {warranty.heatExchangerWarranty && (
            <p>Heat Exchanger: {warranty.heatExchangerWarranty.remainingYears > 0 ? `${warranty.heatExchangerWarranty.remainingYears}yr remaining` : "Expired"} ({warranty.heatExchangerWarranty.totalYears}yr total)</p>
          )}
          <p className="text-[10px] italic">{warranty.note}</p>
        </div>
      </div>
    );
  }

  if (warranty.warrantyStatus === "expired") {
    return (
      <div>
        <Badge variant="destructive" className="gap-1" data-testid={`badge-warranty-${equipId}`}>
          <ShieldAlert className="w-3 h-3" /> Warranty Expired
        </Badge>
        <p className="text-xs text-muted-foreground mt-1">{warranty.message}</p>
      </div>
    );
  }

  return (
    <Badge variant="secondary" className="gap-1" data-testid={`badge-warranty-${equipId}`}>
      <ShieldQuestion className="w-3 h-3" /> {warranty.message || "Warranty Unknown"}
    </Badge>
  );
}

export default function CustomerDetail() {
  const params = useParams<{ id: string }>();
  const goBack = useGoBack("/customers");
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState<Partial<Customer>>({});
  const [addEquipOpen, setAddEquipOpen] = useState(false);
  const [newEquip, setNewEquip] = useState({ unitType: "outdoor", make: "", model: "", serial: "" });
  const [peripheralDialog, setPeripheralDialog] = useState<{ open: boolean; deviceId: string; selectedType: string }>({ open: false, deviceId: "", selectedType: "dht22" });

  const { data: customer, isLoading } = useQuery<Customer>({
    queryKey: ["/api/customers", params.id],
  });

  const { data: equipmentList } = useQuery<Equipment[]>({
    queryKey: ["/api/customers", params.id, "equipment"],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/customers/${params.id}/equipment`));
      return res.json();
    },
    enabled: !!params.id,
  });

  const { data: sessions } = useQuery<TestSession[]>({
    queryKey: ["/api/customers", params.id, "sessions"],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/customers/${params.id}/sessions`));
      return res.json();
    },
    enabled: !!params.id,
  });

  const { data: allReports } = useQuery<Report[]>({
    queryKey: ["/api/reports"],
  });

  const updateMutation = useMutation({
    mutationFn: async (data: Partial<Customer>) => {
      const res = await apiRequest("PATCH", `/api/customers/${params.id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers", params.id] });
      toast({ title: "Customer Updated" });
      setEditing(false);
    },
  });

  const addEquipMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", `/api/customers/${params.id}/equipment`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers", params.id, "equipment"] });
      toast({ title: "Equipment Added" });
      setAddEquipOpen(false);
      setNewEquip({ unitType: "outdoor", make: "", model: "", serial: "" });
    },
  });

  const deleteEquipMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/equipment/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers", params.id, "equipment"] });
      toast({ title: "Equipment Removed" });
    },
  });

  const { data: shellyDevicesList } = useQuery<ShellyDevice[]>({
    queryKey: ["/api/shelly/devices/customer", params.id],
    enabled: !!params.id,
    refetchInterval: 15000,
  });

  const { data: shellyHistory } = useQuery<any[]>({
    queryKey: ["/api/shelly/readings/customer", params.id],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/shelly/readings/customer/${params.id}?hours=24`));
      return res.json();
    },
    enabled: !!params.id && (shellyDevicesList?.length ?? 0) > 0,
    refetchInterval: 60000,
  });

  const { data: customerAlerts } = useQuery<PredictiveAlert[]>({
    queryKey: ["/api/predictive/alerts/customer", params.id],
    queryFn: async () => {
      const res = await fetch(resolveUrl(`/api/predictive/alerts/customer/${params.id}`));
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!params.id,
    refetchInterval: 30000,
  });

  const resolveAlertMutation = useMutation({
    mutationFn: async (alertId: string) => {
      await apiRequest("PATCH", `/api/predictive/alerts/${alertId}/resolve`, {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/predictive/alerts/customer", params.id] });
    },
  });

  const [addonStatus, setAddonStatus] = useState<Record<string, any>>({});
  const [addonLoading, setAddonLoading] = useState<Record<string, boolean>>({});
  const [expandedDevices, setExpandedDevices] = useState<Record<string, boolean>>({});
  const [localSensorRoles, setLocalSensorRoles] = useState<Record<string, Record<string, string>>>({});

  const checkAddonStatus = useCallback(async (device: ShellyDevice) => {
    setAddonLoading(prev => ({ ...prev, [device.id]: true }));
    try {
      const tryLocal = async () => {
        try {
          if (Capacitor.isNativePlatform()) {
            const { CapacitorHttp } = await import("@capacitor/core");
            const resp = await CapacitorHttp.get({
              url: `http://${device.deviceIp}/rpc/Shelly.GetStatus`,
              connectTimeout: 5000,
              readTimeout: 5000,
            });
            if (resp.status === 200) {
              const data = resp.data;
              const sensors: any[] = [];
              const allKeys = Object.keys(data);
              for (const [key, value] of Object.entries(data as Record<string, any>)) {
                if (key.startsWith("temperature:")) {
                  sensors.push({ key, type: "temperature", name: key, value: { tC: (value as any)?.tC, tF: (value as any)?.tF }, raw: value });
                }
                if (key.startsWith("humidity:")) {
                  sensors.push({ key, type: "humidity", name: key, value: { rh: (value as any)?.rh }, raw: value });
                }
                if (key.startsWith("dht:")) {
                  const v = value as any;
                  const sId = parseInt(key.split(":")[1]);
                  if (v?.tC != null || v?.tF != null) {
                    sensors.push({ key: `temperature:${200 + sId}`, type: "temperature", name: `DHT Temp ${sId}`, value: { tC: v.tC, tF: v.tF }, raw: value });
                  }
                  if (v?.rh != null) {
                    sensors.push({ key: `humidity:${300 + sId}`, type: "humidity", name: `DHT Humidity ${sId}`, value: { rh: v.rh }, raw: value });
                  }
                }
              }
              let sysConfigData: any = null;
              let componentsData: any = null;
              const sysConfig = await CapacitorHttp.get({
                url: `http://${device.deviceIp}/rpc/Sys.GetConfig`,
                connectTimeout: 5000,
                readTimeout: 5000,
              });
              if (sysConfig.status === 200) sysConfigData = sysConfig.data;
              try {
                const compResp = await CapacitorHttp.post({
                  url: `http://${device.deviceIp}/rpc`,
                  headers: { "Content-Type": "application/json" },
                  data: { id: 1, method: "Shelly.GetComponents", params: {} },
                  connectTimeout: 5000,
                  readTimeout: 5000,
                });
                if (compResp.status === 200) componentsData = compResp.data?.result;
              } catch {}
              const addonEnabled = sysConfigData?.device?.addon_type === "sensor" || sysConfigData?.device?.addon_type != null;
              return { reachable: true, addonSupported: true, addonEnabled: addonEnabled || sensors.length > 0, sensors, source: "local", rawKeys: allKeys, rawStatus: data, sysConfig: sysConfigData, components: componentsData };
            }
          }
        } catch {}
        try {
          const resp = await fetch(`http://${device.deviceIp}/rpc/Shelly.GetStatus`, { signal: AbortSignal.timeout(5000) });
          if (resp.ok) {
            const data = await resp.json();
            const sensors: any[] = [];
            for (const [key, value] of Object.entries(data as Record<string, any>)) {
              if (key.startsWith("temperature:")) {
                sensors.push({ key, type: "temperature", name: key, value: { tC: (value as any)?.tC, tF: (value as any)?.tF } });
              }
              if (key.startsWith("humidity:")) {
                sensors.push({ key, type: "humidity", name: key, value: { rh: (value as any)?.rh } });
              }
              if (key.startsWith("dht:")) {
                const v = value as any;
                const sId = parseInt(key.split(":")[1]);
                if (v?.tC != null || v?.tF != null) {
                  sensors.push({ key: `temperature:${200 + sId}`, type: "temperature", name: `DHT Temp ${sId}`, value: { tC: v.tC, tF: v.tF } });
                }
                if (v?.rh != null) {
                  sensors.push({ key: `humidity:${300 + sId}`, type: "humidity", name: `DHT Humidity ${sId}`, value: { rh: v.rh } });
                }
              }
            }
            return { reachable: true, addonSupported: true, addonEnabled: sensors.length > 0, sensors, source: "local" };
          }
        } catch {}
        return null;
      };
      const localResult = await tryLocal();
      if (localResult) {
        setAddonStatus(prev => ({ ...prev, [device.id]: localResult }));
        return;
      }
      try {
        const res = await fetch(resolveUrl(`/api/shelly/devices/${device.id}/addon`));
        const result = await res.json();
        if (result.reachable) {
          setAddonStatus(prev => ({ ...prev, [device.id]: { ...result, source: "server" } }));
          return;
        }
      } catch {}
      const lastStatus = device.lastStatus as any;
      if (lastStatus?.sensors && lastStatus.sensors.length > 0) {
        const cloudSensors = lastStatus.sensors.map((s: any) => ({
          key: `${s.type}:${s.id}`,
          type: s.type,
          name: s.label || `${s.type}:${s.id}`,
          value: s.type === "temperature" ? { tC: s.tC, tF: s.tF } : { rh: s.rh },
        }));
        setAddonStatus(prev => ({ ...prev, [device.id]: { reachable: true, addonSupported: true, addonEnabled: true, sensors: cloudSensors, source: "cloud data" } }));
        return;
      }
      setAddonStatus(prev => ({ ...prev, [device.id]: { reachable: false, addonSupported: false, addonEnabled: false, sensors: [], error: "Cannot reach device" } }));
    } catch (err: any) {
      setAddonStatus(prev => ({ ...prev, [device.id]: { reachable: false, addonSupported: false, addonEnabled: false, sensors: [], error: err.message } }));
    } finally {
      setAddonLoading(prev => ({ ...prev, [device.id]: false }));
    }
  }, []);

  const [addGatewayOpen, setAddGatewayOpen] = useState(false);
  const [gatewayIp, setGatewayIp] = useState("");
  const [testedIp, setTestedIp] = useState("");
  const [gatewayName, setGatewayName] = useState("");
  const [gatewayAuth, setGatewayAuth] = useState({ user: "", pass: "" });
  const [testResult, setTestResult] = useState<any>(null);
  const [testing, setTesting] = useState(false);
  const [pollingDeviceId, setPollingDeviceId] = useState<string | null>(null);
  const [renamingDeviceId, setRenamingDeviceId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanResults, setScanResults] = useState<Array<{ ip: string; deviceType: string; name: string; mac: string; sensorCount: number }>>([]);
  const [scanSubnet, setScanSubnet] = useState("");
  const [setupStep, setSetupStep] = useState<"choose" | "new-power" | "new-connect" | "new-wifi" | "new-configuring" | "new-reconnect" | "new-scanning" | "existing-scan" | "manual">("choose");
  const [customerWifiSsid, setCustomerWifiSsid] = useState("");
  const [customerWifiPass, setCustomerWifiPass] = useState("");
  const [shellyDetected, setShellyDetected] = useState(false);
  const [shellyInfo, setShellyInfo] = useState<any>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [liveMonitorData, setLiveMonitorData] = useState<Record<string, any>>({});
  const [monitoringActive, setMonitoringActive] = useState(true);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const pollFailCountRef = useRef<Record<string, number>>({});
  const lastPollResultRef = useRef<Record<string, boolean>>({});

  const isNativeApp = Capacitor.isNativePlatform();

  const pollDeviceLocally = useCallback(async (device: ShellyDevice) => {
    const isArduino = device.deviceType === "arduino_r4" || device.deviceType === "arduino_cloud";

    const tryNativeDirect = async (): Promise<any> => {
      if (!isNativeApp || isArduino) return null;
      try {
        const { CapacitorHttp } = await import("@capacitor/core");
        const headers: Record<string, string> = {};
        if (device.authUser && device.authPass) {
          headers["Authorization"] = `Basic ${btoa(`${device.authUser}:${device.authPass}`)}`;
        }
        const res = await CapacitorHttp.get({
          url: `http://${device.deviceIp}/rpc/Shelly.GetStatus`,
          headers,
          connectTimeout: 5000,
          readTimeout: 5000,
        });
        if (res.status === 200 && res.data) {
          return typeof res.data === "string" ? JSON.parse(res.data) : res.data;
        }
      } catch {}
      return null;
    };

    const tryServerStatus = async (): Promise<any> => {
      try {
        const res = await fetch(resolveUrl(`/api/shelly/devices/${device.id}/status`));
        if (res.ok) {
          const data = await res.json();
          if (data && data.online) return { _fromServer: true, ...data };
        }
      } catch {}
      return null;
    };

    try {
      let statusData = await tryNativeDirect();
      let isDirectPoll = !!statusData;

      if (!statusData) {
        statusData = await tryServerStatus();
      }

      if (statusData) {
        pollFailCountRef.current[device.id] = 0;
        lastPollResultRef.current[device.id] = true;

        if (statusData._fromServer) {
          setLiveMonitorData(prev => ({ ...prev, [device.id]: { ...statusData, online: true, lastPollAt: statusData.lastPollAt || new Date().toISOString() } }));
        } else {
          const sw = statusData["switch:0"] || {};
          const sensors: any[] = [];
          for (const [key, value] of Object.entries(statusData)) {
            if (key.startsWith("temperature:")) {
              const sId = parseInt(key.split(":")[1]);
              sensors.push({ id: sId, type: "temperature", label: `Sensor ${sId}`, tC: (value as any)?.tC ?? null, tF: (value as any)?.tF ?? null });
            }
            if (key.startsWith("humidity:")) {
              const sId = parseInt(key.split(":")[1]);
              sensors.push({ id: sId, type: "humidity", label: `Humidity ${sId}`, rh: (value as any)?.rh ?? null });
            }
          }
          const localResult = {
            online: true,
            apower: sw.apower ?? 0,
            voltage: sw.voltage ?? 0,
            current: sw.current ?? 0,
            deviceTempC: sw.temperature?.tC ?? null,
            deviceTempF: sw.temperature?.tF ?? null,
            totalEnergy: sw.aenergy?.total ?? null,
            relayOn: sw.output ?? false,
            sensors,
            lastPollAt: new Date().toISOString(),
          };
          setLiveMonitorData(prev => ({ ...prev, [device.id]: localResult }));
          if (isDirectPoll) {
            try {
              await apiRequest("POST", "/api/shelly/readings/log", {
                deviceId: device.id,
                customerId: device.customerId,
                apower: localResult.apower,
                voltage: localResult.voltage,
                current: localResult.current,
                energyTotal: localResult.totalEnergy,
                deviceTempC: localResult.deviceTempC,
                sensorData: sensors.length > 0 ? sensors : null,
              });
            } catch {}
          }
        }
      } else {
        lastPollResultRef.current[device.id] = false;
        const failCount = (pollFailCountRef.current[device.id] || 0) + 1;
        pollFailCountRef.current[device.id] = failCount;
        if (failCount >= 2) {
          setLiveMonitorData(prev => ({ ...prev, [device.id]: { ...(prev[device.id] || {}), online: false, lastPollAt: new Date().toISOString() } }));
        }
      }
    } catch {
      lastPollResultRef.current[device.id] = false;
      setLiveMonitorData(prev => ({ ...prev, [device.id]: { ...(prev[device.id] || {}), online: false, lastPollAt: new Date().toISOString() } }));
    }
  }, [isNativeApp]);

  const doShellyRpc = useCallback(async (device: ShellyDevice, method: string, body?: any) => {
    console.log(`[Shelly RPC] ${method} -> ${device.deviceIp || "no IP"}`);

    if (Capacitor.isNativePlatform() && device.deviceIp) {
      try {
        const { CapacitorHttp } = await import("@capacitor/core");
        const resp = await CapacitorHttp.post({
          url: `http://${device.deviceIp}/rpc`,
          headers: { "Content-Type": "application/json" },
          data: { id: 1, method, params: body || {} },
          connectTimeout: 8000,
          readTimeout: 8000,
        });
        console.log(`[Shelly RPC] Local response status: ${resp.status}`);
        if (resp.status === 200) {
          const d = typeof resp.data === "string" ? JSON.parse(resp.data) : resp.data;
          console.log(`[Shelly RPC] Local response data:`, JSON.stringify(d).substring(0, 200));
          if (d?.error) return d;
          return d?.result ?? d;
        }
        throw new Error(`Shelly returned HTTP ${resp.status}`);
      } catch (e: any) {
        console.error(`[Shelly RPC] Local failed: ${e.message}`);
        toast({ title: "Local connection failed", description: `${method}: ${e.message}. Make sure you're on the same WiFi as the Shelly device (${device.deviceIp}).`, variant: "destructive" });
        throw e;
      }
    }

    if (!Capacitor.isNativePlatform() && device.deviceIp) {
      const resp = await fetch(`http://${device.deviceIp}/rpc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: 1, method, params: body || {} }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      if (json?.error) return json;
      return json.result ?? json;
    }

    throw new Error(`Cannot reach device — no IP address configured`);
  }, [toast]);

  const enableAddonLocally = useCallback(async (device: ShellyDevice) => {
    setAddonLoading(prev => ({ ...prev, [device.id]: true }));
    try {
      await doShellyRpc(device, "Sys.SetConfig", { config: { device: { addon_type: "sensor" } } });
      toast({ title: "Add-On enabled", description: "Rebooting device to detect sensors..." });
      await doShellyRpc(device, "Shelly.Reboot");
      await new Promise(r => setTimeout(r, 12000));
      await checkAddonStatus(device);
      await pollDeviceLocally(device);
      toast({ title: "Device rebooted", description: "Check if sensors are now detected." });
    } catch (err: any) {
      try {
        await fetch(resolveUrl(`/api/shelly/devices/${device.id}/addon/enable`), { method: "POST" });
        toast({ title: "Add-On enabled via server", description: "Rebooting..." });
        await fetch(resolveUrl(`/api/shelly/devices/${device.id}/reboot`), { method: "POST" });
        await new Promise(r => setTimeout(r, 12000));
        await checkAddonStatus(device);
      } catch (e2: any) {
        toast({ title: "Failed to enable Add-On", description: e2.message, variant: "destructive" });
      }
    } finally {
      setAddonLoading(prev => ({ ...prev, [device.id]: false }));
    }
  }, [toast, checkAddonStatus, pollDeviceLocally, doShellyRpc]);

  const addPeripheral = useCallback(async (device: ShellyDevice, peripheralType: string) => {
    setAddonLoading(prev => ({ ...prev, [device.id]: true }));
    const log: string[] = [];
    try {
      let existingPeripherals: any[] = [];
      try {
        const peripheralsRaw = await doShellyRpc(device, "SensorAddon.GetPeripherals");
        log.push(`GetPeripherals raw: ${JSON.stringify(peripheralsRaw)}`);
        existingPeripherals = peripheralsRaw?.peripherals || peripheralsRaw?.devices || [];
        if (Array.isArray(peripheralsRaw)) existingPeripherals = peripheralsRaw;
      } catch (e: any) {
        log.push(`GetPeripherals failed: ${e.message}`);
      }
      const existingCids = existingPeripherals.map((p: any) => {
        const cid = p.attrs?.cid || p.cid;
        if (cid != null) return cid;
        const comp = p.component || "";
        const match = comp.match(/:(\d+)$/);
        return match ? parseInt(match[1]) : null;
      }).filter((c: any) => c != null) as number[];
      const nextCid = existingCids.length > 0 ? Math.max(...existingCids) + 1 : 100;
      log.push(`Existing peripherals: ${existingPeripherals.length}, Next CID: ${nextCid}`);

      const typeLabels: Record<string, string> = {
        dht22: "Temperature & Humidity (DHT22)",
        ds18b20: "Temperature (DS18B20)",
        digital_in: "Digital Input",
        analog_in: "Analog Input",
        voltmeter: "Voltmeter",
      };

      let addedCount = 0;

      if (peripheralType === "ds18b20") {
        toast({ title: "Scanning OneWire bus...", description: "Looking for DS18B20 sensors" });
        let addresses: string[] = [];
        let scanDevices: any[] = [];
        let removedDht22: any = null;

        try {
          let scanResult = await doShellyRpc(device, "SensorAddon.OneWireScan");
          log.push(`OneWireScan raw: ${JSON.stringify(scanResult)}`);

          if (scanResult?.error) {
            const errMsg = scanResult.error.message || JSON.stringify(scanResult.error);
            log.push(`OneWireScan error: ${errMsg}`);

            if (errMsg.includes("DHT22")) {
              log.push("DHT22 detected — temporarily removing to allow OneWire scan...");
              toast({ title: "DHT22 detected", description: "Temporarily removing DHT22 to scan for DS18B20..." });

              const dht22Peripheral = existingPeripherals.find((p: any) => {
                const pType = p.type || p.attrs?.type || "";
                return pType === "dht22" || pType === "DHT22";
              });
              const dht22Cid = dht22Peripheral ? (dht22Peripheral.attrs?.cid ?? dht22Peripheral.cid ?? 100) : 100;
              log.push(`DHT22 CID to remove: ${dht22Cid}`);

              try {
                const removeResult = await doShellyRpc(device, "SensorAddon.RemovePeripheral", { cid: dht22Cid });
                log.push(`RemovePeripheral DHT22 CID ${dht22Cid}: ${JSON.stringify(removeResult)}`);
                removedDht22 = { cid: dht22Cid, type: "dht22" };
              } catch (e: any) {
                log.push(`RemovePeripheral DHT22 failed: ${e.message}`);
              }

              if (removedDht22) {
                await new Promise(r => setTimeout(r, 2000));
                try {
                  scanResult = await doShellyRpc(device, "SensorAddon.OneWireScan");
                  log.push(`OneWireScan retry: ${JSON.stringify(scanResult)}`);
                } catch (e: any) {
                  log.push(`OneWireScan retry failed: ${e.message}`);
                  toast({ title: "OneWire scan failed after DHT22 removal", description: e.message, variant: "destructive" });
                  try {
                    await doShellyRpc(device, "SensorAddon.AddPeripheral", { type: "dht22", attrs: { cid: removedDht22.cid } });
                    log.push("Re-added DHT22 after failed scan");
                  } catch {}
                  setAddonStatus(prev => ({ ...prev, [device.id]: { ...prev[device.id], scanLog: log.join("\n") } }));
                  return;
                }
              }
            } else {
              toast({ title: "OneWire scan failed", description: errMsg, variant: "destructive" });
              setAddonStatus(prev => ({ ...prev, [device.id]: { ...prev[device.id], scanLog: log.join("\n") } }));
              return;
            }
          }

          if (scanResult && !scanResult.error) {
            if (scanResult?.devices && Array.isArray(scanResult.devices)) {
              scanDevices = scanResult.devices;
              addresses = scanDevices.map((d: any) => d.addr).filter(Boolean);
            } else if (scanResult?.addrs) {
              addresses = scanResult.addrs;
            } else if (scanResult?.result?.devices) {
              scanDevices = scanResult.result.devices;
              addresses = scanDevices.map((d: any) => d.addr).filter(Boolean);
            } else if (scanResult?.result?.addrs) {
              addresses = scanResult.result.addrs;
            }
          }
        } catch (e: any) {
          log.push(`OneWireScan failed: ${e.message}`);
          toast({ title: "OneWire scan failed", description: e.message, variant: "destructive" });
          setAddonStatus(prev => ({ ...prev, [device.id]: { ...prev[device.id], scanLog: log.join("\n") } }));
          return;
        }
        log.push(`Addresses found: ${addresses.length} - ${addresses.join(", ") || "none"}`);

        const existingAddrs = new Set(existingPeripherals.map((p: any) => p.attrs?.addr || p.addr).filter(Boolean));
        for (const sd of scanDevices) {
          if (sd.component) existingAddrs.add(sd.addr);
        }

        const allKnownCids = [...existingCids];
        for (const sd of scanDevices) {
          if (sd.component) {
            const cidMatch = String(sd.component).match(/:(\d+)$/);
            if (cidMatch) allKnownCids.push(parseInt(cidMatch[1]));
          }
        }
        const actualNextCid = allKnownCids.length > 0 ? Math.max(...allKnownCids) + 1 : 100;

        if (addresses.length > 0) {
          const newAddrs = addresses.filter(a => !existingAddrs.has(a));
          if (newAddrs.length > 0) {
            toast({ title: `Adding ${newAddrs.length} DS18B20 sensor(s)...` });
            for (const addr of newAddrs) {
              const cid = actualNextCid + addedCount;
              try {
                const addResult = await doShellyRpc(device, "SensorAddon.AddPeripheral", {
                  type: "ds18b20", attrs: { cid, addr },
                });
                if (addResult?.error) {
                  log.push(`AddPeripheral ${addr} CID ${cid}: ERROR - ${JSON.stringify(addResult.error)}`);
                  toast({ title: `Sensor ${addr} error`, description: addResult.error.message || JSON.stringify(addResult.error), variant: "destructive" });
                } else {
                  log.push(`AddPeripheral ${addr} CID ${cid}: OK`);
                  addedCount++;
                }
              } catch (e: any) {
                log.push(`AddPeripheral ${addr} CID ${cid} FAILED: ${e.message}`);
              }
            }
          } else {
            toast({ title: "All DS18B20 sensors already registered", description: `${addresses.length} on bus, all added.` });
          }
        } else {
          toast({ title: "No DS18B20 sensors found on OneWire bus", description: "Make sure the sensor is connected to the add-on board.", variant: "destructive" });
        }

        if (removedDht22) {
          log.push("Re-adding DHT22 peripheral...");
          try {
            const readdResult = await doShellyRpc(device, "SensorAddon.AddPeripheral", { type: "dht22", attrs: { cid: removedDht22.cid } });
            if (readdResult?.error) {
              log.push(`Re-add DHT22 CID ${removedDht22.cid}: ERROR - ${JSON.stringify(readdResult.error)}`);
              toast({ title: "Warning: DHT22 re-add failed", description: readdResult.error.message || "Try adding DHT22 manually", variant: "destructive" });
            } else {
              log.push(`Re-add DHT22 CID ${removedDht22.cid}: OK`);
              toast({ title: "DHT22 restored", description: "Both DHT22 and DS18B20 sensors are now registered" });
            }
          } catch (e: any) {
            log.push(`Re-add DHT22 FAILED: ${e.message}`);
            toast({ title: "Warning: DHT22 re-add failed", description: e.message, variant: "destructive" });
          }
        }
      } else {
        toast({ title: `Adding ${typeLabels[peripheralType] || peripheralType}...` });
        try {
          const addResult = await doShellyRpc(device, "SensorAddon.AddPeripheral", {
            type: peripheralType, attrs: { cid: nextCid },
          });
          if (addResult?.error) {
            log.push(`AddPeripheral ${peripheralType} CID ${nextCid}: ERROR - ${JSON.stringify(addResult.error)}`);
            toast({ title: "Failed to add peripheral", description: addResult.error.message || JSON.stringify(addResult.error), variant: "destructive" });
          } else {
            log.push(`AddPeripheral ${peripheralType} CID ${nextCid}: OK`);
            addedCount++;
            toast({ title: `${typeLabels[peripheralType] || peripheralType} added!`, description: `Registered as CID ${nextCid}` });
          }
        } catch (e: any) {
          log.push(`AddPeripheral ${peripheralType} FAILED: ${e.message}`);
          toast({ title: "Failed to add peripheral", description: e.message, variant: "destructive" });
        }
      }

      log.push(`Total added: ${addedCount}`);

      if (addedCount > 0) {
        toast({ title: "Rebooting device...", description: "Waiting 15 seconds for sensors to initialize." });
        try { await doShellyRpc(device, "Shelly.Reboot"); } catch {}
        await new Promise(r => setTimeout(r, 15000));
      }

      await checkAddonStatus(device);
      await pollDeviceLocally(device);

      setAddonStatus(prev => ({
        ...prev,
        [device.id]: { ...prev[device.id], scanLog: log.join("\n") },
      }));
      toast({ title: addedCount > 0 ? `Added ${addedCount} peripheral(s)` : "Complete", description: addedCount > 0 ? "Check sensor readings above." : "No new peripherals added." });
    } catch (err: any) {
      log.push(`EXCEPTION: ${err.message}`);
      setAddonStatus(prev => ({
        ...prev,
        [device.id]: { ...prev[device.id], scanLog: log.join("\n") },
      }));
      toast({ title: "Failed to add peripheral", description: err.message, variant: "destructive" });
    } finally {
      setAddonLoading(prev => ({ ...prev, [device.id]: false }));
    }
  }, [toast, doShellyRpc, checkAddonStatus, pollDeviceLocally]);

  const [relayToggling, setRelayToggling] = useState<Record<number, boolean>>({});
  const toggleRelay = useCallback(async (device: ShellyDevice, turnOn: boolean) => {
    setRelayToggling(prev => ({ ...prev, [device.id]: true }));
    try {
      let directSuccess = false;
      try {
        const result = await doShellyRpc(device, "Switch.Set", { id: 0, on: turnOn });
        if (!result?.error) directSuccess = true;
      } catch {}

      if (directSuccess) {
        setLiveMonitorData(prev => {
          const existing = prev[device.id] || {};
          return { ...prev, [device.id]: { ...existing, relayOn: turnOn } };
        });
        toast({ title: `Relay ${turnOn ? "ON" : "OFF"}`, description: `Switch ${turnOn ? "turned on" : "turned off"} successfully` });
      } else {
        const res = await apiRequest("POST", `/api/shelly/commands/${device.id}/relay`, { action: turnOn ? "on" : "off" });
        const data = await res.json();
        setLiveMonitorData(prev => {
          const existing = prev[device.id] || {};
          return { ...prev, [device.id]: { ...existing, relayOn: turnOn } };
        });
        toast({ title: `Relay ${turnOn ? "ON" : "OFF"} Queued`, description: data.message || "Command will execute within 60 seconds" });
      }
    } catch (e: any) {
      toast({ title: "Relay Error", description: e.message || "Failed to toggle relay", variant: "destructive" });
    }
    setRelayToggling(prev => ({ ...prev, [device.id]: false }));
  }, [toast]);

  const rebootDeviceLocally = useCallback(async (device: ShellyDevice) => {
    setAddonLoading(prev => ({ ...prev, [device.id]: true }));
    try {
      let rebooted = false;
      if (Capacitor.isNativePlatform()) {
        try {
          const { CapacitorHttp } = await import("@capacitor/core");
          await CapacitorHttp.post({
            url: `http://${device.deviceIp}/rpc`,
            headers: { "Content-Type": "application/json" },
            data: { id: 1, method: "Shelly.Reboot", params: {} },
            connectTimeout: 5000,
            readTimeout: 5000,
          });
          rebooted = true;
        } catch {}
      }
      if (!rebooted) {
        try {
          await fetch(`http://${device.deviceIp}/rpc`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: 1, method: "Shelly.Reboot", params: {} }),
            signal: AbortSignal.timeout(5000),
          });
          rebooted = true;
        } catch {}
      }
      if (!rebooted) {
        await fetch(resolveUrl(`/api/shelly/devices/${device.id}/reboot`), { method: "POST" });
      }
      toast({ title: "Rebooting", description: "Device will restart in ~10 seconds..." });
      await new Promise(r => setTimeout(r, 12000));
      await checkAddonStatus(device);
      await pollDeviceLocally(device);
    } catch (err: any) {
      toast({ title: "Reboot failed", description: err.message, variant: "destructive" });
    } finally {
      setAddonLoading(prev => ({ ...prev, [device.id]: false }));
    }
  }, [toast, checkAddonStatus, pollDeviceLocally]);

  useEffect(() => {
    if (!shellyDevicesList?.length || !monitoringActive) return;

    const pollAll = () => {
      shellyDevicesList.forEach(device => pollDeviceLocally(device));
    };

    pollAll();

    pollIntervalRef.current = setInterval(pollAll, 10000);

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [shellyDevicesList, monitoringActive, pollDeviceLocally]);

  const checkShellyHotspot = async () => {
    const useNative = Capacitor.isNativePlatform();
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        if (useNative) {
          const { CapacitorHttp } = await import("@capacitor/core");
          const res = await CapacitorHttp.get({
            url: "http://192.168.33.1/shelly",
            connectTimeout: 5000,
            readTimeout: 5000,
          });
          if (res.status === 200 && res.data) {
            const info = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
            if (info.type || info.app || info.model) {
              setShellyDetected(true);
              setShellyInfo(info);
              return true;
            }
          }
        } else {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 5000);
          const res = await fetch("http://192.168.33.1/shelly", { signal: controller.signal });
          clearTimeout(timeout);
          if (res.ok) {
            const info = await res.json();
            if (info.type || info.app || info.model) {
              setShellyDetected(true);
              setShellyInfo(info);
              return true;
            }
          }
        }
      } catch {}
      if (attempt < 2) await new Promise(r => setTimeout(r, 1000));
    }
    setShellyDetected(false);
    setShellyInfo(null);
    return false;
  };

  const configureShellyWifi = async () => {
    setConfigError(null);
    setSetupStep("new-configuring");
    try {
      const useNative = Capacitor.isNativePlatform();
      const payload = {
        config: {
          sta: {
            ssid: customerWifiSsid,
            pass: customerWifiPass,
            enable: true,
          },
          ap: {
            enable: false,
          },
        },
      };

      if (useNative) {
        const { CapacitorHttp } = await import("@capacitor/core");
        const res = await CapacitorHttp.post({
          url: "http://192.168.33.1/rpc/WiFi.SetConfig",
          headers: { "Content-Type": "application/json" },
          data: payload,
          connectTimeout: 5000,
          readTimeout: 5000,
        });
        if (res.status !== 200) {
          setConfigError("Failed to send WiFi config to Shelly. Make sure you're still connected to its hotspot.");
          setSetupStep("new-wifi");
          return;
        }
        try {
          await CapacitorHttp.get({
            url: "http://192.168.33.1/rpc/Shelly.Reboot",
            connectTimeout: 2000,
            readTimeout: 2000,
          });
        } catch {}
      } else {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const res = await fetch("http://192.168.33.1/rpc/WiFi.SetConfig", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (!res.ok) {
          setConfigError("Failed to send WiFi config. Make sure you're connected to the Shelly hotspot.");
          setSetupStep("new-wifi");
          return;
        }
        try {
          const rebootCtrl = new AbortController();
          setTimeout(() => rebootCtrl.abort(), 2000);
          await fetch("http://192.168.33.1/rpc/Shelly.Reboot", { signal: rebootCtrl.signal });
        } catch {}
      }

      setSetupStep("new-reconnect");
    } catch (err) {
      setConfigError("Could not reach Shelly. Make sure you're connected to the ShellyPlus1PM hotspot.");
      setSetupStep("new-wifi");
    }
  };

  const resetSetup = () => {
    setSetupStep("choose");
    setShellyDetected(false);
    setShellyInfo(null);
    setCustomerWifiSsid("");
    setCustomerWifiPass("");
    setConfigError(null);
    setScanResults([]);
    setGatewayIp("");
    setGatewayName("");
    setTestResult(null);
    setTestedIp("");
  };

  const startLocalScan = async () => {
    setScanning(true);
    setScanResults([]);
    const subnets = scanSubnet
      ? [scanSubnet]
      : ["192.168.1", "192.168.0", "192.168.4", "192.168.2", "10.0.0", "10.0.1"];
    const found: typeof scanResults = [];
    let scannedCount = 0;
    const totalToScan = subnets.length * 254;

    for (const sub of subnets) {
      const batchSize = 30;
      for (let start = 1; start <= 254; start += batchSize) {
        const batch: Promise<void>[] = [];
        for (let i = start; i < Math.min(start + batchSize, 255); i++) {
          const ip = `${sub}.${i}`;
          batch.push(
            (async () => {
              try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 1200);
                const useNative = Capacitor.isNativePlatform();
                let res: Response;
                if (useNative) {
                  const { CapacitorHttp } = await import("@capacitor/core");
                  const nRes = await CapacitorHttp.get({
                    url: `http://${ip}/shelly`,
                    connectTimeout: 1200,
                    readTimeout: 1200,
                  });
                  clearTimeout(timeout);
                  if (nRes.status === 200 && nRes.data) {
                    const info = typeof nRes.data === "string" ? JSON.parse(nRes.data) : nRes.data;
                    if (info.type || info.app || info.model) {
                      found.push({
                        ip,
                        deviceType: info.app || info.type || info.model || "Shelly",
                        name: info.name || info.id || `Shelly @ ${ip}`,
                        mac: info.mac || "",
                        sensorCount: 0,
                      });
                      setScanResults([...found]);
                    }
                  }
                  return;
                }
                res = await fetch(`http://${ip}/shelly`, { signal: controller.signal, mode: "cors" });
                clearTimeout(timeout);
                if (res.ok) {
                  const info = await res.json();
                  if (info.type || info.app || info.model) {
                    found.push({
                      ip,
                      deviceType: info.app || info.type || info.model || "Shelly",
                      name: info.name || info.id || `Shelly @ ${ip}`,
                      mac: info.mac || "",
                      sensorCount: 0,
                    });
                    setScanResults([...found]);
                  }
                }
              } catch {}
            })()
          );
        }
        await Promise.allSettled(batch);
        scannedCount += batchSize;
      }
      if (found.length > 0 && !scanSubnet) break;
    }

    setScanning(false);
    if (found.length === 0) {
      toast({ title: "No Devices Found", description: "Make sure your phone is on the same WiFi as the Shelly device. Try entering the subnet (e.g. 192.168.1).", variant: "destructive" });
    } else {
      toast({ title: `Found ${found.length} Device${found.length > 1 ? "s" : ""}` });
    }
  };

  const testGatewayLocal = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const useNative = Capacitor.isNativePlatform();
      let statusData: any = null;

      if (useNative) {
        const { CapacitorHttp } = await import("@capacitor/core");
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (gatewayAuth.user && gatewayAuth.pass) {
          headers["Authorization"] = `Basic ${btoa(`${gatewayAuth.user}:${gatewayAuth.pass}`)}`;
        }
        const res = await CapacitorHttp.get({
          url: `http://${gatewayIp}/rpc/Shelly.GetStatus`,
          headers,
          connectTimeout: 5000,
          readTimeout: 5000,
        });
        if (res.status === 200 && res.data) {
          statusData = typeof res.data === "string" ? JSON.parse(res.data) : res.data;
        }
      } else {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (gatewayAuth.user && gatewayAuth.pass) {
          headers["Authorization"] = `Basic ${btoa(`${gatewayAuth.user}:${gatewayAuth.pass}`)}`;
        }
        try {
          const res = await fetch(`http://${gatewayIp}/rpc/Shelly.GetStatus`, { signal: controller.signal, headers });
          clearTimeout(timeout);
          if (res.ok) statusData = await res.json();
        } catch {
          clearTimeout(timeout);
          const serverRes = await apiRequest("POST", "/api/shelly/test-connection", {
            deviceIp: gatewayIp,
            authUser: gatewayAuth.user || undefined,
            authPass: gatewayAuth.pass || undefined,
          });
          const serverData = await serverRes.json();
          setTestResult(serverData);
          setTestedIp(gatewayIp);
          setTesting(false);
          if (serverData.online) {
            toast({ title: "✓ Shelly Connected", description: `${serverData.voltage ?? 0}V · ${serverData.apower ?? 0}W${serverData.sensors?.length > 0 ? ` · ${serverData.sensors.length} sensor${serverData.sensors.length > 1 ? 's' : ''}` : ''}` });
          } else {
            toast({ title: "Connection Failed", description: "Could not reach device at that IP", variant: "destructive" });
          }
          return;
        }
      }

      if (statusData) {
        const switchData = statusData["switch:0"] || {};
        const sensors: any[] = [];
        for (const [key, value] of Object.entries(statusData)) {
          if (key.startsWith("temperature:")) {
            const sId = parseInt(key.split(":")[1]);
            sensors.push({ id: sId, type: "temperature", label: `Sensor ${sId}`, tC: (value as any)?.tC ?? null, tF: (value as any)?.tF ?? null, rh: null });
          }
          if (key.startsWith("humidity:")) {
            const sId = parseInt(key.split(":")[1]);
            sensors.push({ id: sId, type: "humidity", label: `Humidity ${sId}`, tC: null, tF: null, rh: (value as any)?.rh ?? null });
          }
          if (key.startsWith("dht:")) {
            const sId = parseInt(key.split(":")[1]);
            const v = value as any;
            if (v?.tC != null || v?.tF != null) {
              sensors.push({ id: 200 + sId, type: "temperature", label: `DHT Temp ${sId}`, tC: v.tC ?? null, tF: v.tF ?? null, rh: null });
            }
            if (v?.rh != null) {
              sensors.push({ id: 300 + sId, type: "humidity", label: `DHT Humidity ${sId}`, tC: null, tF: null, rh: v.rh });
            }
          }
        }
        const result = {
          online: true,
          apower: switchData.apower ?? 0,
          voltage: switchData.voltage ?? 0,
          current: switchData.current ?? 0,
          deviceTempC: switchData.temperature?.tC ?? null,
          relayOn: switchData.output ?? false,
          sensors,
        };
        setTestResult(result);
        setTestedIp(gatewayIp);
        toast({ title: "✓ Shelly Connected", description: `${result.voltage}V · ${result.apower}W${sensors.length > 0 ? ` · ${sensors.length} sensor${sensors.length > 1 ? 's' : ''}` : ''}` });
      } else {
        setTestResult({ online: false });
        toast({ title: "Connection Failed", description: "Could not reach device at that IP", variant: "destructive" });
      }
    } catch {
      setTestResult({ online: false });
      toast({ title: "Connection Failed", description: "Could not reach device. Check the IP and make sure you're on the same WiFi.", variant: "destructive" });
    }
    setTesting(false);
  };

  const addGatewayMutation = useMutation({
    mutationFn: async () => {
      const sensorMapping: Record<string, string> = {};
      if (testResult?.sensors) {
        testResult.sensors.forEach((s: any) => {
          if (s.type === "temperature") sensorMapping[`temperature${s.id}`] = s.label || `Temp Sensor ${s.id}`;
          if (s.type === "humidity") sensorMapping[`humidity${s.id}`] = s.label || `Humidity ${s.id}`;
        });
      }
      const res = await apiRequest("POST", "/api/shelly/devices", {
        name: gatewayName || "Comfort Monitor",
        deviceIp: gatewayIp,
        customerId: params.id,
        authUser: gatewayAuth.user || undefined,
        authPass: gatewayAuth.pass || undefined,
        sensorMapping,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
      toast({ title: "Gateway Added" });
      setAddGatewayOpen(false);
      setGatewayIp("");
      setTestedIp("");
      setGatewayName("");
      setGatewayAuth({ user: "", pass: "" });
      setTestResult(null);
    },
  });

  const deleteGatewayMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/shelly/devices/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
      toast({ title: "Gateway Removed" });
    },
  });

  const renameGatewayMutation = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      await apiRequest("PATCH", `/api/shelly/devices/${id}`, { name });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
      setRenamingDeviceId(null);
      setRenameValue("");
      toast({ title: "Gateway Renamed" });
    },
  });

  const pollGatewayMutation = useMutation({
    mutationFn: async (id: string) => {
      setPollingDeviceId(id);
      const res = await apiRequest("POST", `/api/shelly/devices/${id}/poll`);
      return res.json();
    },
    onSuccess: () => {
      setPollingDeviceId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
      toast({ title: "Device Polled" });
    },
    onError: () => {
      setPollingDeviceId(null);
    },
  });

  const customerReports = allReports?.filter(r =>
    (r as any).customerId === params.id || sessions?.some(s => s.id === r.sessionId)
  ) || [];

  const [masterDialogOpen, setMasterDialogOpen] = useState(false);
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([]);

  const masterReportMutation = useMutation({
    mutationFn: async (reportIds: string[]) => {
      const res = await apiRequest("POST", `/api/customers/${params.id}/master-report`, { reportIds });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reports"] });
      setMasterDialogOpen(false);
      setSelectedReportIds([]);
      toast({ title: "Master Report Created", description: "Combined report has been generated." });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  

  if (isLoading) {
    return (
      <div className="p-4 max-w-4xl mx-auto space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="p-4 text-center">
        <p className="text-muted-foreground">Customer not found</p>
        <Button variant="link" onClick={goBack}>Back to Customers</Button>
      </div>
    );
  }

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={goBack} data-testid="button-back-customers">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <h1 className="text-xl font-bold flex-1" data-testid="text-customer-name">{customer.name}</h1>
        {!editing ? (
          <Button variant="outline" size="sm" onClick={() => { setEditing(true); setEditData(customer); }} data-testid="button-edit-customer">
            <Edit className="w-4 h-4 mr-1" /> Edit
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button size="sm" onClick={() => updateMutation.mutate(editData)} disabled={updateMutation.isPending} data-testid="button-save-customer-edit">
              <Save className="w-4 h-4 mr-1" /> Save
            </Button>
            <Button variant="outline" size="sm" onClick={() => setEditing(false)} data-testid="button-cancel-edit">Cancel</Button>
          </div>
        )}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Customer Information</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {editing ? (
            <div className="space-y-3">
              <div>
                <label className="text-xs text-muted-foreground">Name</label>
                <Input value={editData.name || ""} onChange={e => setEditData({ ...editData, name: e.target.value })} data-testid="input-edit-name" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Address</label>
                <Input value={editData.address || ""} onChange={e => setEditData({ ...editData, address: e.target.value })} data-testid="input-edit-address" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground">Phone</label>
                  <Input value={editData.phone || ""} onChange={e => setEditData({ ...editData, phone: e.target.value })} data-testid="input-edit-phone" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Email</label>
                  <Input value={editData.email || ""} onChange={e => setEditData({ ...editData, email: e.target.value })} data-testid="input-edit-email" />
                </div>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Notes</label>
                <Textarea value={editData.notes || ""} onChange={e => setEditData({ ...editData, notes: e.target.value })} rows={2} data-testid="input-edit-notes" />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {customer.address && (
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-muted-foreground mt-0.5" />
                  <span className="text-sm" data-testid="text-customer-address">{customer.address}</span>
                </div>
              )}
              {customer.phone && (
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-muted-foreground" />
                  <a href={`tel:${customer.phone}`} className="text-sm text-primary hover:underline" data-testid="text-customer-phone">{customer.phone}</a>
                </div>
              )}
              {customer.email && (
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-muted-foreground" />
                  <a href={`mailto:${customer.email}`} className="text-sm text-primary hover:underline" data-testid="text-customer-email">{customer.email}</a>
                </div>
              )}
              {customer.notes && (
                <p className="text-sm text-muted-foreground italic" data-testid="text-customer-notes">{customer.notes}</p>
              )}
              {!customer.address && !customer.phone && !customer.email && (
                <p className="text-sm text-muted-foreground">No contact information added yet.</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {customer.address && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2"><MapPin className="w-4 h-4" /> Location</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg overflow-hidden" data-testid="customer-map">
              <img
                src={`/api/static-map?address=${encodeURIComponent(customer.address)}`}
                alt="Customer location map"
                className="w-full h-[200px] object-cover"
              />
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-2"><Wrench className="w-4 h-4" /> Equipment ({equipmentList?.length || 0})</CardTitle>
            <Dialog open={addEquipOpen} onOpenChange={setAddEquipOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm" data-testid="button-add-equipment">
                  <Plus className="w-3 h-3 mr-1" /> Add
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Add Equipment</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-muted-foreground">Unit Type</label>
                    <select
                      className="w-full border rounded-md px-3 py-2 text-sm"
                      value={newEquip.unitType}
                      onChange={e => setNewEquip({ ...newEquip, unitType: e.target.value })}
                      data-testid="select-equip-type"
                    >
                      <option value="outdoor">Outdoor Unit</option>
                      <option value="indoor">Indoor Unit</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Manufacturer</label>
                    <Input value={newEquip.make} onChange={e => setNewEquip({ ...newEquip, make: e.target.value })} placeholder="e.g. Trane, Carrier" data-testid="input-equip-make" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Model</label>
                    <Input value={newEquip.model} onChange={e => setNewEquip({ ...newEquip, model: e.target.value })} placeholder="Model number" data-testid="input-equip-model" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Serial</label>
                    <Input value={newEquip.serial} onChange={e => setNewEquip({ ...newEquip, serial: e.target.value })} placeholder="Serial number" data-testid="input-equip-serial" />
                  </div>
                  <Button className="w-full" onClick={() => addEquipMutation.mutate(newEquip)} disabled={addEquipMutation.isPending} data-testid="button-save-equipment">
                    {addEquipMutation.isPending ? "Adding..." : "Add Equipment"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </CardHeader>
        <CardContent>
          {(!equipmentList || equipmentList.length === 0) ? (
            <p className="text-sm text-muted-foreground text-center py-4" data-testid="text-no-equipment">
              No equipment registered. Equipment is automatically added when you complete a session with scanned nameplates.
            </p>
          ) : (
            <div className="space-y-3">
              {equipmentList.map(eq => {
                const specs = (eq.specs || {}) as any;
                return (
                  <div key={eq.id} className="border rounded-lg p-3 space-y-2" data-testid={`card-equipment-${eq.id}`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px]">{eq.unitType === "indoor" ? "Indoor" : "Outdoor"}</Badge>
                        <span className="font-semibold text-sm">{eq.make || "Unknown"}</span>
                      </div>
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive" onClick={() => deleteEquipMutation.mutate(eq.id)} data-testid={`button-delete-equip-${eq.id}`}>
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-xs">
                      {eq.model && <div><span className="text-muted-foreground">Model:</span> {eq.model}</div>}
                      {eq.serial && <div><span className="text-muted-foreground">Serial:</span> {eq.serial}</div>}
                      {specs.refrigerantType && <div><span className="text-muted-foreground">Refrigerant:</span> {specs.refrigerantType}</div>}
                      {specs.tonnage && <div><span className="text-muted-foreground">Tonnage:</span> {specs.tonnage}</div>}
                      {specs.voltage && <div><span className="text-muted-foreground">Voltage:</span> {specs.voltage}</div>}
                      {specs.seerRating && <div><span className="text-muted-foreground">SEER:</span> {specs.seerRating}</div>}
                      {specs.rla && <div><span className="text-muted-foreground">RLA:</span> {specs.rla}</div>}
                      {specs.lra && <div><span className="text-muted-foreground">LRA:</span> {specs.lra}</div>}
                      {specs.yearManufactured && <div><span className="text-muted-foreground">Year:</span> {specs.yearManufactured}</div>}
                      {specs.minCircuitAmpacity && <div><span className="text-muted-foreground">MCA:</span> {specs.minCircuitAmpacity}</div>}
                      {specs.maxFuseSize && <div><span className="text-muted-foreground">Max Fuse:</span> {specs.maxFuseSize}</div>}
                    </div>
                    <WarrantyBadge equipId={eq.id} />
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-2"><Radio className="w-4 h-4" /> Comfort Monitors ({shellyDevicesList?.length || 0})</CardTitle>
            <Dialog open={addGatewayOpen} onOpenChange={(open) => { setAddGatewayOpen(open); if (!open) resetSetup(); }}>
              <DialogTrigger asChild>
                <Button size="sm" variant="outline" className="h-7 text-xs" data-testid="button-add-gateway">
                  <Plus className="w-3 h-3 mr-1" /> Add Monitor
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>
                    {setupStep === "choose" && "Add Comfort Monitor"}
                    {setupStep.startsWith("new-") && "New Shelly Setup"}
                    {setupStep === "existing-scan" && "Find Existing Shelly"}
                    {setupStep === "manual" && "Manual Setup"}
                    {setupStep === "arduino-setup" && "Arduino Sensor Hub"}
                  </DialogTitle>
                </DialogHeader>

                {setupStep === "choose" && (
                  <div className="space-y-3">
                    <button
                      className="w-full text-left border rounded-lg p-4 hover:bg-accent transition-colors cursor-pointer"
                      onClick={() => setSetupStep("new-power")}
                      data-testid="button-setup-new"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                          <Plus className="w-5 h-5 text-primary" />
                        </div>
                        <div>
                          <div className="font-medium text-sm">Brand New Shelly</div>
                          <div className="text-xs text-muted-foreground">Set up a fresh Shelly Plus 1PM from scratch</div>
                        </div>
                      </div>
                    </button>
                    <button
                      className="w-full text-left border rounded-lg p-4 hover:bg-accent transition-colors cursor-pointer"
                      onClick={() => { setSetupStep("existing-scan"); startLocalScan(); }}
                      data-testid="button-setup-existing"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-emerald-500/10 flex items-center justify-center">
                          <Wifi className="w-5 h-5 text-emerald-500" />
                        </div>
                        <div>
                          <div className="font-medium text-sm">Already on WiFi</div>
                          <div className="text-xs text-muted-foreground">Scan network to find an existing Shelly</div>
                        </div>
                      </div>
                    </button>
                    <button
                      className="w-full text-left border rounded-lg p-4 hover:bg-accent transition-colors cursor-pointer"
                      onClick={() => setSetupStep("manual")}
                      data-testid="button-setup-manual"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
                          <Search className="w-5 h-5 text-muted-foreground" />
                        </div>
                        <div>
                          <div className="font-medium text-sm">Enter IP Manually</div>
                          <div className="text-xs text-muted-foreground">I already know the device IP address</div>
                        </div>
                      </div>
                    </button>
                    <button
                      className="w-full text-left border rounded-lg p-4 hover:bg-accent transition-colors cursor-pointer"
                      onClick={() => setSetupStep("arduino-setup")}
                      data-testid="button-setup-arduino"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-violet-500/10 flex items-center justify-center">
                          <Cpu className="w-5 h-5 text-violet-500" />
                        </div>
                        <div>
                          <div className="font-medium text-sm">Arduino Sensor Hub</div>
                          <div className="text-xs text-muted-foreground">UNO R4 WiFi with CT clamp, DS18B20, DHT22, pressure</div>
                        </div>
                      </div>
                    </button>
                  </div>
                )}

                {setupStep === "new-power" && (
                  <div className="space-y-4">
                    <div className="bg-blue-500/5 border border-blue-500/20 rounded-lg p-4 space-y-2">
                      <div className="flex items-center gap-2">
                        <Badge className="bg-blue-500 text-white">Step 1</Badge>
                        <span className="font-medium text-sm">Power On the Shelly</span>
                      </div>
                      <ol className="text-xs text-muted-foreground space-y-1 ml-6 list-decimal">
                        <li>Wire the Shelly Plus 1PM into the equipment circuit</li>
                        <li>Apply power — the LED will start blinking</li>
                        <li>Wait 15-20 seconds for it to boot up</li>
                        <li>It will create a WiFi hotspot named <strong>ShellyPlus1PM-XXXX</strong></li>
                      </ol>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" className="flex-1" onClick={() => setSetupStep("choose")} data-testid="button-back">Back</Button>
                      <Button className="flex-1" onClick={() => setSetupStep("new-connect")} data-testid="button-next-connect">
                        It's Powered On
                      </Button>
                    </div>
                  </div>
                )}

                {setupStep === "new-connect" && (
                  <div className="space-y-4">
                    <div className="bg-blue-500/5 border border-blue-500/20 rounded-lg p-4 space-y-2">
                      <div className="flex items-center gap-2">
                        <Badge className="bg-blue-500 text-white">Step 2</Badge>
                        <span className="font-medium text-sm">Connect to Shelly Hotspot</span>
                      </div>
                      <ol className="text-xs text-muted-foreground space-y-1 ml-6 list-decimal">
                        <li>Go to your phone's <strong>Settings → WiFi</strong></li>
                        <li>Find and connect to <strong>ShellyPlus1PM-XXXX</strong></li>
                        <li>No password needed — it's an open network</li>
                        <li>Come back here once connected</li>
                      </ol>
                    </div>
                    {shellyDetected && shellyInfo && (
                      <div className="border border-emerald-500/30 bg-emerald-500/5 rounded-lg p-3">
                        <div className="flex items-center gap-2 text-sm font-medium text-emerald-600">
                          <Wifi className="w-4 h-4" />
                          Shelly Detected!
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          {shellyInfo.app || shellyInfo.type || "Shelly"} · MAC: {shellyInfo.mac || "—"}
                        </div>
                      </div>
                    )}
                    <div className="flex gap-2">
                      <Button variant="outline" className="flex-1" onClick={() => setSetupStep("new-power")} data-testid="button-back">Back</Button>
                      <Button
                        className="flex-1"
                        disabled={testing}
                        onClick={async () => {
                          setTesting(true);
                          try {
                            const found = await checkShellyHotspot();
                            if (found) {
                              setSetupStep("new-wifi");
                            } else {
                              toast({ title: "Shelly Not Found", description: "Make sure you're connected to the ShellyPlus1PM WiFi hotspot, then try again. If iOS asked about local network access, tap Allow and retry.", variant: "destructive" });
                            }
                          } finally {
                            setTesting(false);
                          }
                        }}
                        data-testid="button-check-hotspot"
                      >
                        {testing ? <><Loader2 className="w-4 h-4 animate-spin mr-1" />Checking...</> : "I'm Connected — Check"}
                      </Button>
                    </div>
                  </div>
                )}

                {setupStep === "new-wifi" && (
                  <div className="space-y-4">
                    <div className="bg-blue-500/5 border border-blue-500/20 rounded-lg p-4 space-y-2">
                      <div className="flex items-center gap-2">
                        <Badge className="bg-blue-500 text-white">Step 3</Badge>
                        <span className="font-medium text-sm">Enter Customer's WiFi</span>
                      </div>
                      <p className="text-xs text-muted-foreground">Enter the WiFi network the Shelly should connect to at this location.</p>
                    </div>
                    {configError && (
                      <div className="border border-red-500/30 bg-red-500/5 rounded-lg p-3 text-xs text-red-600">{configError}</div>
                    )}
                    <div>
                      <label className="text-xs font-medium">WiFi Network Name (SSID)</label>
                      <Input
                        placeholder="CustomerWiFi"
                        value={customerWifiSsid}
                        onChange={(e) => setCustomerWifiSsid(e.target.value)}
                        className="mt-1"
                        data-testid="input-wifi-ssid"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium">WiFi Password</label>
                      <Input
                        type="password"
                        placeholder="password"
                        value={customerWifiPass}
                        onChange={(e) => setCustomerWifiPass(e.target.value)}
                        className="mt-1"
                        data-testid="input-wifi-pass"
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" className="flex-1" onClick={() => setSetupStep("new-connect")} data-testid="button-back">Back</Button>
                      <Button
                        className="flex-1"
                        disabled={!customerWifiSsid}
                        onClick={() => configureShellyWifi()}
                        data-testid="button-send-wifi"
                      >
                        Send WiFi Config
                      </Button>
                    </div>
                  </div>
                )}

                {setupStep === "new-configuring" && (
                  <div className="space-y-4 py-8 text-center">
                    <Loader2 className="w-10 h-10 animate-spin mx-auto text-primary" />
                    <div>
                      <p className="font-medium">Configuring Shelly...</p>
                      <p className="text-xs text-muted-foreground mt-1">Sending WiFi settings and rebooting the device</p>
                    </div>
                  </div>
                )}

                {setupStep === "new-reconnect" && (
                  <div className="space-y-4">
                    <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-4 space-y-2">
                      <div className="flex items-center gap-2">
                        <Badge className="bg-emerald-500 text-white">Step 4</Badge>
                        <span className="font-medium text-sm">Reconnect to Customer WiFi</span>
                      </div>
                      <ol className="text-xs text-muted-foreground space-y-1 ml-6 list-decimal">
                        <li>The Shelly is now rebooting and joining <strong>{customerWifiSsid}</strong></li>
                        <li>Go to <strong>Settings → WiFi</strong> on your phone</li>
                        <li>Connect to <strong>{customerWifiSsid}</strong></li>
                        <li>Come back here and tap "Scan for Shelly"</li>
                      </ol>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" className="flex-1" onClick={() => setSetupStep("new-wifi")} data-testid="button-back">Back</Button>
                      <Button
                        className="flex-1"
                        onClick={() => {
                          setSetupStep("existing-scan");
                          startLocalScan();
                        }}
                        data-testid="button-scan-after-config"
                      >
                        <Wifi className="w-4 h-4 mr-2" />
                        Scan for Shelly
                      </Button>
                    </div>
                  </div>
                )}

                {setupStep === "existing-scan" && (
                  <div className="space-y-3">
                    <div className="flex gap-2">
                      <Input
                        placeholder="Subnet (auto or e.g. 192.168.1)"
                        value={scanSubnet}
                        onChange={(e) => setScanSubnet(e.target.value)}
                        data-testid="input-scan-subnet"
                        className="text-xs"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startLocalScan()}
                        disabled={scanning}
                        data-testid="button-scan-network"
                      >
                        {scanning ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Wifi className="w-3 h-3 mr-1" />}
                        {scanning ? "Scanning..." : "Rescan"}
                      </Button>
                    </div>
                    {scanning && (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Scanning your network... devices appear as they're found
                      </div>
                    )}
                    {!scanning && scanResults.length === 0 && (
                      <div className="text-center py-6 space-y-2">
                        <WifiOff className="w-8 h-8 mx-auto text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">No Shelly devices found</p>
                        <p className="text-xs text-muted-foreground">Make sure your phone is on the same WiFi as the Shelly</p>
                      </div>
                    )}
                    {scanResults.length > 0 && (
                      <div className="space-y-1">
                        {scanResults.map((device) => (
                          <button
                            key={device.ip}
                            className="w-full text-left border rounded-md p-2 hover:bg-accent transition-colors cursor-pointer"
                            onClick={() => {
                              setGatewayIp(device.ip);
                              setGatewayName(device.name !== `Shelly @ ${device.ip}` ? device.name : "");
                              setTestResult(null);
                              setSetupStep("manual");
                              toast({ title: `Selected ${device.ip}` });
                            }}
                            data-testid={`scan-result-${device.ip}`}
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Wifi className="w-3 h-3 text-emerald-500" />
                                <span className="text-xs font-medium">{device.ip}</span>
                                <Badge variant="outline" className="text-[10px]">{device.deviceType}</Badge>
                              </div>
                              {device.sensorCount > 0 && (
                                <Badge variant="secondary" className="text-[10px]">{device.sensorCount} sensors</Badge>
                              )}
                            </div>
                            <p className="text-[10px] text-muted-foreground mt-0.5">{device.name}{device.mac ? ` · ${device.mac}` : ""}</p>
                          </button>
                        ))}
                      </div>
                    )}
                    <Button variant="outline" className="w-full" onClick={() => setSetupStep("choose")} data-testid="button-back">Back</Button>
                  </div>
                )}

                {setupStep === "manual" && (
                  <div className="space-y-3">
                    <div>
                      <label className="text-xs font-medium">Device IP Address</label>
                      <div className="flex gap-2 mt-1">
                        <Input
                          placeholder="192.168.1.100"
                          value={gatewayIp}
                          onChange={(e) => { setGatewayIp(e.target.value); setTestResult(null); }}
                          data-testid="input-gateway-ip"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => testGatewayLocal()}
                          disabled={!gatewayIp || testing}
                          data-testid="button-test-gateway"
                        >
                          {testing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3 mr-1" />}
                          {testing ? "Testing..." : "Test"}
                        </Button>
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-medium">Install Location</label>
                      <Input
                        placeholder="Attic, Garage, Hallway, Basement, Crawl Space..."
                        value={gatewayName}
                        onChange={(e) => setGatewayName(e.target.value)}
                        className="mt-1"
                        data-testid="input-gateway-name"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-medium">Auth User (if set)</label>
                        <Input
                          placeholder="admin"
                          value={gatewayAuth.user}
                          onChange={(e) => setGatewayAuth({ ...gatewayAuth, user: e.target.value })}
                          className="mt-1"
                          data-testid="input-gateway-auth-user"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium">Auth Password</label>
                        <Input
                          type="password"
                          placeholder="password"
                          value={gatewayAuth.pass}
                          onChange={(e) => setGatewayAuth({ ...gatewayAuth, pass: e.target.value })}
                          className="mt-1"
                          data-testid="input-gateway-auth-pass"
                        />
                      </div>
                    </div>

                    {testResult && (
                      <div className={`rounded-lg border p-3 text-xs space-y-2 ${testResult.online ? "border-emerald-500/30 bg-emerald-500/5" : "border-red-500/30 bg-red-500/5"}`} data-testid="gateway-test-result">
                        <div className="flex items-center gap-2 font-medium">
                          {testResult.online ? <Wifi className="w-4 h-4 text-emerald-500" /> : <WifiOff className="w-4 h-4 text-red-500" />}
                          {testResult.online ? "Device Online" : "Device Offline"}
                        </div>
                        {testResult.online && (
                          <>
                            <div className="grid grid-cols-2 gap-2 text-muted-foreground">
                              <div className="flex items-center gap-1"><Zap className="w-3 h-3" /> Power: {testResult.apower ?? 0}W</div>
                              <div className="flex items-center gap-1"><Zap className="w-3 h-3" /> Voltage: {testResult.voltage ?? 0}V</div>
                              <div className="flex items-center gap-1"><Zap className="w-3 h-3" /> Current: {(testResult.current ?? 0).toFixed(2)}A</div>
                              <div className="flex items-center gap-1"><Thermometer className="w-3 h-3" /> Device: {testResult.deviceTempC ?? "—"}°C</div>
                            </div>
                            {testResult.sensors && testResult.sensors.length > 0 && (
                              <div>
                                <div className="font-medium mt-1">Add-On Sensors ({testResult.sensors.length}):</div>
                                {testResult.sensors.map((s: any, i: number) => (
                                  <div key={i} className="flex items-center gap-2 text-muted-foreground mt-0.5">
                                    <Thermometer className="w-3 h-3" />
                                    {s.type === "temperature" ? `${s.tF?.toFixed(1) ?? "—"}°F (${s.tC?.toFixed(1) ?? "—"}°C)` : `RH: ${s.rh ?? "—"}%`}
                                    <span className="opacity-60">ID: {s.id}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    <div className="flex gap-2">
                      <Button variant="outline" className="flex-1" onClick={() => setSetupStep("choose")} data-testid="button-back">Back</Button>
                      <Button
                        className="flex-1"
                        onClick={() => addGatewayMutation.mutate()}
                        disabled={!gatewayIp || !testResult?.online || testedIp !== gatewayIp || addGatewayMutation.isPending}
                        data-testid="button-save-gateway"
                      >
                        {addGatewayMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
                        {!testResult?.online || testedIp !== gatewayIp ? "Test Device First" : "Add Monitor"}
                      </Button>
                    </div>
                  </div>
                )}

                {setupStep === "arduino-setup" && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        className="text-left border rounded-lg p-3 hover:bg-accent transition-colors cursor-pointer"
                        onClick={() => setSetupStep("arduino-direct")}
                        data-testid="button-arduino-direct"
                      >
                        <div className="flex items-center gap-2">
                          <Wifi className="w-4 h-4 text-blue-500" />
                          <div>
                            <div className="font-medium text-xs">Direct WiFi</div>
                            <div className="text-[10px] text-muted-foreground">Arduino POSTs data to server</div>
                          </div>
                        </div>
                      </button>
                      <button
                        className="text-left border rounded-lg p-3 hover:bg-accent transition-colors cursor-pointer"
                        onClick={() => setSetupStep("arduino-ble")}
                        data-testid="button-arduino-ble"
                      >
                        <div className="flex items-center gap-2">
                          <Bluetooth className="w-4 h-4 text-cyan-500" />
                          <div>
                            <div className="font-medium text-xs">BLE Setup</div>
                            <div className="text-[10px] text-muted-foreground">Configure WiFi via Bluetooth on site</div>
                          </div>
                        </div>
                      </button>
                      <button
                        className="text-left border rounded-lg p-3 hover:bg-accent transition-colors cursor-pointer"
                        onClick={() => setSetupStep("arduino-cloud")}
                        data-testid="button-arduino-cloud"
                      >
                        <div className="flex items-center gap-2">
                          <Cloud className="w-4 h-4 text-violet-500" />
                          <div>
                            <div className="font-medium text-xs">Arduino Cloud</div>
                            <div className="text-[10px] text-muted-foreground">Link an Arduino IoT Cloud Thing</div>
                          </div>
                        </div>
                      </button>
                    </div>
                    <Button variant="outline" className="w-full" onClick={() => setSetupStep("choose")} data-testid="button-back-arduino-choose">Back</Button>
                  </div>
                )}

                {setupStep === "arduino-direct" && (
                  <div className="space-y-3">
                    <div className="bg-violet-500/5 border border-violet-500/20 rounded-lg p-3 space-y-2">
                      <div className="text-xs font-medium text-violet-600">Arduino UNO R4 WiFi — Direct Mode</div>
                      <ol className="text-xs text-muted-foreground space-y-1 ml-4 list-decimal">
                        <li>Flash <span className="font-mono text-[10px]">hvac_sensor_hub.ino</span> to your Arduino</li>
                        <li>Update <span className="font-mono text-[10px]">config.h</span> with WiFi credentials</li>
                        <li>Enter the Arduino's IP (check Serial Monitor)</li>
                      </ol>
                    </div>
                    <div>
                      <label className="text-xs font-medium">Arduino IP Address</label>
                      <Input
                        placeholder="10.0.0.50"
                        value={gatewayIp}
                        onChange={(e) => { setGatewayIp(e.target.value); setTestResult(null); }}
                        className="mt-1"
                        data-testid="input-arduino-ip"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium">Install Location</label>
                      <Input
                        placeholder="Condenser, Air Handler, Attic..."
                        value={gatewayName}
                        onChange={(e) => setGatewayName(e.target.value)}
                        className="mt-1"
                        data-testid="input-arduino-name"
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" className="flex-1" onClick={() => setSetupStep("arduino-setup")} data-testid="button-back-arduino-direct">Back</Button>
                      <Button
                        className="flex-1"
                        disabled={!gatewayIp || !gatewayName || addGatewayMutation.isPending}
                        onClick={async () => {
                          try {
                            const resp = await apiRequest("POST", "/api/shelly/devices", {
                              name: gatewayName,
                              deviceIp: gatewayIp,
                              deviceType: "arduino_r4",
                              customerId: params.id,
                            });
                            const device = await resp.json();
                            queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
                            setAddGatewayOpen(false);
                            resetSetup();
                            toast({
                              title: "Arduino added!",
                              description: `Device ID: ${device.id} — update config.h with this ID`,
                            });
                          } catch (err: any) {
                            toast({ title: "Failed to add Arduino", description: err.message, variant: "destructive" });
                          }
                        }}
                        data-testid="button-add-arduino"
                      >
                        {addGatewayMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Cpu className="w-4 h-4 mr-2" />}
                        Add Arduino
                      </Button>
                    </div>
                  </div>
                )}

                {setupStep === "arduino-ble" && (
                  <ArduinoBleSetup
                    customerId={params.id!}
                    onDone={() => {
                      queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
                      setAddGatewayOpen(false);
                      resetSetup();
                    }}
                    onBack={() => setSetupStep("arduino-setup")}
                  />
                )}

                {setupStep === "arduino-cloud" && (
                  <ArduinoCloudSetup
                    customerId={params.id!}
                    onDone={() => {
                      queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
                      setAddGatewayOpen(false);
                      resetSetup();
                    }}
                    onBack={() => setSetupStep("arduino-setup")}
                  />
                )}

              </DialogContent>
            </Dialog>
          </div>
        </CardHeader>
        <CardContent>
          {(!shellyDevicesList || shellyDevicesList.length === 0) ? (
            <p className="text-sm text-muted-foreground text-center py-4" data-testid="text-no-gateways">No monitors attached. Add a Shelly device to enable live monitoring.</p>
          ) : (
            <div className="space-y-3">
              {shellyDevicesList.map(device => {
                const live = liveMonitorData[device.id];
                const saved = device.lastStatus as any;
                const data = live || saved;
                const isOnline = data?.online === true;
                const lastPoll = data?.lastPollAt ? new Date(data.lastPollAt) : null;
                const isPolling = !live && monitoringActive;
                const isExpanded = expandedDevices[device.id] ?? false;

                const tonnage = equipmentList?.find(eq => eq.nominalTonnage)?.nominalTonnage ?? null;
                const ratedSeer = equipmentList?.find(eq => eq.seerRating)?.seerRating ?? null;
                const livePower = data?.apower ?? null;
                let liveSeer: number | null = null;
                if (tonnage && livePower && livePower > 50) {
                  const btuPerHour = tonnage * 12000;
                  liveSeer = btuPerHour / livePower;
                }

                return (
                  <div key={device.id} className={`border rounded-lg overflow-hidden ${isOnline ? 'border-emerald-500/30' : 'border-red-400/30'}`} data-testid={`card-gateway-${device.id}`}>
                    <div
                      className={`px-3 py-2 cursor-pointer select-none ${isOnline ? 'bg-emerald-500/5' : 'bg-red-500/5'}`}
                      onClick={() => setExpandedDevices(prev => ({ ...prev, [device.id]: !prev[device.id] }))}
                      data-testid={`button-toggle-gateway-${device.id}`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {isPolling ? (
                            <Loader2 className="w-4 h-4 animate-spin text-blue-500 shrink-0" />
                          ) : isOnline && data?._fromServer ? (
                            <div className="relative shrink-0">
                              <Globe className="w-4 h-4 text-emerald-500" />
                              <div className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                            </div>
                          ) : isOnline ? (
                            <div className="relative shrink-0">
                              <Wifi className="w-4 h-4 text-emerald-500" />
                              <div className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                            </div>
                          ) : (
                            <WifiOff className="w-4 h-4 text-red-400 shrink-0" />
                          )}
                          <span className="font-medium text-sm truncate">{device.name}</span>
                          <Badge variant="outline" className="text-[10px] shrink-0">{device.deviceIp}</Badge>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 ml-2">
                          {data && !isExpanded && (
                            <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                              {device.deviceType !== "arduino_r4" && device.deviceType !== "arduino_cloud" && livePower != null && (
                                <span className="flex items-center gap-0.5">
                                  <Zap className="w-3 h-3 text-amber-500" />
                                  {livePower.toFixed(0)}W
                                </span>
                              )}
                              {device.deviceType !== "arduino_r4" && device.deviceType !== "arduino_cloud" && data.voltage != null && (
                                <span>{data.voltage.toFixed(0)}V</span>
                              )}
                              {liveSeer != null && (
                                <span className={`font-semibold flex items-center gap-0.5 ${liveSeer >= (parseFloat(ratedSeer || "0") * 0.8) ? "text-emerald-600" : liveSeer >= (parseFloat(ratedSeer || "0") * 0.6) ? "text-amber-600" : "text-red-500"}`}>
                                  <Gauge className="w-3 h-3" />
                                  {liveSeer.toFixed(1)} EER
                                </span>
                              )}
                              {data.sensors?.length > 0 && (
                                <span>{data.sensors.length} sensors</span>
                              )}
                            </div>
                          )}
                          {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                        </div>
                      </div>
                    </div>
                    {isExpanded && (
                      <>
                    <div className="px-3 py-1.5 flex items-center justify-end gap-1 border-t bg-muted/20">
                      {renamingDeviceId === device.id ? (
                        <form
                          className="flex items-center gap-1 flex-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (renameValue.trim()) {
                              renameGatewayMutation.mutate({ id: device.id, name: renameValue.trim() });
                            }
                          }}
                        >
                          <Input
                            autoFocus
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            placeholder="e.g. Attic AHU, Front Office"
                            className="h-7 text-sm flex-1"
                            data-testid={`input-rename-gateway-${device.id}`}
                          />
                          <Button type="submit" size="icon" variant="ghost" className="h-7 w-7" disabled={renameGatewayMutation.isPending} data-testid={`button-save-rename-${device.id}`}>
                            <Save className="w-3 h-3" />
                          </Button>
                          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={() => { setRenamingDeviceId(null); setRenameValue(""); }} data-testid={`button-cancel-rename-${device.id}`}>
                            <ArrowLeft className="w-3 h-3" />
                          </Button>
                        </form>
                      ) : (
                        <>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            onClick={(e) => { e.stopPropagation(); setRenamingDeviceId(device.id); setRenameValue(device.name); }}
                            data-testid={`button-rename-gateway-${device.id}`}
                          >
                            <Edit className="w-3 h-3" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={(e) => { e.stopPropagation(); pollDeviceLocally(device); }}
                            data-testid={`button-poll-gateway-${device.id}`}
                          >
                            <Radio className="w-3 h-3" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-red-500 hover:text-red-600"
                            onClick={(e) => { e.stopPropagation(); deleteGatewayMutation.mutate(device.id); }}
                            data-testid={`button-delete-gateway-${device.id}`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </>
                      )}
                    </div>

                    {liveSeer != null && tonnage && (
                      <div className="px-3 py-2 border-t bg-gradient-to-r from-blue-500/5 to-emerald-500/5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Gauge className="w-4 h-4 text-blue-500" />
                            <div>
                              <div className="text-xs font-semibold">Live Efficiency</div>
                              <div className="text-[10px] text-muted-foreground">{tonnage} ton system{ratedSeer ? ` · Rated ${ratedSeer} SEER` : ""}</div>
                            </div>
                          </div>
                          <div className="text-right">
                            <div className={`text-lg font-bold tabular-nums ${liveSeer >= (parseFloat(ratedSeer || "0") * 0.8) ? "text-emerald-600" : liveSeer >= (parseFloat(ratedSeer || "0") * 0.6) ? "text-amber-600" : "text-red-500"}`}>
                              {liveSeer.toFixed(1)}
                            </div>
                            <div className="text-[10px] text-muted-foreground">EER (live)</div>
                          </div>
                        </div>
                      </div>
                    )}
                    {!liveSeer && livePower != null && livePower <= 50 && tonnage && (
                      <div className="px-3 py-1.5 border-t bg-muted/20 text-[10px] text-muted-foreground flex items-center gap-1.5">
                        <Gauge className="w-3 h-3" />
                        System idle — EER calculated during active runtime ({livePower.toFixed(0)}W)
                      </div>
                    )}
                    {data && (
                      <div className="p-3 space-y-3">
                        {!isOnline && (
                          <div className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 text-[11px]">
                            <WifiOff className="w-3.5 h-3.5 shrink-0" />
                            <span>Showing last known readings — device currently offline</span>
                          </div>
                        )}
                        {device.deviceType !== "arduino_r4" && device.deviceType !== "arduino_cloud" && (
                        <>
                        <div className="flex items-center justify-between bg-muted/30 rounded-lg p-3 border" data-testid={`relay-toggle-${device.id}`}>
                          <div className="flex items-center gap-2">
                            <div className={`w-2.5 h-2.5 rounded-full ${data.relayOn ? 'bg-emerald-500 animate-pulse' : 'bg-gray-300'}`} />
                            <div>
                              <div className="text-sm font-semibold">{data.relayOn ? "Relay is ON" : "Relay is OFF"}</div>
                              <div className="text-[10px] text-muted-foreground">Switch output control</div>
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant={data.relayOn ? "destructive" : "default"}
                            className="min-w-[80px]"
                            disabled={relayToggling[device.id]}
                            onClick={() => toggleRelay(device, !data.relayOn)}
                            data-testid={`button-relay-${device.id}`}
                          >
                            {relayToggling[device.id] ? <Loader2 className="w-4 h-4 animate-spin" /> : data.relayOn ? "Turn Off" : "Turn On"}
                          </Button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="bg-muted/50 rounded-lg p-2.5 text-center" data-testid={`stat-power-${device.id}`}>
                            <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Power</div>
                            <div className="text-lg font-bold text-foreground">{data.apower ?? 0}<span className="text-xs font-normal text-muted-foreground ml-0.5">W</span></div>
                          </div>
                          <div className="bg-muted/50 rounded-lg p-2.5 text-center" data-testid={`stat-voltage-${device.id}`}>
                            <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Voltage</div>
                            <div className="text-lg font-bold text-foreground">{(data.voltage ?? 0).toFixed(1)}<span className="text-xs font-normal text-muted-foreground ml-0.5">V</span></div>
                          </div>
                          <div className="bg-muted/50 rounded-lg p-2.5 text-center" data-testid={`stat-current-${device.id}`}>
                            <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Current</div>
                            <div className="text-lg font-bold text-foreground">{(data.current ?? 0).toFixed(2)}<span className="text-xs font-normal text-muted-foreground ml-0.5">A</span></div>
                          </div>
                          <div className="bg-muted/50 rounded-lg p-2.5 text-center" data-testid={`stat-temp-${device.id}`}>
                            <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Device Temp</div>
                            <div className="text-lg font-bold text-foreground">
                              {data.deviceTempF ? `${data.deviceTempF.toFixed(0)}` : data.deviceTempC ? `${((data.deviceTempC * 9/5) + 32).toFixed(0)}` : "—"}
                              <span className="text-xs font-normal text-muted-foreground ml-0.5">°F</span>
                            </div>
                          </div>
                        </div>
                        {data.totalEnergy != null && (
                          <div className="text-xs text-muted-foreground text-center">
                            Total Energy: {(data.totalEnergy / 1000).toFixed(2)} kWh
                          </div>
                        )}
                        </>
                        )}
                        {(device.deviceType === "arduino_r4" || device.deviceType === "arduino_cloud") && data.ctClamp && (
                          <div className="grid grid-cols-2 gap-2">
                            <div className="bg-muted/50 rounded-lg p-2.5 text-center" data-testid={`stat-ct-amps-${device.id}`}>
                              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">CT Amps</div>
                              <div className="text-lg font-bold text-foreground">{(data.ctClamp.amps ?? 0).toFixed(2)}<span className="text-xs font-normal text-muted-foreground ml-0.5">A</span></div>
                            </div>
                            <div className="bg-muted/50 rounded-lg p-2.5 text-center" data-testid={`stat-ct-watts-${device.id}`}>
                              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">CT Watts</div>
                              <div className="text-lg font-bold text-foreground">{(data.ctClamp.watts ?? 0).toFixed(0)}<span className="text-xs font-normal text-muted-foreground ml-0.5">W</span></div>
                            </div>
                          </div>
                        )}
                        {data.sensors && data.sensors.length > 0 && (() => {
                          const dbRoles = (device.sensorRoles as Record<string, string>) || {};
                          const roles = { ...dbRoles, ...(localSensorRoles[device.id] || {}) };
                          const roleColors: Record<string, string> = {
                            supply: "bg-orange-500/10 border-orange-500/30 text-orange-700",
                            return: "bg-blue-500/10 border-blue-500/30 text-blue-700",
                            suction: "bg-purple-500/10 border-purple-500/30 text-purple-700",
                            liquid: "bg-cyan-500/10 border-cyan-500/30 text-cyan-700",
                            humidity: "bg-teal-500/10 border-teal-500/30 text-teal-700",
                            total_static: "bg-amber-500/10 border-amber-500/30 text-amber-700",
                            supply_static: "bg-amber-500/10 border-amber-500/30 text-amber-700",
                            return_static: "bg-indigo-500/10 border-indigo-500/30 text-indigo-700",
                          };
                          const roleLabels: Record<string, string> = {
                            supply: "Supply Air",
                            return: "Return Air",
                            suction: "Suction Line",
                            liquid: "Liquid Line",
                            humidity: "Humidity",
                            total_static: "Total Static",
                            supply_static: "Supply Static",
                            return_static: "Return Static",
                          };

                          const sensorByRole: Record<string, any> = {};
                          data.sensors.forEach((s: any) => {
                            const sensorKey = `${s.type === "temperature" ? "temperature" : "humidity"}:${s.id}`;
                            const role = roles[sensorKey];
                            if (role) sensorByRole[role] = s;
                          });

                          const supplyTemp = sensorByRole.supply?.tF ?? null;
                          const returnTemp = sensorByRole.return?.tF ?? null;
                          const suctionTemp = sensorByRole.suction?.tF ?? null;
                          const liquidTemp = sensorByRole.liquid?.tF ?? null;
                          const deltaT = (supplyTemp != null && returnTemp != null) ? (returnTemp - supplyTemp) : null;

                          const hasRoles = Object.keys(sensorByRole).length > 0;

                          let inferredState: string | null = null;
                          const isArduinoDev = (device.deviceType || "").toLowerCase().includes("arduino");
                          const devPower = isArduinoDev ? ((status as any)?.ctClamp?.watts ?? status?.apower) : status?.apower;
                          if (supplyTemp != null && returnTemp != null) {
                            const cs = returnTemp - supplyTemp;
                            const hs = supplyTemp - returnTemp;
                            const absSplit = Math.abs(supplyTemp - returnTemp);
                            if (absSplit < 3) inferredState = "off_or_fan_only";
                            else if (cs >= 15) inferredState = "cooling";
                            else if (hs >= 15) inferredState = "heating";
                            else if (suctionTemp != null && suctionTemp < (returnTemp - 8) && cs >= 8) inferredState = "cooling";
                            else if (devPower != null && devPower > 200 && absSplit < 15) inferredState = "low_split_running";
                            else inferredState = "off_or_fan_only";
                          }

                          const diagnostics: { label: string; value: string; status: "ok" | "warn" | "critical" | "info"; detail: string }[] = [];
                          if (inferredState === "low_split_running" && supplyTemp != null && returnTemp != null) {
                            const split = Math.abs(supplyTemp - returnTemp);
                            const supplyWarmer = supplyTemp > returnTemp;
                            let lowSplitIssues: string;
                            if (supplyWarmer) {
                              lowSplitIssues = split < 8
                                ? "Compressor may not be running or has failed mechanically. Possible critically low refrigerant charge. Check contactor, capacitor, and compressor windings."
                                : "Low refrigerant charge — verify with gauge readings. Dirty condenser coil reducing system capacity. Compressor not running at full capacity. Blower speed set too high for cooling mode.";
                            } else {
                              lowSplitIssues = split < 8
                                ? "Heat source may not be firing — check igniter/flame sensor. Gas valve not opening — check voltage to gas valve. Defective heat exchanger or heat strips."
                                : "Weak flame or partially clogged burner. Dirty air filter restricting airflow over heat exchanger. Blower running too fast for heating mode. Check gas pressure at manifold.";
                            }
                            diagnostics.push({
                              label: "Low Split Alert",
                              value: `${split.toFixed(1)}°F @ ${devPower?.toFixed(0) ?? "?"}W`,
                              status: "critical",
                              detail: lowSplitIssues,
                            });
                          }
                          if (deltaT != null) {
                            if (inferredState === "cooling") {
                              const cs = deltaT;
                              const csStatus = cs >= 16 && cs <= 22 ? "ok" : cs >= 10 && cs <= 25 ? "warn" : "critical";
                              diagnostics.push({
                                label: "Cooling Split",
                                value: `${cs.toFixed(1)}°F`,
                                status: csStatus,
                                detail: csStatus === "ok" ? "Normal cooling split (16-22°F)" : csStatus === "warn" ? "Slightly outside normal range" : cs < 16 ? "Low split — possible airflow issue, dirty filter, or low charge" : "High split — possible low airflow or restricted duct",
                              });
                            } else if (inferredState === "heating") {
                              const hs = supplyTemp! - returnTemp!;
                              const hsStatus = hs >= 25 && hs <= 60 ? "ok" : hs >= 15 ? "warn" : "critical";
                              diagnostics.push({
                                label: "Heating Split",
                                value: `${hs.toFixed(1)}°F`,
                                status: hsStatus,
                                detail: hsStatus === "ok" ? "Normal heating rise (25-60°F)" : hs < 15 ? "Weak heating output" : "High rise — possible low airflow",
                              });
                            } else {
                              const dtStatus = deltaT >= 14 && deltaT <= 22 ? "ok" : deltaT >= 10 && deltaT <= 25 ? "warn" : "critical";
                              diagnostics.push({
                                label: "Delta-T (Return − Supply)",
                                value: `${deltaT.toFixed(1)}°F`,
                                status: dtStatus,
                                detail: dtStatus === "ok" ? "Normal cooling split (14-22°F)" : dtStatus === "warn" ? "Slightly outside normal range" : deltaT < 14 ? "Low split — possible airflow issue, dirty filter, or low charge" : "High split — possible low airflow or restricted duct",
                              });
                            }
                          }
                          if (supplyTemp != null) {
                            const saStatus = supplyTemp >= 45 && supplyTemp <= 60 ? "ok" : supplyTemp >= 38 && supplyTemp <= 65 ? "warn" : "critical";
                            diagnostics.push({
                              label: "Supply Air Temp",
                              value: `${supplyTemp.toFixed(1)}°F`,
                              status: saStatus,
                              detail: saStatus === "ok" ? "Normal supply air range" : supplyTemp < 45 ? "Very cold — possible freeze-up risk" : "Warm supply — check charge, airflow, compressor",
                            });
                          }
                          if (returnTemp != null) {
                            const raStatus = returnTemp >= 70 && returnTemp <= 80 ? "ok" : returnTemp >= 65 && returnTemp <= 85 ? "warn" : "critical";
                            diagnostics.push({
                              label: "Return Air Temp",
                              value: `${returnTemp.toFixed(1)}°F`,
                              status: raStatus,
                              detail: raStatus === "ok" ? "Normal indoor range" : "Outside typical indoor comfort range",
                            });
                          }
                          if (suctionTemp != null) {
                            const slStatus = suctionTemp >= 35 && suctionTemp <= 65 ? "ok" : suctionTemp < 32 ? "critical" : "warn";
                            diagnostics.push({
                              label: "Suction Line Temp",
                              value: `${suctionTemp.toFixed(1)}°F`,
                              status: slStatus,
                              detail: slStatus === "ok" ? "Normal suction temperature" : suctionTemp < 32 ? "Below freezing — possible freeze-up, low airflow, or TXV issue" : "Elevated — possible low charge or restriction",
                            });
                          }
                          if (liquidTemp != null) {
                            const llStatus = liquidTemp >= 80 && liquidTemp <= 115 ? "ok" : liquidTemp >= 70 && liquidTemp <= 125 ? "warn" : "critical";
                            diagnostics.push({
                              label: "Liquid Line Temp",
                              value: `${liquidTemp.toFixed(1)}°F`,
                              status: llStatus,
                              detail: llStatus === "ok" ? "Normal liquid line range" : liquidTemp > 115 ? "High — possible overcharge, dirty condenser, or high ambient" : "Low — possible undercharge or restriction",
                            });
                          }
                          if (suctionTemp != null && liquidTemp != null) {
                            const approxSubcool = liquidTemp - 90;
                            const approxSuperheat = suctionTemp - 40;
                            if (approxSubcool > -20 && approxSubcool < 40) {
                              diagnostics.push({
                                label: "Est. Subcooling (vs 90°F sat)",
                                value: `${approxSubcool.toFixed(1)}°F`,
                                status: "info",
                                detail: "Estimated using 90°F sat condensing. Use actual pressures for precise value.",
                              });
                            }
                            if (approxSuperheat > -10 && approxSuperheat < 40) {
                              diagnostics.push({
                                label: "Est. Superheat (vs 40°F sat)",
                                value: `${approxSuperheat.toFixed(1)}°F`,
                                status: "info",
                                detail: "Estimated using 40°F sat evaporating. Use actual pressures for precise value.",
                              });
                            }
                          }

                          const statusColors = {
                            ok: "bg-emerald-500/10 border-emerald-500/30 text-emerald-700",
                            warn: "bg-amber-500/10 border-amber-500/30 text-amber-700",
                            critical: "bg-red-500/10 border-red-500/30 text-red-700",
                            info: "bg-blue-500/10 border-blue-500/30 text-blue-700",
                          };
                          const statusIcons = { ok: "✓", warn: "⚠", critical: "✕", info: "ℹ" };

                          const stateLabel: Record<string, string> = {
                            off_or_fan_only: "Off / Fan Only", cooling: "Cooling", heating: "Heating", unknown: "Unknown",
                            low_split_running: "Low Split",
                          };
                          const stateColor: Record<string, string> = {
                            cooling: "bg-blue-500/10 text-blue-600 border-blue-500/30",
                            heating: "bg-orange-500/10 text-orange-600 border-orange-500/30",
                            off_or_fan_only: "bg-muted/50 text-muted-foreground border-muted",
                            low_split_running: "bg-amber-500/10 text-amber-600 border-amber-500/30",
                          };

                          return (
                            <div className="border-t pt-2 space-y-2">
                              <div className="flex items-center gap-1.5 mb-1.5">
                                <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Live Sensor Readings</div>
                                {inferredState && inferredState !== "unknown" && (
                                  <span className={`text-[9px] px-1.5 py-0.5 rounded border font-medium ${stateColor[inferredState] || "bg-muted/50 text-muted-foreground border-muted"}`} data-testid={`badge-state-${device.id}`}>
                                    {stateLabel[inferredState] || inferredState}
                                  </span>
                                )}
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                {data.sensors.map((s: any, i: number) => {
                                  const sensorKey = s.type === "static_pressure" ? `static_pressure:${s.id}` : `${s.type === "temperature" ? "temperature" : "humidity"}:${s.id}`;
                                  const role = roles[sensorKey];
                                  const mergedRoles = { ...roles, ...(localSensorRoles[device.id] || {}) };
                                  const currentRole = mergedRoles[sensorKey] || "";
                                  const colorClass = role ? roleColors[role] || "bg-blue-500/5 border-blue-500/20" : "bg-blue-500/5 border-blue-500/20";
                                  const label = role ? roleLabels[role] || s.label : s.label;
                                  const roleOpts = s.type === "temperature"
                                    ? [{ value: "", label: "Tap to assign role..." }, { value: "supply", label: "Supply Air" }, { value: "return", label: "Return Air" }, { value: "suction", label: "Suction Line" }, { value: "liquid", label: "Liquid Line" }]
                                    : s.type === "static_pressure"
                                      ? [{ value: "", label: "Tap to assign role..." }, { value: "total_static", label: "Total Static" }, { value: "supply_static", label: "Supply Static" }, { value: "return_static", label: "Return Static" }]
                                      : [{ value: "", label: "Tap to assign role..." }, { value: "humidity", label: "Humidity (Return)" }];
                                  const displayValue = s.type === "temperature"
                                    ? `${s.tF?.toFixed(1) ?? "—"}°F`
                                    : s.type === "static_pressure"
                                      ? `${s.inWC != null ? s.inWC.toFixed(3) : "—"} inWC`
                                      : s.type === "pressure"
                                        ? `${s.psi != null ? s.psi.toFixed(1) : "—"} PSI`
                                        : `${s.rh ?? "—"}% RH`;
                                  return (
                                    <div key={i} className={`border rounded-lg p-2 text-center ${colorClass}`}>
                                      <div className="text-[10px] text-muted-foreground">{label}</div>
                                      <div className="text-sm font-bold">
                                        {displayValue}
                                      </div>
                                      <select
                                        className="text-[9px] bg-background/80 border rounded px-1 py-0.5 mt-1 w-full"
                                        value={currentRole}
                                        data-testid={`select-role-${sensorKey}`}
                                        onChange={async (e) => {
                                          const newRoles = { ...mergedRoles };
                                          if (e.target.value) {
                                            newRoles[sensorKey] = e.target.value;
                                          } else {
                                            delete newRoles[sensorKey];
                                          }
                                          setLocalSensorRoles(prev => ({ ...prev, [device.id]: newRoles }));
                                          try {
                                            await apiRequest("PATCH", `/api/shelly/devices/${device.id}`, { sensorRoles: newRoles });
                                            queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
                                            toast({ title: "Role Saved", description: `${sensorKey} → ${e.target.value || "unassigned"}` });
                                          } catch (err: any) {
                                            toast({ title: "Error", description: err.message, variant: "destructive" });
                                          }
                                        }}
                                      >
                                        {roleOpts.map(opt => (
                                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                      </select>
                                    </div>
                                  );
                                })}
                              </div>
                              {hasRoles && diagnostics.length > 0 && (
                                <div className="space-y-1.5 mt-2">
                                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">System Diagnostics</div>
                                  {diagnostics.map((d, i) => (
                                    <div key={i} className={`border rounded-lg p-2 ${statusColors[d.status]}`} data-testid={`diagnostic-${i}`}>
                                      <div className="flex items-center justify-between">
                                        <div className="text-[10px] font-medium">{statusIcons[d.status]} {d.label}</div>
                                        <div className="text-sm font-bold">{d.value}</div>
                                      </div>
                                      <div className="text-[9px] opacity-80 mt-0.5">{d.detail}</div>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {!hasRoles && data.sensors.length > 0 && (
                                <div className="text-[10px] text-amber-600 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2 text-center">
                                  Use the dropdowns above to assign sensor roles
                                </div>
                              )}
                            </div>
                          );
                        })()}
                        {device.deviceType !== "arduino_r4" && device.deviceType !== "arduino_cloud" && (
                        <div className="border-t pt-2">
                          <div className="flex items-center justify-between mb-2">
                            <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium flex items-center gap-1">
                              <Settings className="w-3 h-3" /> Sensor Add-On
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 text-[10px] px-2"
                              onClick={() => checkAddonStatus(device)}
                              disabled={addonLoading[device.id]}
                              data-testid={`button-check-addon-${device.id}`}
                            >
                              {addonLoading[device.id] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Search className="w-3 h-3 mr-1" />}
                              Detect Sensors
                            </Button>
                          </div>
                          {addonStatus[device.id] && (() => {
                            const status = addonStatus[device.id];
                            if (!status.reachable) {
                              return <p className="text-[11px] text-red-500">Cannot reach device — make sure you're on the same network.</p>;
                            }
                            return (
                              <div className="space-y-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <Badge variant="outline" className={`text-[10px] ${status.addonEnabled ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600' : 'bg-amber-500/10 border-amber-500/30 text-amber-600'}`}>
                                    Add-On: {status.addonEnabled ? "Enabled" : "Not Enabled"}
                                  </Badge>
                                  <Badge variant="outline" className={`text-[10px] ${status.sensors.length > 0 ? 'bg-blue-500/10 border-blue-500/30 text-blue-600' : 'bg-muted text-muted-foreground'}`}>
                                    {status.sensors.length} Sensor{status.sensors.length !== 1 ? "s" : ""} Found
                                  </Badge>
                                  {status.source && (
                                    <Badge variant="outline" className="text-[9px] text-muted-foreground">
                                      via {status.source}
                                    </Badge>
                                  )}
                                </div>
                                {status.sensors.length > 0 && (
                                  <div className="space-y-1.5">
                                    <div className="space-y-1.5">
                                      {status.sensors.map((s: any, i: number) => {
                                        const hasError = s.raw?.errors && s.raw.errors.length > 0;
                                        const dbRoles = (device.sensorRoles as Record<string, string>) || {};
                                        const mergedRoles = { ...dbRoles, ...(localSensorRoles[device.id] || {}) };
                                        const currentRole = mergedRoles[s.key] || "";
                                        const roleOptions = s.type === "temperature"
                                          ? [{ value: "", label: "Unassigned" }, { value: "supply", label: "Supply Air" }, { value: "return", label: "Return Air" }, { value: "suction", label: "Suction Line" }, { value: "liquid", label: "Liquid Line" }]
                                          : [{ value: "", label: "Unassigned" }, { value: "humidity", label: "Humidity (Return)" }];
                                        return (
                                          <div key={i} className={`border rounded p-2 ${hasError ? 'bg-red-500/5 border-red-500/20' : 'bg-blue-500/5 border-blue-500/20'}`}>
                                            <div className="flex items-center justify-between gap-2">
                                              <div className="text-left">
                                                <div className="text-[9px] text-muted-foreground">{s.key}</div>
                                                <div className="text-xs font-bold">
                                                  {s.type === "temperature" ? `${s.value?.tF?.toFixed(1) ?? s.value?.tC?.toFixed(1) ?? "—"}°${s.value?.tF ? "F" : "C"}` : `${s.value?.rh ?? "—"}% RH`}
                                                </div>
                                              </div>
                                              <select
                                                className="text-[10px] bg-background border rounded px-1.5 py-1 min-w-[100px]"
                                                value={currentRole}
                                                onChange={async (e) => {
                                                  const newRoles = { ...mergedRoles };
                                                  if (e.target.value) {
                                                    newRoles[s.key] = e.target.value;
                                                  } else {
                                                    delete newRoles[s.key];
                                                  }
                                                  setLocalSensorRoles(prev => ({ ...prev, [device.id]: newRoles }));
                                                  try {
                                                    await apiRequest("PATCH", `/api/shelly/devices/${device.id}`, { sensorRoles: newRoles });
                                                    queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
                                                    toast({ title: "Role Saved", description: `${s.key} → ${e.target.value || "unassigned"}` });
                                                  } catch (err: any) {
                                                    toast({ title: "Error", description: err.message, variant: "destructive" });
                                                  }
                                                }}
                                                data-testid={`select-role-${s.key}`}
                                              >
                                                {roleOptions.map(opt => (
                                                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                ))}
                                              </select>
                                            </div>
                                            {hasError && <div className="text-[8px] text-red-500 mt-0.5">Error: {s.raw.errors.join(", ")}</div>}
                                          </div>
                                        );
                                      })}
                                    </div>
                                    {status.sensors.some((s: any) => s.raw?.errors?.length > 0) && (
                                      <div className="space-y-1.5">
                                        <p className="text-[11px] text-red-500 font-medium">
                                          Sensor read errors — wrong sensor type may be registered. Tap below to remove and re-register correctly.
                                        </p>
                                        <Button
                                          size="sm"
                                          className="w-full h-7 text-xs bg-red-500/10 text-red-600 border border-red-500/30 hover:bg-red-500/20"
                                          variant="outline"
                                          onClick={async () => {
                                            setAddonLoading(prev => ({ ...prev, [device.id]: true }));
                                            try {
                                              toast({ title: "Removing all peripherals...", description: "Clearing sensor registrations." });
                                              try {
                                                const peripherals = await doShellyRpc(device, "SensorAddon.GetPeripherals");
                                                for (const p of (peripherals?.peripherals || [])) {
                                                  try { await doShellyRpc(device, "SensorAddon.RemovePeripheral", { key: p.key }); } catch {}
                                                }
                                              } catch {}
                                              try { await doShellyRpc(device, "Shelly.Reboot"); } catch {}
                                              toast({ title: "Peripherals removed", description: "Rebooting. Use 'Add Peripheral' to re-add sensors." });
                                              await new Promise(r => setTimeout(r, 15000));
                                              await checkAddonStatus(device);
                                              await pollDeviceLocally(device);
                                            } catch (err: any) {
                                              toast({ title: "Error", description: err.message, variant: "destructive" });
                                            } finally {
                                              setAddonLoading(prev => ({ ...prev, [device.id]: false }));
                                            }
                                          }}
                                          disabled={addonLoading[device.id]}
                                          data-testid={`button-remove-rescan-${device.id}`}
                                        >
                                          {addonLoading[device.id] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Trash2 className="w-3 h-3 mr-1" />}
                                          Remove All Peripherals
                                        </Button>
                                      </div>
                                    )}
                                  </div>
                                )}
                                {!status.addonEnabled && (
                                  <Button
                                    size="sm"
                                    className="w-full h-7 text-xs"
                                    onClick={() => enableAddonLocally(device)}
                                    disabled={addonLoading[device.id]}
                                    data-testid={`button-enable-addon-${device.id}`}
                                  >
                                    {addonLoading[device.id] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Power className="w-3 h-3 mr-1" />}
                                    Enable Add-On & Reboot
                                  </Button>
                                )}
                                {status.addonEnabled && status.sensors.length === 0 && (
                                  <p className="text-[11px] text-amber-600">Add-On enabled but no peripherals registered. Tap below to add sensors.</p>
                                )}
                                {status.addonEnabled && (
                                  <div className="space-y-1.5">
                                    {status.scanResult && (
                                      <p className="text-[11px] text-red-500 font-medium">{status.scanResult}</p>
                                    )}
                                    <Button
                                      size="sm"
                                      className="w-full h-7 text-xs"
                                      onClick={() => setPeripheralDialog({ open: true, deviceId: device.id, selectedType: "dht22" })}
                                      disabled={addonLoading[device.id]}
                                      data-testid={`button-add-peripheral-${device.id}`}
                                    >
                                      {addonLoading[device.id] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Plus className="w-3 h-3 mr-1" />}
                                      Add Peripheral
                                    </Button>
                                    <div className="flex gap-1.5">
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="flex-1 h-7 text-xs"
                                        onClick={() => rebootDeviceLocally(device)}
                                        disabled={addonLoading[device.id]}
                                        data-testid={`button-reboot-${device.id}`}
                                      >
                                        {addonLoading[device.id] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <RotateCw className="w-3 h-3 mr-1" />}
                                        Reboot
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="flex-1 h-7 text-xs"
                                        onClick={async () => {
                                          setAddonLoading(prev => ({ ...prev, [device.id]: true }));
                                          try {
                                            const fwRes = await fetch(resolveUrl(`/api/shelly/devices/${device.id}/firmware`));
                                            const fwData = await fwRes.json();
                                            if (fwData.hasUpdate) {
                                              const updateRes = await fetch(resolveUrl(`/api/shelly/devices/${device.id}/firmware/update`), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stage: "stable" }) });
                                              const updateData = await updateRes.json();
                                              toast({ title: "⬆ Firmware Updating", description: updateData.message || `Updating to ${fwData.stableUpdate}` });
                                            } else {
                                              toast({ title: "✓ Firmware Up to Date", description: fwData.currentVersion ? `Running: ${fwData.currentVersion}` : "No updates available" });
                                            }
                                          } catch (err: any) {
                                            toast({ title: "Firmware check failed", description: err.message, variant: "destructive" });
                                          } finally {
                                            setAddonLoading(prev => ({ ...prev, [device.id]: false }));
                                          }
                                        }}
                                        disabled={addonLoading[device.id]}
                                        data-testid={`button-firmware-${device.id}`}
                                      >
                                        {addonLoading[device.id] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Download className="w-3 h-3 mr-1" />}
                                        Update FW
                                      </Button>
                                    </div>
                                  </div>
                                )}
                                {status.scanLog && (
                                  <details className="mt-2" open>
                                    <summary className="text-[10px] text-blue-600 cursor-pointer font-medium">Scan Log (tap to expand)</summary>
                                    <pre className="mt-1 bg-blue-500/5 border border-blue-500/20 rounded p-2 text-[8px] font-mono break-all max-h-48 overflow-y-auto whitespace-pre-wrap">{status.scanLog}</pre>
                                  </details>
                                )}
                                {status.rawKeys && (
                                  <details className="mt-2">
                                    <summary className="text-[10px] text-muted-foreground cursor-pointer">Raw Device Data (tap to expand)</summary>
                                    <div className="mt-1 space-y-1">
                                      <div className="bg-muted/50 rounded p-2 text-[9px] font-mono break-all max-h-40 overflow-y-auto" data-testid="raw-status-keys">
                                        <div className="font-bold mb-1">Status Keys: {status.rawKeys?.join(", ")}</div>
                                      </div>
                                      {status.sysConfig?.device && (
                                        <div className="bg-muted/50 rounded p-2 text-[9px] font-mono break-all max-h-32 overflow-y-auto">
                                          <div className="font-bold mb-1">Sys.GetConfig → device:</div>
                                          {JSON.stringify(status.sysConfig.device, null, 1)}
                                        </div>
                                      )}
                                      {status.components && (
                                        <div className="bg-muted/50 rounded p-2 text-[9px] font-mono break-all max-h-48 overflow-y-auto">
                                          <div className="font-bold mb-1">Shelly.GetComponents:</div>
                                          {JSON.stringify(status.components, null, 1)}
                                        </div>
                                      )}
                                      {status.rawStatus && (
                                        <div className="bg-muted/50 rounded p-2 text-[9px] font-mono break-all max-h-48 overflow-y-auto">
                                          <div className="font-bold mb-1">Full Shelly.GetStatus:</div>
                                          {JSON.stringify(status.rawStatus, null, 1)}
                                        </div>
                                      )}
                                    </div>
                                  </details>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                        )}
                      </div>
                    )}
                    {device.deviceType !== "arduino_r4" && device.deviceType !== "arduino_cloud" && (() => {
                      const deviceHistory = (shellyHistory || []).filter((r: any) => r.deviceId === device.id);
                      if (deviceHistory.length < 2) return null;
                      const chartData = deviceHistory.map((r: any) => ({
                        time: new Date(r.createdAt).getTime(),
                        power: r.apower ?? 0,
                        voltage: r.voltage ?? 0,
                      }));
                      return (
                        <div className="p-3 border-t space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium flex items-center gap-1">
                              <TrendingUp className="w-3 h-3" /> 24h Power Trend
                            </div>
                            <Link href={`/monitoring/${device.id}`}>
                              <span className="text-[10px] text-blue-500 flex items-center gap-0.5 cursor-pointer" data-testid={`link-full-history-${device.id}`}>
                                Full History <ExternalLink className="w-2.5 h-2.5" />
                              </span>
                            </Link>
                          </div>
                          <div className="h-16">
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart data={chartData}>
                                <defs>
                                  <linearGradient id={`powerGrad-${device.id}`} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                                  </linearGradient>
                                </defs>
                                <Area type="monotone" dataKey="power" stroke="#10b981" fill={`url(#powerGrad-${device.id})`} strokeWidth={1.5} dot={false} />
                                <Tooltip
                                  contentStyle={{ fontSize: 10, padding: "4px 8px", borderRadius: 6 }}
                                  labelFormatter={(v: number) => new Date(v).toLocaleTimeString()}
                                  formatter={(v: number) => [`${v}W`, "Power"]}
                                />
                              </AreaChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      );
                    })()}
                    {!data && !isPolling && (
                      <div className="p-3 text-center">
                        <p className="text-xs text-muted-foreground">No data received yet</p>
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-2 text-xs"
                          disabled={addonLoading[device.id]}
                          onClick={async () => {
                            setAddonLoading(prev => ({ ...prev, [device.id]: true }));
                            pollFailCountRef.current[device.id] = 0;
                            toast({ title: "Connecting...", description: `Reaching ${device.deviceIp}` });
                            await pollDeviceLocally(device);
                            if (!lastPollResultRef.current[device.id]) {
                              toast({ title: "No Data Yet", description: "Enable Remote Monitoring on-site, or check device connection.", variant: "destructive" });
                            } else {
                              toast({ title: "Connected!", description: "Device is online and responding." });
                            }
                            setAddonLoading(prev => ({ ...prev, [device.id]: false }));
                          }}
                          data-testid={`button-retry-${device.id}`}
                        >
                          {addonLoading[device.id] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : null}
                          Refresh Data
                        </Button>
                      </div>
                    )}
                    {device.deviceType !== "arduino_r4" && device.deviceType !== "arduino_cloud" && device.webhookConfigured !== "true" && isOnline && (
                      <div className="px-3 py-2 bg-amber-500/10 border-t border-amber-500/20">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Globe className="w-3.5 h-3.5 text-amber-600" />
                            <span className="text-xs text-amber-700 font-medium">Remote monitoring not set up</span>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs h-7 border-amber-500/30 text-amber-700 hover:bg-amber-500/10"
                            disabled={addonLoading[`deploy-${device.id}`]}
                            onClick={async () => {
                              setAddonLoading(prev => ({ ...prev, [`deploy-${device.id}`]: true }));
                              toast({ title: "Setting up remote monitoring...", description: "Deploying script to Shelly device" });
                              try {
                                const res = await apiRequest("POST", `/api/shelly/devices/${device.id}/deploy-script`);
                                const result = await res.json();
                                if (result.configured) {
                                  toast({ title: "Remote Monitoring Enabled!", description: "Device will push data every 60 seconds from anywhere." });
                                  queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
                                } else {
                                  toast({ title: "Setup Issue", description: result.script?.message || "Could not deploy script. Make sure you're on the same WiFi.", variant: "destructive" });
                                }
                              } catch (e: any) {
                                toast({ title: "Setup Failed", description: e.message || "Ensure you're on the same WiFi as the Shelly.", variant: "destructive" });
                              }
                              setAddonLoading(prev => ({ ...prev, [`deploy-${device.id}`]: false }));
                            }}
                            data-testid={`button-deploy-remote-${device.id}`}
                          >
                            {addonLoading[`deploy-${device.id}`] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Globe className="w-3 h-3 mr-1" />}
                            Enable Remote
                          </Button>
                        </div>
                      </div>
                    )}
                    {device.deviceType === "arduino_r4" || device.deviceType === "arduino_cloud" ? null : (!device.cloudEnabled || device.cloudEnabled !== "true") ? (
                      <div className="px-3 py-2 bg-blue-500/10 border-t border-blue-500/20">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Cloud className="w-3.5 h-3.5 text-blue-600" />
                            <span className="text-xs text-blue-700 font-medium">Cloud not linked</span>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs h-7 border-blue-500/30 text-blue-700 hover:bg-blue-500/10"
                            disabled={addonLoading[`cloud-${device.id}`]}
                            onClick={async () => {
                              setAddonLoading(prev => ({ ...prev, [`cloud-${device.id}`]: true }));
                              toast({ title: "Syncing with Shelly Cloud...", description: "Discovering and linking devices automatically" });
                              try {
                                const res = await apiRequest("POST", "/api/shelly/cloud/auto-link", { server: "shelly-245-eu.shelly.cloud", customerId: params.id });
                                const result = await res.json();
                                if (result.linked > 0 || result.created > 0) {
                                  const parts = [];
                                  if (result.linked > 0) parts.push(`${result.linked} linked`);
                                  if (result.created > 0) parts.push(`${result.created} new device${result.created > 1 ? "s" : ""} added`);
                                  toast({ title: "Cloud Sync Complete!", description: parts.join(", ") });
                                  queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
                                } else if (result.message) {
                                  toast({ title: "Cloud Error", description: result.message, variant: "destructive" });
                                } else {
                                  toast({ title: "All Devices Synced", description: "All cloud devices are already linked." });
                                }
                              } catch (e: any) {
                                toast({ title: "Cloud Error", description: e.message || "Failed to connect to Shelly Cloud", variant: "destructive" });
                              }
                              setAddonLoading(prev => ({ ...prev, [`cloud-${device.id}`]: false }));
                            }}
                            data-testid={`button-link-cloud-${device.id}`}
                          >
                            {addonLoading[`cloud-${device.id}`] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Cloud className="w-3 h-3 mr-1" />}
                            Link Cloud
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="px-3 py-1.5 bg-blue-500/10 border-t border-blue-500/20">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-blue-700 flex items-center gap-1"><Cloud className="w-3 h-3" /> Cloud Connected</span>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-xs h-6 text-blue-600 hover:text-blue-800"
                            onClick={async () => {
                              setAddonLoading(prev => ({ ...prev, [`cloud-${device.id}`]: true }));
                              try {
                                const res = await apiRequest("POST", `/api/shelly/devices/${device.id}/cloud-poll`);
                                const data = await res.json();
                                if (data.online) {
                                  toast({ title: "Cloud Poll Success", description: "Got fresh data from Shelly Cloud" });
                                  queryClient.invalidateQueries({ queryKey: ["/api/shelly/devices/customer", params.id] });
                                } else {
                                  toast({ title: "Device Offline", description: "Cloud reports device is offline", variant: "destructive" });
                                }
                              } catch (e: any) {
                                toast({ title: "Cloud Poll Failed", description: e.message, variant: "destructive" });
                              }
                              setAddonLoading(prev => ({ ...prev, [`cloud-${device.id}`]: false }));
                            }}
                            data-testid={`button-cloud-poll-${device.id}`}
                          >
                            {addonLoading[`cloud-${device.id}`] ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                            Poll Cloud
                          </Button>
                        </div>
                      </div>
                    )}
                    {lastPoll && (
                      <div className="px-3 py-1.5 bg-muted/30 text-[10px] text-muted-foreground/60 flex items-center justify-between">
                        <span>{data?._fromServer ? 'Last push: ' : 'Updated: '}{lastPoll.toLocaleTimeString()}</span>
                        {data?._fromServer && device.webhookConfigured === "true" && <span className="flex items-center gap-1 text-emerald-600"><Globe className="w-3 h-3" /> Remote</span>}
                        {device.cloudEnabled === "true" && <span className="flex items-center gap-1 text-blue-600"><Cloud className="w-3 h-3" /> Cloud</span>}
                        {!data?._fromServer && monitoringActive && isOnline && <span className="flex items-center gap-1"><div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" /> Auto-refreshing</span>}
                      </div>
                    )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {customerAlerts && customerAlerts.filter(a => a.resolved === "false").length > 0 && (
        <Card data-testid="card-customer-alerts">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> Predictive Alerts ({customerAlerts.filter(a => a.resolved === "false").length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2 mb-3">
              {(() => {
                const active = customerAlerts.filter(a => a.resolved === "false");
                const critCount = active.filter(a => a.severity === "critical").length;
                const highCount = active.filter(a => a.severity === "high").length;
                const medCount = active.filter(a => a.severity === "medium").length;
                const lowCount = active.filter(a => a.severity === "low").length;
                return (
                  <>
                    {critCount > 0 && <Badge variant="outline" className="text-xs bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400">{critCount} Critical</Badge>}
                    {highCount > 0 && <Badge variant="outline" className="text-xs bg-orange-500/10 border-orange-500/30 text-orange-600 dark:text-orange-400">{highCount} High</Badge>}
                    {medCount > 0 && <Badge variant="outline" className="text-xs bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400">{medCount} Medium</Badge>}
                    {lowCount > 0 && <Badge variant="outline" className="text-xs bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400">{lowCount} Low</Badge>}
                  </>
                );
              })()}
            </div>
            <div className="space-y-2">
              {customerAlerts.filter(a => a.resolved === "false").slice(0, 10).map(alert => {
                const device = shellyDevicesList?.find(d => d.id === alert.deviceId);
                const severityBg = alert.severity === "critical" ? "bg-red-500/10 border-red-500/30" :
                  alert.severity === "high" ? "bg-orange-500/10 border-orange-500/30" :
                  alert.severity === "medium" ? "bg-amber-500/10 border-amber-500/30" :
                  "bg-blue-500/10 border-blue-500/30";
                const severityText = alert.severity === "critical" ? "text-red-600 dark:text-red-400" :
                  alert.severity === "high" ? "text-orange-600 dark:text-orange-400" :
                  alert.severity === "medium" ? "text-amber-600 dark:text-amber-400" :
                  "text-blue-600 dark:text-blue-400";
                return (
                  <div key={alert.id} className={`border rounded-md p-2.5 ${severityBg}`} data-testid={`alert-card-${alert.id}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge variant="outline" className={`text-[10px] ${severityText} border-current/30`}>
                            {alert.severity}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground">{alert.category}</span>
                          {device && (
                            <Link href={`/monitoring/${alert.deviceId}`}>
                              <span className="text-[10px] text-primary underline cursor-pointer" data-testid={`link-device-${alert.deviceId}`}>
                                {device.name}
                              </span>
                            </Link>
                          )}
                        </div>
                        <p className="text-xs font-medium mt-1">{alert.title}</p>
                        <p className="text-[11px] opacity-80 mt-0.5">{alert.message}</p>
                        {alert.recommendedAction && (
                          <p className="text-[10px] mt-1 italic opacity-70">{alert.recommendedAction}</p>
                        )}
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-[10px] shrink-0"
                        onClick={() => resolveAlertMutation.mutate(alert.id)}
                        disabled={resolveAlertMutation.isPending}
                        data-testid={`button-resolve-alert-${alert.id}`}
                      >
                        Resolve
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2"><ClipboardList className="w-4 h-4" /> Service History ({sessions?.length || 0})</CardTitle>
        </CardHeader>
        <CardContent>
          {(!sessions || sessions.length === 0) ? (
            <p className="text-sm text-muted-foreground text-center py-4" data-testid="text-no-sessions">No service sessions yet.</p>
          ) : (
            <div className="space-y-2">
              {sessions.map(s => (
                <Link key={s.id} href={`/sessions/${s.id}`}>
                  <div className="border rounded-lg p-3 cursor-pointer hover:bg-accent/50 transition-colors flex items-center justify-between" data-testid={`card-session-${s.id}`}>
                    <div>
                      <p className="font-medium text-sm">{s.name}</p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Calendar className="w-3 h-3" />
                        {new Date(s.createdAt).toLocaleDateString()}
                        <span>·</span>
                        <span>{s.systemType}</span>
                        <span>·</span>
                        <span>{s.refrigerantType}</span>
                      </div>
                    </div>
                    <StatusBadge status={s.status === "active" ? "info" : s.status === "completed" ? "pass" : "warning"} label={s.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {customerReports.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm flex items-center gap-2"><FileText className="w-4 h-4" /> Reports ({customerReports.length})</CardTitle>
              {customerReports.filter(r => (r as any).reportType !== "master").length >= 2 && (
                <Dialog open={masterDialogOpen} onOpenChange={setMasterDialogOpen}>
                  <DialogTrigger asChild>
                    <Button size="sm" variant="outline" data-testid="button-create-master-report">
                      <Layers className="w-3.5 h-3.5 mr-1.5" />
                      Create Master Report
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
                    <DialogHeader>
                      <DialogTitle>Create Master Report</DialogTitle>
                    </DialogHeader>
                    <p className="text-sm text-muted-foreground">Select reports to combine into a single master report.</p>
                    <div className="space-y-2 mt-2">
                      {customerReports.filter(r => (r as any).reportType !== "master").map(r => {
                        const rTestTypes = ((r as any).testTypes as string[]) || [];
                        const isSelected = selectedReportIds.includes(r.id);
                        return (
                          <div
                            key={r.id}
                            role="button"
                            tabIndex={0}
                            className={`w-full flex items-start gap-3 rounded-lg border p-3 text-left text-sm transition-colors cursor-pointer ${isSelected ? "border-primary bg-primary/10" : "border-muted hover:border-muted-foreground/30"}`}
                            onClick={() => setSelectedReportIds(prev => prev.includes(r.id) ? prev.filter(id => id !== r.id) : [...prev, r.id])}
                            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedReportIds(prev => prev.includes(r.id) ? prev.filter(id => id !== r.id) : [...prev, r.id]); } }}
                            data-testid={`checkbox-report-${r.id}`}
                          >
                            <div className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 mt-0.5 ${isSelected ? "bg-primary border-primary" : "border-muted-foreground/40"}`}>
                              {isSelected && <svg className="w-3 h-3 text-primary-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="font-medium">{r.title}</p>
                              <p className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleDateString()}</p>
                              {rTestTypes.length > 0 && rTestTypes.length < 5 && (
                                <div className="flex gap-1 mt-1 flex-wrap">
                                  {rTestTypes.map(t => (
                                    <span key={t} className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium bg-primary/10 text-primary">
                                      {t === "refrigeration" ? "Refrig" : t === "temperature" ? "Temp" : t === "static_pressure" ? "Static" : t === "airflow" ? "Airflow" : "Elec"}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            <StatusBadge status={r.overallStatus === "pass" ? "pass" : r.overallStatus === "fail" ? "fail" : "warning"} label={r.overallStatus} size="sm" />
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <Button variant="outline" onClick={() => { setMasterDialogOpen(false); setSelectedReportIds([]); }}>Cancel</Button>
                      <Button
                        disabled={selectedReportIds.length < 2 || masterReportMutation.isPending}
                        onClick={() => masterReportMutation.mutate(selectedReportIds)}
                        data-testid="button-submit-master-report"
                      >
                        {masterReportMutation.isPending ? "Creating..." : `Combine ${selectedReportIds.length} Reports`}
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {customerReports.map(r => {
                const rTestTypes = ((r as any).testTypes as string[]) || [];
                const isMaster = (r as any).reportType === "master";
                return (
                  <Link key={r.id} href={`/reports/${r.id}`}>
                    <div className={`border rounded-lg p-3 cursor-pointer hover:bg-accent/50 transition-colors flex items-center justify-between ${isMaster ? "border-primary/30 bg-primary/5" : ""}`} data-testid={`card-report-${r.id}`}>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-sm truncate">{r.title}</p>
                          {isMaster && <Badge variant="secondary" className="text-[10px] px-1.5 py-0 shrink-0">Master</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleDateString()}</p>
                        {rTestTypes.length > 0 && rTestTypes.length < 5 && (
                          <div className="flex gap-1 mt-1 flex-wrap">
                            {rTestTypes.map(t => (
                              <span key={t} className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted text-muted-foreground">
                                {t === "refrigeration" ? "Refrig" : t === "temperature" ? "Temp" : t === "static_pressure" ? "Static" : t === "airflow" ? "Airflow" : "Elec"}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <StatusBadge status={r.overallStatus === "pass" ? "pass" : r.overallStatus === "fail" ? "fail" : "warning"} label={r.overallStatus} />
                    </div>
                  </Link>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
      <Dialog open={peripheralDialog.open} onOpenChange={(open) => setPeripheralDialog(prev => ({ ...prev, open }))}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add Peripheral</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Select the type of peripheral to add to this Shelly device.</p>
          <div className="space-y-2 mt-2">
            {[
              { value: "dht22", label: "Temperature & Humidity (DHT22)", icon: "🌡💧" },
              { value: "ds18b20", label: "Temperature (DS18B20)", icon: "🌡" },
              { value: "digital_in", label: "Digital Input", icon: "🔌" },
              { value: "analog_in", label: "Analog Input", icon: "📊" },
              { value: "voltmeter", label: "Voltmeter", icon: "⚡" },
            ].map(opt => (
              <label
                key={opt.value}
                className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                  peripheralDialog.selectedType === opt.value
                    ? "border-primary bg-primary/5"
                    : "border-border hover:bg-accent/50"
                }`}
                data-testid={`radio-peripheral-${opt.value}`}
              >
                <input
                  type="radio"
                  name="peripheralType"
                  value={opt.value}
                  checked={peripheralDialog.selectedType === opt.value}
                  onChange={() => setPeripheralDialog(prev => ({ ...prev, selectedType: opt.value }))}
                  className="accent-primary"
                />
                <span className="text-lg">{opt.icon}</span>
                <span className="text-sm font-medium">{opt.label}</span>
              </label>
            ))}
          </div>
          <div className="flex gap-2 mt-4">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => setPeripheralDialog(prev => ({ ...prev, open: false }))}
              data-testid="button-cancel-peripheral"
            >
              Cancel
            </Button>
            <Button
              className="flex-1"
              disabled={!peripheralDialog.selectedType || addonLoading[peripheralDialog.deviceId]}
              onClick={async () => {
                const device = shellyDevicesList?.find((d: ShellyDevice) => d.id === peripheralDialog.deviceId);
                if (!device) {
                  toast({ title: "Device not found", variant: "destructive" });
                  return;
                }
                const selectedType = peripheralDialog.selectedType;
                toast({ title: `Adding ${selectedType}...`, description: `Sending command to ${device.deviceIp}` });
                setPeripheralDialog(prev => ({ ...prev, open: false }));
                try {
                  await addPeripheral(device, selectedType);
                } catch (err: any) {
                  toast({ title: "Failed to add peripheral", description: err?.message || "Unknown error", variant: "destructive" });
                }
              }}
              data-testid="button-confirm-add-peripheral"
            >
              {addonLoading[peripheralDialog.deviceId] ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Plus className="w-4 h-4 mr-1" />}
              Add Peripheral
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
