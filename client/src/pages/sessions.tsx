import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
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
import { Link } from "wouter";
import { Plus, ClipboardList, ArrowRight, Calendar, Zap, Gauge } from "lucide-react";
import { useState } from "react";
import { insertTestSessionSchema, SYSTEM_TYPES, REFRIGERANT_TYPES, METERING_DEVICES, NOMINAL_TONNAGES, AIRFLOW_PER_TON, SEER_RATINGS } from "@shared/schema";
import type { TestSession, InsertTestSession, Customer } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

export default function Sessions() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const { toast } = useToast();

  const { data: sessions, isLoading } = useQuery<TestSession[]>({
    queryKey: ["/api/sessions"],
  });

  const { data: customers } = useQuery<Customer[]>({
    queryKey: ["/api/customers"],
  });

  const [sessionMode, setSessionMode] = useState<"full" | "quick_check">("full");

  const form = useForm<InsertTestSession>({
    resolver: zodResolver(insertTestSessionSchema),
    defaultValues: {
      name: "",
      sessionMode: "full",
      systemType: "",
      refrigerantType: "",
      nominalTonnage: undefined,
      nominalAirflow: undefined,
      seerRating: "",
      meteringDevice: "",
      customerName: "",
      customerAddress: "",
      technicianName: "",
      equipmentInfo: "",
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
      queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
      setDialogOpen(false);
      form.reset();
      toast({ title: "Session Created", description: "New test session has been created." });
    },
    onError: (error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const onSubmit = (data: InsertTestSession) => {
    createMutation.mutate(data);
  };

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold tracking-tight" data-testid="text-sessions-title">
              Test Sessions
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Active diagnostic sessions. Completed sessions move to customer profiles.
            </p>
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
                  <div className="grid grid-cols-2 gap-2" data-testid="session-mode-toggle">
                    <button
                      type="button"
                      className={`flex items-center justify-center gap-2 rounded-lg border-2 p-3 text-sm font-medium transition-colors ${sessionMode === "full" ? "border-primary bg-primary/10 text-primary" : "border-muted bg-muted/30 text-muted-foreground hover:border-muted-foreground/30"}`}
                      onClick={() => { setSessionMode("full"); form.setValue("sessionMode", "full"); }}
                      data-testid="button-mode-full"
                    >
                      <Gauge className="w-5 h-5" />
                      <div className="text-left">
                        <div>Full Diagnostic</div>
                        <div className="text-[10px] font-normal opacity-70">Gauges + temps + electrical</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      className={`flex items-center justify-center gap-2 rounded-lg border-2 p-3 text-sm font-medium transition-colors ${sessionMode === "quick_check" ? "border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400" : "border-muted bg-muted/30 text-muted-foreground hover:border-muted-foreground/30"}`}
                      onClick={() => { setSessionMode("quick_check"); form.setValue("sessionMode", "quick_check"); form.setValue("refrigerantType", "R-410A"); }}
                      data-testid="button-mode-quick"
                    >
                      <Zap className="w-5 h-5" />
                      <div className="text-left">
                        <div>Quick Check</div>
                        <div className="text-[10px] font-normal opacity-70">Temps only — no gauges</div>
                      </div>
                    </button>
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
                  {sessionMode === "full" && (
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
                  {sessionMode === "full" && (
                  <div className="grid grid-cols-2 gap-4">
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

        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        ) : sessions && sessions.filter(s => s.status === "active").length > 0 ? (
          <div className="space-y-3">
            {sessions.filter(s => s.status === "active").map((session) => (
              <Link key={session.id} href={`/sessions/${session.id}`}>
                <Card className="hover-elevate cursor-pointer" data-testid={`card-session-${session.id}`}>
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="flex items-center justify-center w-10 h-10 rounded-md bg-primary/10 shrink-0">
                          <ClipboardList className="w-5 h-5 text-primary" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{session.name}</p>
                          <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground flex-wrap">
                            <span>{session.systemType}</span>
                            <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                            <span>{session.refrigerantType}</span>
                            {session.customerName && (
                              <>
                                <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                                <span>{session.customerName}</span>
                              </>
                            )}
                          </div>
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
              </Link>
            ))}
          </div>
        ) : (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16">
              <ClipboardList className="w-12 h-12 text-muted-foreground/30 mb-4" />
              <p className="text-lg font-medium text-muted-foreground">No active sessions</p>
              <p className="text-sm text-muted-foreground/70 mt-1">
                Create a new session to start diagnostics. Completed sessions are under Customers.
              </p>
              <Button className="mt-4" onClick={() => setDialogOpen(true)} data-testid="button-empty-create">
                <Plus className="w-4 h-4 mr-2" />
                Create Session
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
