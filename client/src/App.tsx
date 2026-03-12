import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeProvider, useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import { Moon, Sun, AlertTriangle, RefreshCw, Home } from "lucide-react";
import { MasterSearch } from "@/components/master-search";
import { Component, type ErrorInfo, type ReactNode } from "react";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import Sessions from "@/pages/sessions";
import SessionDetail from "@/pages/session-detail";
import Readings from "@/pages/readings";
import Diagnostics from "@/pages/diagnostics";
import Reports from "@/pages/reports";
import ReportDetail from "@/pages/report-detail";
import ReportEdit from "@/pages/report-edit";
import Settings from "@/pages/settings";
import Gauges from "@/pages/gauges";
import LiveView from "@/pages/live-view";
import Customers from "@/pages/customers";
import CustomerDetail from "@/pages/customer-detail";
import Monitoring from "@/pages/monitoring";
import DeviceMonitor from "@/pages/device-monitor";
import Alerts from "@/pages/alerts";

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: Error | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[HVAC Pro] React error caught by boundary:", error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex items-center justify-center h-screen bg-background">
          <div className="text-center p-8 max-w-md">
            <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-4" />
            <h2 className="text-lg font-semibold mb-2">Something went wrong</h2>
            <p className="text-sm text-muted-foreground mb-4">{this.state.error?.message || "An unexpected error occurred"}</p>
            <Button onClick={() => { this.setState({ hasError: false, error: null }); window.location.href = "/"; }} data-testid="button-error-recover">
              <RefreshCw className="w-4 h-4 mr-2" />
              Return to Dashboard
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  return (
    <Button variant="ghost" size="icon" onClick={toggleTheme} data-testid="button-theme-toggle">
      {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
    </Button>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/sessions" component={Sessions} />
      <Route path="/sessions/:id" component={SessionDetail} />
      <Route path="/monitoring" component={Monitoring} />
      <Route path="/monitoring/:id" component={DeviceMonitor} />
      <Route path="/alerts" component={Alerts} />
      <Route path="/customers" component={Customers} />
      <Route path="/customers/:id" component={CustomerDetail} />
      <Route path="/readings" component={Readings} />
      <Route path="/gauges" component={Gauges} />
      <Route path="/diagnostics" component={Diagnostics} />
      <Route path="/reports" component={Reports} />
      <Route path="/reports/:id" component={ReportDetail} />
      <Route path="/reports/:id/edit" component={ReportEdit} />
      <Route path="/settings" component={Settings} />
      <Route component={NotFound} />
    </Switch>
  );
}

function HomeButton() {
  const [, navigate] = useLocation();
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-8 w-8 shrink-0"
      onClick={() => navigate("/")}
      data-testid="button-home"
    >
      <Home className="h-4 w-4" />
    </Button>
  );
}

function AppLayout() {
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex h-screen w-full">
        <AppSidebar />
        <div className="flex flex-col flex-1 min-w-0">
          <header className="flex items-center gap-2 p-2 border-b shrink-0">
            <HomeButton />
            <SidebarTrigger data-testid="button-sidebar-toggle" />
            <MasterSearch />
            <ThemeToggle />
          </header>
          <main className="flex-1 overflow-auto">
            <Router />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <Switch>
              <Route path="/live/:token" component={LiveView} />
              <Route>{() => <AppLayout />}</Route>
            </Switch>
            <Toaster />
          </TooltipProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}

export default App;
