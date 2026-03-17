import { useLocation, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  LayoutDashboard,
  ClipboardList,
  Gauge,
  FileText,
  Settings,
  Activity,
  Users,
  Monitor,
  Bell,
  Wind,
  Radio,
  Brain,
  Package,
} from "lucide-react";

const mainNavItems = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard },
  { title: "Active Jobs", url: "/active-jobs", icon: Radio },
  { title: "Monitoring", url: "/monitoring", icon: Monitor },
  { title: "Alerts", url: "/alerts", icon: Bell },
  { title: "Filter Orders", url: "/filter-orders", icon: Package },
];

const workNavItems = [
  { title: "Customers", url: "/customers", icon: Users },
  { title: "Test Sessions", url: "/sessions", icon: ClipboardList },
  { title: "Gauges", url: "/gauges", icon: Gauge },
  { title: "Diagnostics", url: "/diagnostics", icon: Activity },
  { title: "Reports", url: "/reports", icon: FileText },
];

const systemNavItems = [
  { title: "AI Brain", url: "/brain", icon: Brain },
  { title: "Settings", url: "/settings", icon: Settings },
];

interface DeviceStatusSummary {
  total: number;
  online: number;
  offline: number;
  offlineDevices: { id: string; name: string; customerId: string | null }[];
}

export function AppSidebar() {
  const [location] = useLocation();
  const { setOpenMobile, isMobile, setOpen } = useSidebar();

  const { data: statusSummary } = useQuery<DeviceStatusSummary>({
    queryKey: ["/api/shelly/devices/status-summary"],
    refetchInterval: 30000,
  });

  const { data: filterOrders } = useQuery<{ id: string; status: string }[]>({
    queryKey: ["/api/filter-orders"],
    refetchInterval: 15000,
  });

  const offlineCount = statusSummary?.offline ?? 0;
  const pendingFilterCount = filterOrders?.filter(o => o.status === "pending").length ?? 0;

  const handleNavClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    } else {
      setOpen(false);
    }
  };

  const renderNavItem = (item: { title: string; url: string; icon: any }) => {
    const isActive =
      item.url === "/"
        ? location === "/"
        : location.startsWith(item.url);
    const showOfflineBadge = item.title === "Monitoring" && offlineCount > 0;
    const showFilterBadge = item.title === "Filter Orders" && pendingFilterCount > 0;
    return (
      <SidebarMenuItem key={item.title}>
        <SidebarMenuButton
          asChild
          data-active={isActive}
          className={
            isActive
              ? "data-[active=true]:bg-gradient-to-r data-[active=true]:from-primary/20 data-[active=true]:to-transparent data-[active=true]:border-l-[3px] data-[active=true]:border-l-primary data-[active=true]:text-primary data-[active=true]:font-semibold data-[active=true]:rounded-l-none"
              : ""
          }
          onClick={handleNavClick}
        >
          <Link href={item.url} data-testid={`link-nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}>
            <div className="relative">
              <item.icon className="w-[18px] h-[18px]" />
              {showOfflineBadge && (
                <span className="absolute -top-1.5 -right-1.5 flex items-center justify-center min-w-[14px] h-[14px] rounded-full bg-red-500 text-[8px] font-bold text-white animate-pulse shadow-[0_0_6px_2px_rgba(239,68,68,0.5)]">
                  {offlineCount}
                </span>
              )}
              {showFilterBadge && (
                <span className="absolute -top-1.5 -right-1.5 flex items-center justify-center min-w-[14px] h-[14px] rounded-full bg-amber-500 text-[8px] font-bold text-white animate-pulse shadow-[0_0_6px_2px_rgba(245,158,11,0.5)]">
                  {pendingFilterCount}
                </span>
              )}
            </div>
            <span className="text-[13px]">{item.title}</span>
            {showOfflineBadge && (
              <span className="ml-auto flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                <span className="text-[9px] text-red-400 font-semibold">{offlineCount} offline</span>
              </span>
            )}
            {showFilterBadge && (
              <span className="ml-auto flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                <span className="text-[9px] text-amber-500 font-semibold">{pendingFilterCount} pending</span>
              </span>
            )}
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  };

  return (
    <Sidebar>
      <SidebarHeader className="px-5 pt-6 pb-5">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl overflow-hidden logo-3d flex-shrink-0">
            <img src="/logo-icon.png" alt="AI IAQ" className="w-full h-full object-cover" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight leading-tight" data-testid="text-app-title">
              AI IAQ
            </h1>
            <p className="text-[11px] text-sidebar-foreground/40 font-medium tracking-wide uppercase">
              HVAC Diagnostics
            </p>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent className="px-2">
        <SidebarGroup>
          <SidebarGroupLabel className="text-[10px] uppercase tracking-widest text-sidebar-foreground/30 font-bold px-3 mb-1">
            Overview
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="space-y-0.5">
              {mainNavItems.map(renderNavItem)}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <div className="mx-4 my-2 h-px bg-sidebar-border/50" />

        <SidebarGroup>
          <SidebarGroupLabel className="text-[10px] uppercase tracking-widest text-sidebar-foreground/30 font-bold px-3 mb-1">
            Workspace
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="space-y-0.5">
              {workNavItems.map(renderNavItem)}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <div className="mx-4 my-2 h-px bg-sidebar-border/50" />

        <SidebarGroup>
          <SidebarGroupLabel className="text-[10px] uppercase tracking-widest text-sidebar-foreground/30 font-bold px-3 mb-1">
            System
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="space-y-0.5">
              {systemNavItems.map(renderNavItem)}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="px-5 py-4 border-t border-sidebar-border/30">
        <div className="flex items-center gap-2.5">
          <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-[11px] text-sidebar-foreground/40 font-medium">
            AI IAQ by Absolute Best Air
          </span>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
