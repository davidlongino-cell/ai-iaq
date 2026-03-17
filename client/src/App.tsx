import { Switch, Route, useLocation } from "wouter";
import { queryClient, resolveUrl } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeProvider, useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import { Moon, Sun, AlertTriangle, RefreshCw, Home, Loader2, LogOut } from "lucide-react";
import { MasterSearch } from "@/components/master-search";
import { OfflineIndicator } from "@/components/offline-indicator";
import { Component, type ErrorInfo, type ReactNode, lazy, Suspense, useEffect, createContext, useContext } from "react";
import { startAutoSync } from "@/lib/offline-sync";
import LoginPage from "@/pages/login";

const Dashboard = lazy(() => import("@/pages/dashboard"));
const Sessions = lazy(() => import("@/pages/sessions"));
const SessionDetail = lazy(() => import("@/pages/session-detail"));
const Diagnostics = lazy(() => import("@/pages/diagnostics"));
const Reports = lazy(() => import("@/pages/reports"));
const ReportDetail = lazy(() => import("@/pages/report-detail"));
const ReportEdit = lazy(() => import("@/pages/report-edit"));
const Settings = lazy(() => import("@/pages/settings"));
const Gauges = lazy(() => import("@/pages/gauges"));
const LiveView = lazy(() => import("@/pages/live-view"));
const Customers = lazy(() => import("@/pages/customers"));
const CustomerDetail = lazy(() => import("@/pages/customer-detail"));
const Monitoring = lazy(() => import("@/pages/monitoring"));
const DeviceMonitor = lazy(() => import("@/pages/device-monitor"));
const Alerts = lazy(() => import("@/pages/alerts"));
const ActiveJobs = lazy(() => import("@/pages/active-jobs"));
const BrainPage = lazy(() => import("@/pages/brain"));
const Readings = lazy(() => import("@/pages/readings"));
const FilterOrders = lazy(() => import("@/pages/filter-orders"));
const NotFound = lazy(() => import("@/pages/not-found"));

interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: string;
}

const AuthContext = createContext<{ user: AuthUser | null; logout: () => void }>({ user: null, logout: () => {} });
export function useAuth() { return useContext(AuthContext); }

function PageLoader() {
  return (
    <div className="flex items-center justify-center h-full min-h-[200px]">
      <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
    </div>
  );
}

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
    <Suspense fallback={<PageLoader />}>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/sessions" component={Sessions} />
        <Route path="/sessions/:id" component={SessionDetail} />
        <Route path="/active-jobs" component={ActiveJobs} />
        <Route path="/brain" component={BrainPage} />
        <Route path="/monitoring" component={Monitoring} />
        <Route path="/monitoring/:id" component={DeviceMonitor} />
        <Route path="/alerts" component={Alerts} />
        <Route path="/customers" component={Customers} />
        <Route path="/customers/:id" component={CustomerDetail} />
        <Route path="/readings" component={Readings} />
        <Route path="/filter-orders" component={FilterOrders} />
        <Route path="/gauges" component={Gauges} />
        <Route path="/diagnostics" component={Diagnostics} />
        <Route path="/reports" component={Reports} />
        <Route path="/reports/:id" component={ReportDetail} />
        <Route path="/reports/:id/edit" component={ReportEdit} />
        <Route path="/settings" component={Settings} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function HomeButton() {
  const [, navigate] = useLocation();
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-10 w-10 shrink-0"
      onClick={() => navigate("/")}
      data-testid="button-home"
    >
      <Home className="h-5 w-5" />
    </Button>
  );
}

function LogoutButton() {
  const { logout, user } = useAuth();
  return (
    <div className="flex items-center gap-1">
      {user && (
        <span className="text-[10px] text-muted-foreground hidden sm:inline" data-testid="text-logged-in-user">
          {user.displayName}
        </span>
      )}
      <Button variant="ghost" size="icon" onClick={logout} title="Sign Out" data-testid="button-logout">
        <LogOut className="w-4 h-4" />
      </Button>
    </div>
  );
}

function AppLayout() {
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  useEffect(() => {
    startAutoSync();
  }, []);

  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex h-screen w-full">
        <AppSidebar />
        <div className="flex flex-col flex-1 min-w-0">
          <header className="flex items-center gap-2 p-2 border-b shrink-0" style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
            <HomeButton />
            <SidebarTrigger data-testid="button-sidebar-toggle" />
            <MasterSearch />
            <ThemeToggle />
            <LogoutButton />
          </header>
          <OfflineIndicator />
          <main className="flex-1 overflow-auto">
            <Router />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function AuthenticatedApp() {
  const { data: user, isLoading, refetch } = useQuery<AuthUser | null>({
    queryKey: ["/api/auth/me"],
    retry: false,
    queryFn: async () => {
      const res = await fetch(resolveUrl("/api/auth/me"), { credentials: "include" });
      if (res.status === 401) return null;
      if (!res.ok) return null;
      return res.json();
    },
  });

  const logout = async () => {
    await fetch(resolveUrl("/api/auth/logout"), { method: "POST", credentials: "include" });
    queryClient.clear();
    refetch();
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!user || !user.id) {
    return <LoginPage onLogin={() => refetch()} />;
  }

  return (
    <AuthContext.Provider value={{ user, logout }}>
      <AppLayout />
    </AuthContext.Provider>
  );
}

function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <Suspense fallback={<PageLoader />}>
              <Switch>
                <Route path="/live/:token" component={LiveView} />
                <Route>{() => <AuthenticatedApp />}</Route>
              </Switch>
            </Suspense>
            <Toaster />
          </TooltipProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}

export default App;
