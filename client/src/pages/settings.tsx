import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useTheme } from "@/components/theme-provider";
import { Moon, Sun, Info, Thermometer, Activity, Smartphone, FileUp, Upload, Download, Bluetooth, Wifi, Radio, CheckCircle2, Circle, Briefcase, Loader2, ExternalLink, Unplug, BookOpen, ChevronRight, X, UserPlus, Trash2, Users, Shield, Settings2 } from "lucide-react";
import { useState, useEffect } from "react";
import { resolveUrl, apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/App";
import { useQuery } from "@tanstack/react-query";
import { FadeIn, UpdateDot, useFeatureDot } from "@/components/ui-enhancements";

function UserManagement() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [adding, setAdding] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const { data: allUsers = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/auth/users"],
    enabled: user?.role === "admin",
  });

  if (user?.role !== "admin") return null;

  const handleAddUser = async () => {
    if (!newUsername.trim() || !newPassword) return;
    setAdding(true);
    try {
      await apiRequest("POST", "/api/auth/users", {
        username: newUsername.trim(),
        password: newPassword,
        displayName: newDisplayName.trim() || newUsername.trim(),
        email: newEmail.trim() || undefined,
        role: "technician",
      });
      toast({ title: "Technician Added", description: `${newDisplayName || newUsername} can now sign in.` });
      setNewUsername("");
      setNewPassword("");
      setNewDisplayName("");
      setNewEmail("");
      setShowForm(false);
      refetch();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Remove ${name}? They will no longer be able to sign in.`)) return;
    try {
      await apiRequest("DELETE", `/api/auth/users/${id}`);
      toast({ title: "User Removed", description: `${name} has been removed.` });
      refetch();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  return (
    <Card data-testid="card-user-management">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-blue-500" />
          <CardTitle className="text-base">Team Members</CardTitle>
        </div>
        <CardDescription className="text-xs">Manage who can access the app</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {allUsers.map((u: any) => (
          <div key={u.id} className="flex items-center justify-between p-2 rounded-lg bg-muted/30" data-testid={`user-row-${u.id}`}>
            <div className="flex items-center gap-2">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white ${u.role === "admin" ? "bg-gradient-to-br from-amber-500 to-orange-600" : "bg-gradient-to-br from-blue-500 to-cyan-600"}`}>
                {(u.displayName || u.username).charAt(0).toUpperCase()}
              </div>
              <div>
                <div className="text-sm font-medium flex items-center gap-1.5">
                  {u.displayName || u.username}
                  {u.role === "admin" && (
                    <Badge variant="outline" className="text-[9px] px-1 py-0 border-amber-500/50 text-amber-500">
                      <Shield className="w-2.5 h-2.5 mr-0.5" />Admin
                    </Badge>
                  )}
                </div>
                <div className="text-[10px] text-muted-foreground">{u.username}{u.email ? ` • ${u.email}` : ""}</div>
              </div>
            </div>
            {u.id !== user?.id && u.role !== "admin" && (
              <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-red-500" onClick={() => handleDelete(u.id, u.displayName || u.username)} data-testid={`button-delete-user-${u.id}`}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        ))}

        {showForm ? (
          <div className="space-y-2 p-3 rounded-lg border bg-muted/20">
            <Input placeholder="Username (for login)" value={newUsername} onChange={e => setNewUsername(e.target.value)} className="h-8 text-sm" data-testid="input-new-username" />
            <Input placeholder="Display Name" value={newDisplayName} onChange={e => setNewDisplayName(e.target.value)} className="h-8 text-sm" data-testid="input-new-displayname" />
            <Input placeholder="Email (optional)" value={newEmail} onChange={e => setNewEmail(e.target.value)} className="h-8 text-sm" data-testid="input-new-email" />
            <Input type="password" placeholder="Password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className="h-8 text-sm" data-testid="input-new-password" />
            <div className="flex gap-2">
              <Button size="sm" onClick={handleAddUser} disabled={adding || !newUsername.trim() || !newPassword} className="flex-1" data-testid="button-save-new-user">
                {adding ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <UserPlus className="w-3 h-3 mr-1" />}
                Add Technician
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShowForm(false)} data-testid="button-cancel-new-user">Cancel</Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" size="sm" className="w-full" onClick={() => setShowForm(true)} data-testid="button-add-technician">
            <UserPlus className="w-3.5 h-3.5 mr-1.5" />
            Add Technician
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export default function Settings() {
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();
  const [jobberStatus, setJobberStatus] = useState<{ configured: boolean; connected: boolean } | null>(null);
  const [jobberLoading, setJobberLoading] = useState(false);
  const guideDot = useFeatureDot("settings-guide");
  useEffect(() => { guideDot.markSeen(); }, []);

  const fetchJobberStatus = () => {
    fetch(resolveUrl("/api/jobber/status"))
      .then(r => r.json())
      .then(d => setJobberStatus(d))
      .catch(() => setJobberStatus({ configured: false, connected: false }));
  };

  useEffect(() => {
    fetchJobberStatus();
    const params = new URLSearchParams(window.location.search);
    if (params.get("jobber") === "connected") {
      toast({ title: "Jobber Connected!", description: "Your Jobber account is now linked." });
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const connectJobber = async () => {
    setJobberLoading(true);
    try {
      const resp = await fetch(resolveUrl("/api/jobber/auth-url"));
      if (!resp.ok) throw new Error("Failed to get authorization URL");
      const data = await resp.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error("No authorization URL returned");
      }
    } catch (err: any) {
      toast({ title: "Connection failed", description: err.message, variant: "destructive" });
      setJobberLoading(false);
    }
  };

  const disconnectJobber = async () => {
    try {
      const resp = await fetch(resolveUrl("/api/jobber/disconnect"), { method: "POST" });
      if (!resp.ok) throw new Error("Failed to disconnect");
      setJobberStatus({ configured: true, connected: false });
      toast({ title: "Disconnected", description: "Jobber account has been disconnected" });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const [showTour, setShowTour] = useState(() => {
    try { return !localStorage.getItem("ai-iaq-tour-dismissed"); } catch { return true; }
  });

  const dismissTour = () => {
    setShowTour(false);
    try { localStorage.setItem("ai-iaq-tour-dismissed", "1"); } catch {}
  };

  const tourSteps = [
    { title: "Create a Test Session", desc: "Go to Test Sessions and tap 'New Session'. Choose your system type, refrigerant, and test types.", icon: Activity },
    { title: "Add Readings", desc: "Use Testo Smart Probes or manual entry to capture pressure, temperature, and electrical data.", icon: Thermometer },
    { title: "Run AI Analysis", desc: "Tap 'AI Analysis' in a session to get instant AI-powered diagnostics and a letter grade.", icon: BookOpen },
    { title: "Generate Reports", desc: "Create professional PDF reports to share with customers or send directly to Jobber.", icon: Briefcase },
  ];

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-3xl mx-auto space-y-6">
        <FadeIn>
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight" data-testid="text-settings-title">Settings</h1>
            <p className="text-sm text-muted-foreground mt-1">Application preferences and configuration</p>
          </div>
        </FadeIn>

        {showTour && (
          <FadeIn delay={50}>
            <Card className="border-primary/30 bg-primary/5 relative">
              <UpdateDot show={guideDot.show} />
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-primary" />
                    Getting Started Guide
                  </CardTitle>
                  <Button variant="ghost" size="icon" className="h-6 w-6" onClick={dismissTour} data-testid="button-dismiss-tour">
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pb-4">
                <div className="space-y-3">
                  {tourSteps.map((step, i) => (
                    <div key={i} className="flex items-start gap-3 p-2 rounded-md hover:bg-primary/5 transition-colors">
                      <div className="flex items-center justify-center w-8 h-8 rounded-full bg-primary/10 shrink-0 mt-0.5">
                        <span className="text-xs font-bold text-primary">{i + 1}</span>
                      </div>
                      <div className="flex-1">
                        <p className="text-sm font-medium">{step.title}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{step.desc}</p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 mt-1" />
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </FadeIn>
        )}

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Appearance</CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Theme</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Switch between light and dark mode
                </p>
              </div>
              <Button variant="outline" onClick={toggleTheme} data-testid="button-toggle-theme">
                {theme === "light" ? (
                  <><Moon className="w-4 h-4 mr-2" />Dark Mode</>
                ) : (
                  <><Sun className="w-4 h-4 mr-2" />Light Mode</>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Radio className="w-4 h-4" />
              Instrument Connections
            </CardTitle>
            <CardDescription className="text-xs">
              Configure wireless probes, gauges, and measurement instruments. Connect via Bluetooth LE, WiFi, or manufacturer apps during a test session.
            </CardDescription>
          </CardHeader>
          <CardContent className="pb-4 space-y-4">
            <div className="rounded-lg border">
              <div className="flex items-center justify-between p-3 bg-muted/30 rounded-t-lg">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-md bg-blue-500/10 flex items-center justify-center">
                    <span className="text-xs font-bold text-blue-600">T</span>
                  </div>
                  <div>
                    <p className="text-sm font-medium">Testo Smart Probes</p>
                    <p className="text-[11px] text-muted-foreground">549i, 550i, 557, 115i, 605i, 510i, 405i, 440</p>
                  </div>
                </div>
                <Badge variant="outline" className="text-[10px] border-green-500/50 text-green-600" data-testid="badge-testo-status">
                  <CheckCircle2 className="w-3 h-3 mr-1" />
                  Supported
                </Badge>
              </div>
              <div className="p-3 space-y-3">
                <div className="flex items-start gap-2">
                  <Bluetooth className="w-3.5 h-3.5 text-blue-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-medium">Bluetooth LE (Direct)</p>
                    <p className="text-[11px] text-muted-foreground">Pair probes directly from within a test session. Real-time streaming of pressure, temperature, and humidity data.</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Smartphone className="w-3.5 h-3.5 text-blue-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-medium">Testo Smart App (App2App)</p>
                    <p className="text-[11px] text-muted-foreground">
                      Launch Testo Smart from within a session. Measurements return automatically via the <code className="text-[10px] bg-muted px-1 py-0.5 rounded">testosmartprobes://</code> callback.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Wifi className="w-3.5 h-3.5 text-blue-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-medium">WiFi Probes (860i, 440, etc.)</p>
                    <p className="text-[11px] text-muted-foreground">Connect to WiFi-enabled probes on your local network. Export data from the Testo Smart app and import via file or share sheet.</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-lg border">
              <div className="flex items-center justify-between p-3 bg-muted/30 rounded-t-lg">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-md bg-orange-500/10 flex items-center justify-center">
                    <span className="text-xs font-bold text-orange-600">F</span>
                  </div>
                  <div>
                    <p className="text-sm font-medium">Fieldpiece Instruments</p>
                    <p className="text-[11px] text-muted-foreground">SMAN manifolds, wireless probes, clamp meters</p>
                  </div>
                </div>
                <Badge variant="outline" className="text-[10px] border-orange-500/50 text-orange-600" data-testid="badge-fieldpiece-status">
                  <CheckCircle2 className="w-3 h-3 mr-1" />
                  BLE Ready
                </Badge>
              </div>
              <div className="p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <Bluetooth className="w-3.5 h-3.5 text-orange-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-medium">Direct BLE Connection</p>
                    <p className="text-[11px] text-muted-foreground">
                      Connects directly to Fieldpiece instruments via Bluetooth. Tap <strong>Fieldpiece Live</strong> in the gauges session to scan and auto-connect.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Settings2 className="w-3.5 h-3.5 text-orange-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-medium">Supported Models</p>
                    <p className="text-[11px] text-muted-foreground">
                      SMAN480/460/380/360, SDP2, SRP2, SDT2, SPK2, SMDK7, SAX5, STA2, SC680/480/260, and more Job Link wireless instruments.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-lg border">
              <div className="flex items-center justify-between p-3 bg-muted/30 rounded-t-lg">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-md bg-red-500/10 flex items-center justify-center">
                    <span className="text-xs font-bold text-red-600">M</span>
                  </div>
                  <div>
                    <p className="text-sm font-medium">Measurequick / iManifold</p>
                    <p className="text-[11px] text-muted-foreground">BLE manifolds and probe integrations</p>
                  </div>
                </div>
                <Badge variant="outline" className="text-[10px] border-muted text-muted-foreground" data-testid="badge-measurequick-status">
                  <Circle className="w-3 h-3 mr-1" />
                  Coming Soon
                </Badge>
              </div>
            </div>

            <div className="rounded-lg border">
              <div className="flex items-center justify-between p-3 bg-muted/30 rounded-t-lg">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-md bg-green-500/10 flex items-center justify-center">
                    <span className="text-xs font-bold text-green-600">S</span>
                  </div>
                  <div>
                    <p className="text-sm font-medium">Shelly IoT Sensors</p>
                    <p className="text-[11px] text-muted-foreground">Plus 1PM, Plus Add-on (DS18B20, DHT22)</p>
                  </div>
                </div>
                <Badge variant="outline" className="text-[10px] border-green-500/50 text-green-600" data-testid="badge-shelly-status">
                  <CheckCircle2 className="w-3 h-3 mr-1" />
                  Supported
                </Badge>
              </div>
              <div className="p-3">
                <div className="flex items-start gap-2">
                  <Wifi className="w-3.5 h-3.5 text-green-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-medium">Shelly Cloud + Local API</p>
                    <p className="text-[11px] text-muted-foreground">Configure Shelly devices in the Monitoring tab. Supports cloud polling, webhooks, and local network discovery for real-time power, voltage, and temperature monitoring.</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-md bg-muted/30">
              <Info className="w-4 h-4 text-primary mt-0.5 shrink-0" />
              <p className="text-xs text-muted-foreground">
                Instrument pairing and data import happen inside each test session. Open or create a session, then use the measurement tools to connect your probes and pull readings.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Native App Download</CardTitle>
          </CardHeader>
          <CardContent className="pb-4 space-y-4">
            <p className="text-xs text-muted-foreground">
              Download the native project to build an app for your phone. The native app enables fully automatic 
              data transfer from connected instruments — no manual export steps needed.
            </p>

            <div className="space-y-2">
              <Button
                variant="default"
                className="w-full"
                data-testid="button-download-ios"
                onClick={() => {
                  window.open("/api/download/ios-project", "_blank");
                }}
              >
                <Download className="w-4 h-4 mr-2" />
                Download iOS Project (.zip)
              </Button>
              <p className="text-[11px] text-muted-foreground">
                For iPhone/iPad. Open in <strong>Xcode</strong> on your Mac, then run on your device. 
                Requires an Apple Developer account.
              </p>
            </div>

            <Separator />

            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full"
                data-testid="button-download-android"
                onClick={() => {
                  window.open("/api/download/android-project", "_blank");
                }}
              >
                <Download className="w-4 h-4 mr-2" />
                Download Android Project (.zip)
              </Button>
              <p className="text-[11px] text-muted-foreground">
                For Android phones. Open in <strong>Android Studio</strong>, then Build → Build APK.
              </p>
            </div>

            <Separator />

            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full"
                data-testid="button-download-full"
                onClick={() => {
                  window.open("/api/download/full-project", "_blank");
                }}
              >
                <Download className="w-4 h-4 mr-2" />
                Download Full Project (.zip)
              </Button>
              <p className="text-[11px] text-muted-foreground">
                Complete project with both iOS and Android, plus all web app source code.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Briefcase className="w-4 h-4" />
              Jobber Integration
            </CardTitle>
            <CardDescription className="text-xs">
              Connect your Jobber account to send diagnostic reports directly to jobs as notes.
            </CardDescription>
          </CardHeader>
          <CardContent className="pb-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Connection Status</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {jobberStatus === null ? "Checking..." : jobberStatus.connected
                    ? "Your Jobber account is connected"
                    : "Connect to push reports to Jobber jobs"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {jobberStatus?.connected ? (
                  <>
                    <Badge variant="default" className="bg-green-600" data-testid="badge-jobber-connected">
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                      Connected
                    </Badge>
                    <Button variant="outline" size="sm" onClick={disconnectJobber} data-testid="button-jobber-disconnect">
                      <Unplug className="w-4 h-4 mr-1" />
                      Disconnect
                    </Button>
                  </>
                ) : (
                  <Button onClick={connectJobber} disabled={jobberLoading} data-testid="button-jobber-connect">
                    {jobberLoading ? (
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    ) : (
                      <ExternalLink className="w-4 h-4 mr-2" />
                    )}
                    Connect Jobber
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">About</CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Version</span>
                <span className="font-medium">1.0.0</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Supported Refrigerants</span>
                <span className="font-medium">R-22, R-134a, R-407C, R-410A</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Diagnostic Algorithms</span>
                <span className="font-medium">Superheat, Subcooling, Temp Split, Static Pressure</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Instruments</span>
                <span className="font-medium">Testo, Shelly IoT</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <UserManagement />
      </div>
    </div>
  );
}
