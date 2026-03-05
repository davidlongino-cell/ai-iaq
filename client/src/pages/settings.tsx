import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useTheme } from "@/components/theme-provider";
import { Moon, Sun, Info, Thermometer, Activity } from "lucide-react";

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
            <CardTitle className="text-sm">Testo Integration</CardTitle>
          </CardHeader>
          <CardContent className="pb-4 space-y-3">
            <div className="flex items-start gap-3 p-3 rounded-md bg-muted/30">
              <Info className="w-4 h-4 text-primary mt-0.5 shrink-0" />
              <div className="text-sm">
                <p className="font-medium">Testo Smart App Integration</p>
                <p className="text-muted-foreground mt-1">
                  This application supports importing data from Testo Smart instruments. The Testo Smart app
                  uses URI scheme <code className="text-xs bg-muted px-1 py-0.5 rounded">testosmartprobes://</code> to
                  communicate measurement data.
                </p>
                <p className="text-muted-foreground mt-2">
                  To import data, paste the base64-encoded JSON payload from the Testo callback into the
                  import field on the Live Readings page.
                </p>
              </div>
            </div>
            <Separator />
            <div className="text-sm space-y-2">
              <p className="font-medium">Supported Testo Apps:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30">
                  <Thermometer className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs">testo Smart (<code>testosmartprobes://</code>)</span>
                </div>
                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30">
                  <Activity className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs">testo 400 (<code>testosmartprobes://</code>)</span>
                </div>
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
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
