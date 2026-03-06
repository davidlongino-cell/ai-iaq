import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useTheme } from "@/components/theme-provider";
import { Moon, Sun, Info, Thermometer, Activity, Smartphone, FileUp, Upload, Download, Apple, TabletSmartphone } from "lucide-react";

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
            <CardTitle className="text-sm">Testo Smart App Integration</CardTitle>
          </CardHeader>
          <CardContent className="pb-4 space-y-4">
            <div className="flex items-start gap-3 p-3 rounded-md bg-muted/30">
              <Info className="w-4 h-4 text-primary mt-0.5 shrink-0" />
              <div className="text-sm">
                <p className="font-medium">App-to-App Interface (App2App)</p>
                <p className="text-muted-foreground mt-1">
                  This app integrates with Testo Smart instruments using the official App2App interface. 
                  The Testo Smart app communicates via the <code className="text-xs bg-muted px-1 py-0.5 rounded">testosmartprobes://</code> URI 
                  scheme and returns measurement data in TJF (Testo JSON Format).
                </p>
              </div>
            </div>

            <div className="text-sm space-y-3">
              <p className="font-medium">How to Import Measurements:</p>
              <div className="space-y-2">
                <div className="flex items-start gap-3 p-3 rounded-md border">
                  <Smartphone className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium text-xs">Mobile App2App (Recommended)</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Open this app on your phone/tablet with the Testo Smart app installed. 
                      Tap "Launch Testo Smart App" on the Live Readings page. Take measurements, 
                      and the Testo app sends data back automatically via callback.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3 rounded-md border">
                  <FileUp className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium text-xs">File Upload</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Export measurements from the Testo Smart app as TJF (.tjf), JSON, or CSV files. 
                      Upload them on the Live Readings page using the File tab.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3 rounded-md border">
                  <Upload className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium text-xs">Paste Data</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Copy the base64-encoded JSON from a Testo callback URL and paste it directly 
                      into the Paste tab on the Live Readings page.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <Separator />

            <div className="text-sm space-y-2">
              <p className="font-medium">Compatible Devices:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30">
                  <Thermometer className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs">testo 549i (high-pressure gauge)</span>
                </div>
                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30">
                  <Thermometer className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs">testo 115i (clamp thermometer)</span>
                </div>
                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30">
                  <Activity className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs">testo 510i (differential pressure)</span>
                </div>
                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30">
                  <Activity className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs">testo 605i (humidity/temperature)</span>
                </div>
                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30">
                  <Thermometer className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs">testo 405i (thermal anemometer)</span>
                </div>
                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30">
                  <Activity className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs">testo 400 / testo Smart</span>
                </div>
              </div>
            </div>

            <Separator />
            <div className="text-sm">
              <p className="font-medium mb-1">Data Format:</p>
              <p className="text-xs text-muted-foreground">
                TJF (Testo JSON Format) v1.0.2 — includes channels for pressure (ND/HD in bar, auto-converted to PSIG), 
                temperatures (°C, auto-converted to °F), superheat/subcooling, plus properties for refrigerant type, 
                outdoor dry bulb, and return air wet bulb.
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
              data transfer from the Testo Smart app — no manual export steps needed.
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
                Download iOS Project (.tar.gz)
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
                Download Android Project (.tar.gz)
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
                Download Full Project (.tar.gz)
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
                <span className="text-muted-foreground">Testo Integration</span>
                <span className="font-medium">App2App (TJF v1.0.2)</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
