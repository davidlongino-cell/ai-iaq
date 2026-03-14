import { useLocation, Link } from "wouter";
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
} from "lucide-react";
import { UpdateDot } from "@/components/ui-enhancements";

const UPDATED_PAGES = ["/", "/sessions", "/reports", "/customers", "/diagnostics", "/settings"];

const navItems = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard },
  { title: "Active Jobs", url: "/active-jobs", icon: Radio },
  { title: "Monitoring", url: "/monitoring", icon: Monitor },
  { title: "Alerts", url: "/alerts", icon: Bell },
  { title: "Customers", url: "/customers", icon: Users },
  { title: "Test Sessions", url: "/sessions", icon: ClipboardList },
  { title: "Gauges", url: "/gauges", icon: Gauge },
  { title: "Diagnostics", url: "/diagnostics", icon: Activity },
  { title: "Reports", url: "/reports", icon: FileText },
  { title: "Settings", url: "/settings", icon: Settings },
];

export function AppSidebar() {
  const [location] = useLocation();
  const { setOpenMobile, isMobile, setOpen } = useSidebar();

  const handleNavClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    } else {
      setOpen(false);
    }
  };

  return (
    <Sidebar>
      <SidebarHeader className="p-5 pb-4">
        <div className="flex items-center gap-3">
          <img src="/logo-icon.png" alt="AI IAQ" className="w-10 h-10 rounded-xl shadow-md" />
          <div>
            <h1 className="text-lg font-bold tracking-tight" data-testid="text-app-title">
              AI IAQ
            </h1>
            <p className="text-[11px] text-sidebar-foreground/50 font-medium">HVAC Diagnostics</p>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => {
                const isActive =
                  item.url === "/"
                    ? location === "/"
                    : location.startsWith(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      data-active={isActive}
                      className="data-[active=true]:bg-sidebar-accent"
                      onClick={handleNavClick}
                    >
                      <Link href={item.url} data-testid={`link-nav-${item.title.toLowerCase().replace(/\s+/g, '-')}`}>
                        <div className="relative">
                          <item.icon className="w-4 h-4" />
                          {UPDATED_PAGES.includes(item.url) && (
                            <span className="absolute -top-1.5 -right-1.5 flex h-2 w-2">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                              <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
                            </span>
                          )}
                        </div>
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Activity className="w-3 h-3" />
          <span>AI IAQ by Absolute Best Air</span>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
