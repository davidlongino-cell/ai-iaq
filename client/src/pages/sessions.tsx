import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAuth } from "@/App";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AddressAutocomplete } from "@/components/address-autocomplete";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
import { Link, useLocation } from "wouter";
import { Plus, ClipboardList, ArrowRight, Calendar, Thermometer, Wind, Zap, Gauge, ArrowDownUp, RefreshCw, Trash2, CheckCircle, Flame } from "lucide-react";
import { useState, useRef, useCallback } from "react";
import { insertTestSessionSchema, SYSTEM_TYPES, INDOOR_UNIT_TYPES, REFRIGERANT_TYPES, METERING_DEVICES, NOMINAL_TONNAGES, AIRFLOW_PER_TON, SEER_RATINGS, COMBUSTION_FUEL_TYPES } from "@shared/schema";
import type { TestSession, InsertTestSession, Customer } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { FadeIn, StaggeredList, SkeletonCard, SwipeableCard, FloatingActionButton, UpdateDot } from "@/components/ui-enhancements";

const TEST_TYPE_OPTIONS = [
  { value: "refrigeration", label: "Refrigeration", icon: Gauge, description: "Pressures, superheat, subcooling" },
  { value: "temperature", label: "Temperature / IAQ", icon: Thermometer, description: "Supply/return temps, humidity" },
  { value: "airflow", label: "Airflow", icon: Wind, description: "CFM per register, air velocity" },
  { value: "static_pressure", label: "Static Pressure", icon: ArrowDownUp, description: "Supply/return static, total" },
  { value: "electrical", label: "Electrical", icon: Zap, description: "Voltage, amperage, power" },
  { value: "combustion", label: "Combustion Analysis", icon: Flame, description: "Flue gas, CO, efficiency, draft" },
] as const;

type TestType = typeof TEST_TYPE_OPTIONS[number]["value"];

