import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { useTheme } from "@/components/theme-provider";
import { Moon, Sun, Info, Thermometer, Activity, Smartphone, FileUp, Upload, Download, Bluetooth, Wifi, Radio, CheckCircle2, Circle } from "lucide-react";

export default function Settings() {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" data-testid="text-settings-title">Settings</h1>
          <p className="text-sm text-muted-foreground mt-1">Application preferences and configuration</p>
        </div>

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
                    <p className="text-[11px] text-muted-foreground">SMAN series, SC series, Job Link probes</p>
                  </div>
                </div>
                <Badge variant="outline" className="text-[10px] border-muted text-muted-foreground" data-testid="badge-fieldpiece-status">
                  <Circle className="w-3 h-3 mr-1" />
                  Coming Soon
                </Badge>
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
      </div>
    </div>
  );
}
