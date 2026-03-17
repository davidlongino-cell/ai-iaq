import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Package, CheckCircle, Clock, XCircle, Filter, Truck } from "lucide-react";
import type { FilterOrder } from "@shared/schema";

export default function FilterOrders() {
  const { toast } = useToast();

  const { data: orders, isLoading } = useQuery<FilterOrder[]>({
    queryKey: ["/api/filter-orders"],
    refetchInterval: 10000,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      await apiRequest("PATCH", `/api/filter-orders/${id}`, { status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/filter-orders"] });
      toast({ title: "Order updated" });
    },
  });

  const statusIcon = (status: string) => {
    switch (status) {
      case "pending": return <Clock className="w-4 h-4 text-amber-500" />;
      case "ordered": return <Truck className="w-4 h-4 text-blue-500" />;
      case "completed": return <CheckCircle className="w-4 h-4 text-emerald-500" />;
      case "cancelled": return <XCircle className="w-4 h-4 text-red-500" />;
      default: return <Clock className="w-4 h-4" />;
    }
  };

  const statusColor = (status: string) => {
    switch (status) {
      case "pending": return "bg-amber-500/10 text-amber-600 border-amber-500/30";
      case "ordered": return "bg-blue-500/10 text-blue-600 border-blue-500/30";
      case "completed": return "bg-emerald-500/10 text-emerald-600 border-emerald-500/30";
      case "cancelled": return "bg-red-500/10 text-red-600 border-red-500/30";
      default: return "";
    }
  };

  const formatDate = (date: string | Date) => {
    const d = new Date(date);
    return d.toLocaleDateString("en-US", {
      month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit",
    });
  };

  const pendingCount = orders?.filter(o => o.status === "pending").length ?? 0;

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight" data-testid="text-page-title">
              Filter Orders
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Customer filter replacement requests from the home display
            </p>
          </div>
          {pendingCount > 0 && (
            <Badge className="bg-amber-500/10 text-amber-600 border-amber-500/30 text-sm px-3 py-1" data-testid="badge-pending-count">
              <Clock className="w-3.5 h-3.5 mr-1.5" />
              {pendingCount} pending
            </Badge>
          )}
        </div>

        {isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3].map(i => (
              <Card key={i} className="animate-pulse">
                <CardContent className="p-6">
                  <div className="h-4 bg-muted rounded w-1/3 mb-3" />
                  <div className="h-3 bg-muted rounded w-1/2" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : !orders?.length ? (
          <Card>
            <CardContent className="p-12 text-center">
              <Filter className="w-12 h-12 text-muted-foreground/30 mx-auto mb-4" />
              <h3 className="text-lg font-semibold mb-1" data-testid="text-empty-state">No Filter Orders Yet</h3>
              <p className="text-sm text-muted-foreground">
                When a customer taps "Order Filter" on their home display, it will appear here.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {orders.map(order => (
              <Card key={order.id} className={order.status === "pending" ? "border-amber-500/40 shadow-amber-500/10 shadow-md" : ""} data-testid={`card-order-${order.id}`}>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-primary/10 shrink-0 mt-0.5">
                        <Package className="w-5 h-5 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold text-sm" data-testid={`text-customer-name-${order.id}`}>
                            {order.customerName || "Unknown Customer"}
                          </h3>
                          <Badge variant="outline" className={`text-[10px] ${statusColor(order.status)}`} data-testid={`badge-status-${order.id}`}>
                            {statusIcon(order.status)}
                            <span className="ml-1 capitalize">{order.status}</span>
                          </Badge>
                        </div>
                        {order.customerAddress && (
                          <p className="text-xs text-muted-foreground mt-0.5" data-testid={`text-address-${order.id}`}>
                            {order.customerAddress}
                          </p>
                        )}
                        <div className="flex items-center gap-3 mt-1 flex-wrap">
                          {order.customerPhone && (
                            <a href={`tel:${order.customerPhone}`} className="text-xs text-primary hover:underline" data-testid={`link-phone-${order.id}`}>
                              {order.customerPhone}
                            </a>
                          )}
                          {order.customerEmail && (
                            <a href={`mailto:${order.customerEmail}`} className="text-xs text-primary hover:underline" data-testid={`link-email-${order.id}`}>
                              {order.customerEmail}
                            </a>
                          )}
                        </div>
                        {order.filterSize && (
                          <p className="text-xs text-muted-foreground mt-1" data-testid={`text-filter-size-${order.id}`}>
                            Filter size: <span className="font-medium text-foreground">{order.filterSize}</span>
                          </p>
                        )}
                        <p className="text-[11px] text-muted-foreground/60 mt-1.5" data-testid={`text-date-${order.id}`}>
                          {formatDate(order.createdAt)} via {order.source === "esp32_display" ? "Home Display" : order.source}
                        </p>
                      </div>
                    </div>

                    {order.status === "pending" && (
                      <div className="flex gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs"
                          onClick={() => updateMutation.mutate({ id: order.id, status: "ordered" })}
                          disabled={updateMutation.isPending}
                          data-testid={`button-mark-ordered-${order.id}`}
                        >
                          <Truck className="w-3.5 h-3.5 mr-1" />
                          Mark Ordered
                        </Button>
                        <Button
                          size="sm"
                          className="text-xs"
                          onClick={() => updateMutation.mutate({ id: order.id, status: "completed" })}
                          disabled={updateMutation.isPending}
                          data-testid={`button-complete-${order.id}`}
                        >
                          <CheckCircle className="w-3.5 h-3.5 mr-1" />
                          Complete
                        </Button>
                      </div>
                    )}
                    {order.status === "ordered" && (
                      <Button
                        size="sm"
                        className="text-xs"
                        onClick={() => updateMutation.mutate({ id: order.id, status: "completed" })}
                        disabled={updateMutation.isPending}
                        data-testid={`button-complete-${order.id}`}
                      >
                        <CheckCircle className="w-3.5 h-3.5 mr-1" />
                        Complete
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