export default function Sessions() {
  const [, navigate] = useLocation();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sessionPreset, setSessionPreset] = useState<"full" | "quick" | "combustion">("full");
  const { toast } = useToast();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const pullStartY = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const urlParams = new URLSearchParams(window.location.search);
  const initialFilter = urlParams.get("status") as "active" | "completed" | "all" | null;
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "completed">(initialFilter || "all");

  const { data: sessions, isLoading, refetch } = useQuery<TestSession[]>({
    queryKey: ["/api/sessions?slim=true"],
  });

  const filteredSessions = sessions?.filter(s => {
    if (statusFilter === "all") return true;
    return s.status === statusFilter;
  });

  const handlePullRefresh = useCallback(async () => {
    setIsRefreshing(true);
    if ("vibrate" in navigator) navigator.vibrate(10);
    await refetch();
    setTimeout(() => setIsRefreshing(false), 600);
  }, [refetch]);

  const handleTouchStart = (e: React.TouchEvent) => {
    pullStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const diff = e.changedTouches[0].clientY - pullStartY.current;
    const container = scrollContainerRef.current;
    if (container && container.scrollTop <= 0 && diff > 80 && !isRefreshing) {
      handlePullRefresh();
    }
  };

  const { data: customers } = useQuery<Customer[]>({
    queryKey: ["/api/customers"],
  });

  const [selectedTestTypes, setSelectedTestTypes] = useState<TestType[]>(["refrigeration", "temperature", "airflow", "static_pressure", "electrical"]);

  const hasType = (t: TestType) => selectedTestTypes.includes(t);
  const needsRefrigeration = hasType("refrigeration");
  const sessionMode = selectedTestTypes.length === 1 && selectedTestTypes[0] === "temperature" ? "quick_check" : "full";

  const toggleTestType = (type: TestType) => {
    setSelectedTestTypes(prev => {
      let next: TestType[];
      if (prev.includes(type)) {
        if (prev.length === 1) return prev;
        next = prev.filter(t => t !== type);
      } else {
        next = [...prev, type];
      }
      if (next.length === 1 && next[0] === "temperature") {
        setSessionPreset("quick");
      } else {
        setSessionPreset("full");
      }
      return next;
    });
  };

  const needsCombustion = hasType("combustion");
  const selectAllTypes = () => setSelectedTestTypes(["refrigeration", "temperature", "airflow", "static_pressure", "electrical", "combustion"]);
  const { user: authUser } = useAuth();

  const form = useForm<InsertTestSession>({
    resolver: zodResolver(insertTestSessionSchema),
    defaultValues: {
      name: "",
      sessionMode: "full",
      testTypes: ["refrigeration", "temperature", "airflow", "static_pressure", "electrical"],
      systemType: "",
      refrigerantType: "",
      nominalTonnage: undefined,
      nominalAirflow: undefined,
      seerRating: "",
      meteringDevice: "",
      customerName: "",
      customerAddress: "",
      technicianName: authUser?.displayName || "",
      equipmentInfo: "",
      visitType: "service_call",
      notes: "",
      status: "active",
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: InsertTestSession) => {
      const res = await apiRequest("POST", "/api/sessions", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions?slim=true"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/summary"] });
      setDialogOpen(false);
      form.reset();
      setSelectedTestTypes(["refrigeration", "temperature", "airflow", "static_pressure", "electrical"]);
      setSessionPreset("full");
      toast({ title: "Session Created", description: "New test session has been created." });
    },
    onError: (error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const onSubmit = (data: InsertTestSession) => {
    data.testTypes = selectedTestTypes;
    data.sessionMode = sessionMode;
    if (!needsRefrigeration) {
      data.refrigerantType = "R-410A";
    }
    createMutation.mutate(data);
  };

  return (
    <div className="h-full overflow-auto" ref={scrollContainerRef} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
      <div className="p-6 max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight" data-testid="text-sessions-title">
              Test Sessions
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              {statusFilter === "active" ? "Active diagnostic sessions" : statusFilter === "completed" ? "Completed diagnostic sessions" : "All diagnostic sessions"}
            </p>
            <div className="flex gap-2 mt-2">
              {(["all", "active", "completed"] as const).map(f => (
                <button
                  key={f}
                  onClick={() => setStatusFilter(f)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${statusFilter === f
                    ? f === "active" ? "bg-blue-500 text-white shadow" : f === "completed" ? "bg-emerald-500 text-white shadow" : "bg-primary text-primary-foreground shadow"
                    : "bg-muted text-muted-foreground hover:bg-muted/80"}`}
                  data-testid={`filter-${f}`}
                >
                  {f === "all" ? "All" : f === "active" ? "Active" : "Completed"}
                  {sessions && ` (${f === "all" ? sessions.length : sessions.filter(s => s.status === f).length})`}
                </button>
              ))}
            </div>
          </div>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button data-testid="button-create-session">
                <Plus className="w-4 h-4 mr-2" />
                New Session
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Create Test Session</DialogTitle>
              </DialogHeader>
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
                  <div className="grid grid-cols-3 gap-2" data-testid="session-preset-selector">
                    <button
                      type="button"
                      className={`flex flex-col items-center gap-1 rounded-lg border-2 px-3 py-3 text-sm font-medium transition-colors cursor-pointer ${sessionPreset === "full" ? "border-primary bg-primary/10 text-primary" : "border-muted bg-muted/30 text-muted-foreground hover:border-muted-foreground/30"}`}
                      onClick={() => {
                        setSessionPreset("full");
                        setSelectedTestTypes(["refrigeration", "temperature", "airflow", "static_pressure", "electrical"]);
                      }}
                      data-testid="button-preset-full"
                    >
                      <ClipboardList className="w-5 h-5" />
                      <span className="text-xs">Full Test</span>
                    </button>
                    <button
                      type="button"
                      className={`flex flex-col items-center gap-1 rounded-lg border-2 px-3 py-3 text-sm font-medium transition-colors cursor-pointer ${sessionPreset === "quick" ? "border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400" : "border-muted bg-muted/30 text-muted-foreground hover:border-muted-foreground/30"}`}
                      onClick={() => {
                        setSessionPreset("quick");
                        setSelectedTestTypes(["temperature"]);
                      }}
                      data-testid="button-preset-quick"
                    >
                      <Thermometer className="w-5 h-5" />
                      <span className="text-xs">Quick Check</span>
                    </button>
                    <button
                      type="button"
                      className={`flex flex-col items-center gap-1 rounded-lg border-2 px-3 py-3 text-sm font-medium transition-colors cursor-pointer ${sessionPreset === "combustion" ? "border-orange-500 bg-orange-500/10 text-orange-600 dark:text-orange-400" : "border-muted bg-muted/30 text-muted-foreground hover:border-muted-foreground/30"}`}
                      onClick={() => {
                        setSessionPreset("combustion");
                        setSelectedTestTypes(["combustion", "temperature", "electrical"]);
                      }}
                      data-testid="button-preset-combustion"
                    >
                      <Flame className="w-5 h-5" />
                      <span className="text-xs">Combustion</span>
                    </button>
                  </div>

                  <FormField
                    control={form.control}
                    name="visitType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Visit Type</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger data-testid="select-visit-type">
                              <SelectValue placeholder="Select visit type" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="service_call">Service Call</SelectItem>
                            <SelectItem value="comfort_visit">Comfort Visit (Semi-Annual)</SelectItem>
                            <SelectItem value="commissioning">Commissioning (New Install)</SelectItem>
                            <SelectItem value="emergency">Emergency</SelectItem>
                            <SelectItem value="inspection">Inspection</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div data-testid="test-type-selection">
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-sm font-medium">Test Types</label>
                      <button
                        type="button"
                        className="text-xs text-primary hover:underline"
                        onClick={() => { selectAllTypes(); setSessionPreset("full"); }}
                        data-testid="button-select-all-types"
                      >
                        Select All
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {TEST_TYPE_OPTIONS.map(opt => {
                        const Icon = opt.icon;
                        const checked = hasType(opt.value);
                        return (
                          <div
                            key={opt.value}
                            role="button"
                            tabIndex={0}
                            className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors cursor-pointer ${checked ? "border-primary bg-primary/10 text-primary" : "border-muted bg-muted/30 text-muted-foreground hover:border-muted-foreground/30"}`}
                            onClick={() => toggleTestType(opt.value)}
                            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleTestType(opt.value); } }}
                            data-testid={`checkbox-type-${opt.value}`}
                          >
                            <div className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 ${checked ? "bg-primary border-primary" : "border-muted-foreground/40"}`}>
                              {checked && <svg className="w-3 h-3 text-primary-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>}
                            </div>
                            <Icon className="w-4 h-4 shrink-0" />
                            <div className="min-w-0">
                              <div className="font-medium">{opt.label}</div>
                              <div className="text-[10px] opacity-70">{opt.description}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {sessionMode === "quick_check" && (
                      <p className="text-xs text-blue-600 dark:text-blue-400 mt-1.5">Quick Check mode — temps only, no gauges</p>
                    )}
                    {sessionPreset === "combustion" && (
                      <p className="text-xs text-orange-600 dark:text-orange-400 mt-1.5">Combustion Analysis — flue gas, CO, efficiency + temps & electrical</p>
                    )}
                  </div>
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Session Name</FormLabel>
                        <FormControl>
                          <Input placeholder={sessionMode === "quick_check" ? "e.g., Quick Check - Smith Residence" : "e.g., Carrier AC Unit - Smith Residence"} {...field} data-testid="input-session-name" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="systemType"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>System Type</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger data-testid="select-system-type">
                                <SelectValue placeholder="Select type" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {SYSTEM_TYPES.map((type) => (
                                <SelectItem key={type} value={type}>{type}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="nominalTonnage"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Nominal Tonnage</FormLabel>
                          <Select onValueChange={(v) => field.onChange(parseFloat(v))} value={field.value ? String(field.value) : ""}>
                            <FormControl>
                              <SelectTrigger data-testid="select-tonnage">
                                <SelectValue placeholder="Select tonnage" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {NOMINAL_TONNAGES.map((t) => (
                                <SelectItem key={t} value={String(t)}>{t} Ton</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <FormField
                    control={form.control}
                    name="indoorUnitType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Indoor Unit Type</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value || ""}>
                          <FormControl>
                            <SelectTrigger data-testid="select-indoor-unit-type">
                              <SelectValue placeholder="Select indoor unit" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {INDOOR_UNIT_TYPES.map((type) => (
                              <SelectItem key={type} value={type}>{type}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {needsRefrigeration && (
                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="refrigerantType"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Refrigerant</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger data-testid="select-refrigerant">
                                <SelectValue placeholder="Select refrigerant" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {REFRIGERANT_TYPES.map((type) => (
                                <SelectItem key={type} value={type}>{type}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="meteringDevice"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Metering Device</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value || ""}>
                            <FormControl>
                              <SelectTrigger data-testid="select-metering">
                                <SelectValue placeholder="Select" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {METERING_DEVICES.map((d) => (
                                <SelectItem key={d} value={d}>{d}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  )}
                  {(hasType("airflow") || needsRefrigeration) && (
                  <div className="grid grid-cols-2 gap-4">
                    {hasType("airflow") && (
                    <FormField
                      control={form.control}
                      name="nominalAirflow"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Airflow / Ton (CFM)</FormLabel>
                          <Select onValueChange={(v) => field.onChange(parseFloat(v))} value={field.value ? String(field.value) : ""}>
                            <FormControl>
                              <SelectTrigger data-testid="select-airflow">
                                <SelectValue placeholder="400 CFM/ton" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {AIRFLOW_PER_TON.map((a) => (
                                <SelectItem key={a} value={String(a)}>{a} CFM/ton</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    )}
                    <FormField
                      control={form.control}
                      name="seerRating"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>SEER Rating</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value || ""}>
                            <FormControl>
                              <SelectTrigger data-testid="select-seer">
                                <SelectValue placeholder="Select SEER" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {SEER_RATINGS.map((s) => (
                                <SelectItem key={s} value={s}>SEER {s}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  )}
                  {needsCombustion && (
                  <div className="rounded-lg border border-orange-200 dark:border-orange-800 bg-orange-50/50 dark:bg-orange-950/20 p-3">
                    <div className="flex items-center gap-2 mb-2">
                      <Flame className="w-4 h-4 text-orange-500" />
                      <label className="text-sm font-medium text-orange-700 dark:text-orange-400">Combustion Analysis Setup</label>
                    </div>
                    <p className="text-[10px] text-muted-foreground mb-2">Select the fuel type for accurate combustion thresholds and diagnostics</p>
                    <select
                      className="w-full border rounded-md px-3 py-2 text-sm"
                      defaultValue="Natural Gas"
                      onChange={(e) => {
                        form.setValue("notes", (form.getValues("notes") || "") + (form.getValues("notes") ? "\n" : "") + `[Combustion Fuel: ${e.target.value}]`);
                      }}
                      data-testid="select-combustion-fuel"
                    >
                      {COMBUSTION_FUEL_TYPES.map(f => (
                        <option key={f} value={f}>{f}</option>
                      ))}
                    </select>
                    <p className="text-[10px] text-muted-foreground mt-2">Connect your Sauermann analyzer via Bluetooth in the gauges screen to stream live readings</p>
                  </div>
                  )}
                  {customers && customers.length > 0 && (
                    <div>
                      <label className="text-sm font-medium">Link to Existing Customer</label>
                      <select
                        className="w-full border rounded-md px-3 py-2 text-sm mt-1"
                        defaultValue=""
                        onChange={(e) => {
                          const c = customers.find(c => c.id === e.target.value);
                          if (c) {
                            form.setValue("customerName", c.name);
                            form.setValue("customerAddress", c.address || "");
                            form.setValue("customerId", c.id);
                          }
                        }}
                        data-testid="select-existing-customer"
                      >
                        <option value="">-- New Customer --</option>
                        {customers.map(c => (
                          <option key={c.id} value={c.id}>{c.name}{c.address ? ` - ${c.address}` : ""}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <FormField
                    control={form.control}
                    name="customerName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Customer Name</FormLabel>
                        <FormControl>
                          <Input placeholder="Customer name" {...field} value={field.value || ""} data-testid="input-customer-name" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="customerAddress"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Address</FormLabel>
                        <FormControl>
                          <AddressAutocomplete
                            value={field.value || ""}
                            onChange={field.onChange}
                            placeholder="Service address"
                            data-testid="input-customer-address"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="jobberJobNumber"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Jobber Job # (optional)</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. 142096" {...field} value={field.value || ""} data-testid="input-jobber-job-number" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="technicianName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Technician</FormLabel>
                        <FormControl>
                          <Input placeholder="Your name" {...field} value={field.value || ""} data-testid="input-technician" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="notes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Notes</FormLabel>
                        <FormControl>
                          <Textarea placeholder="Additional notes..." {...field} value={field.value || ""} data-testid="input-notes" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="flex justify-end gap-2 pt-2">
                    <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} data-testid="button-cancel">
                      Cancel
                    </Button>
                    <Button type="submit" disabled={createMutation.isPending} data-testid="button-submit-session">
                      {createMutation.isPending ? "Creating..." : "Create Session"}
                    </Button>
                  </div>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        </div>

        {isRefreshing && (
          <div className="flex items-center justify-center py-3">
            <RefreshCw className="w-5 h-5 text-primary animate-spin" />
            <span className="text-sm text-muted-foreground ml-2">Refreshing...</span>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <SkeletonCard key={i} lines={3} />
            ))}
          </div>
        ) : filteredSessions && filteredSessions.length > 0 ? (
          <div className="space-y-3">
            <StaggeredList staggerMs={60}>
              {filteredSessions.map((session) => (
                <SwipeableCard
                  key={session.id}
                  onSwipeRight={() => {
                    if ("vibrate" in navigator) navigator.vibrate(10);
                    navigate(`/sessions/${session.id}`);
                  }}
                  rightLabel="Open"
                  rightColor="bg-primary"
                  leftLabel="Details"
                  leftColor="bg-blue-500"
                  onSwipeLeft={() => navigate(`/sessions/${session.id}`)}
                >
                  <Card className="hover-elevate cursor-pointer" data-testid={`card-session-${session.id}`} onClick={() => navigate(`/sessions/${session.id}`)}>
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between gap-4 flex-wrap">
                        <div className="flex items-center gap-4 min-w-0">
                          <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-primary/10 icon-3d shrink-0">
                            <ClipboardList className="w-5 h-5 text-primary" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold truncate">{session.name}</p>
                            <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground flex-wrap">
                              <span>{session.systemType}</span>
                              {session.visitType && session.visitType !== "service_call" && (
                                <>
                                  <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                                  <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                    session.visitType === "comfort_visit" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" :
                                    session.visitType === "commissioning" ? "bg-blue-500/15 text-blue-600 dark:text-blue-400" :
                                    session.visitType === "emergency" ? "bg-red-500/15 text-red-600 dark:text-red-400" :
                                    "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                  }`} data-testid={`badge-visit-type-${session.id}`}>
                                    {session.visitType === "comfort_visit" ? "Comfort Visit" :
                                     session.visitType === "commissioning" ? "Commissioning" :
                                     session.visitType === "emergency" ? "Emergency" :
                                     session.visitType === "inspection" ? "Inspection" : session.visitType}
                                  </span>
                                </>
                              )}
                              {session.testTypes?.includes("refrigeration") && (
                                <>
                                  <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                                  <span>{session.refrigerantType}</span>
                                </>
                              )}
                              {session.customerName && (
                                <>
                                  <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                                  <span>{session.customerName}</span>
                                </>
                              )}
                              {session.technicianName && (
                                <>
                                  <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                                  <span data-testid={`text-tech-${session.id}`}>{session.technicianName}</span>
                                </>
                              )}
                            </div>
                            {session.testTypes && session.testTypes.length > 0 && session.testTypes.length < 5 && (
                              <div className="flex gap-1 mt-1 flex-wrap">
                                {session.testTypes.map(t => (
                                  <span key={t} className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium bg-primary/10 text-primary">
                                    {t === "refrigeration" ? "Refrig" : t === "temperature" ? "Temp" : t === "static_pressure" ? "Static" : t === "airflow" ? "Airflow" : t === "combustion" ? "Combust" : "Elec"}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Calendar className="w-3 h-3" />
                            {new Date(session.createdAt).toLocaleDateString()}
                          </div>
                          <StatusBadge
                            status={session.status === "active" ? "info" : session.status === "completed" ? "pass" : "warning"}
                            label={session.status}
                            size="sm"
                          />
                          <ArrowRight className="w-4 h-4 text-muted-foreground" />
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </SwipeableCard>
              ))}
            </StaggeredList>
          </div>
        ) : (
          <FadeIn>
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-16">
                <ClipboardList className="w-12 h-12 text-muted-foreground/30 mb-4" />
                <p className="text-lg font-medium text-muted-foreground">
                  {statusFilter !== "all" ? `No ${statusFilter} sessions` : "No sessions"}
                </p>
                <p className="text-sm text-muted-foreground/70 mt-1">
                  {statusFilter !== "all" ? "Try a different filter or create a new session." : "Create a new session to start diagnostics."}
                </p>
                {statusFilter !== "all" ? (
                  <Button variant="outline" className="mt-4" onClick={() => setStatusFilter("all")} data-testid="button-clear-filter">
                    Show All Sessions
                  </Button>
                ) : (
                  <Button className="mt-4" onClick={() => setDialogOpen(true)} data-testid="button-empty-create">
                    <Plus className="w-4 h-4 mr-2" />
                    Create Session
                  </Button>
                )}
              </CardContent>
            </Card>
          </FadeIn>
        )}
      </div>

      <FloatingActionButton
        onClick={() => setDialogOpen(true)}
        icon={<Plus className="w-5 h-5" />}
        label="New Session"
      />
    </div>
  );
}
