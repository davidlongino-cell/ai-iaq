import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/status-badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  ArrowLeft,
  MapPin,
  Phone,
  Mail,
  Wrench,
  ClipboardList,
  FileText,
  Edit,
  Save,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Calendar,
  Loader2,
  Trash2,
} from "lucide-react";
import type { Customer, Equipment, TestSession, Report } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useState } from "react";

function WarrantyBadge({ equipId }: { equipId: string }) {
  const { data: warranty, isLoading } = useQuery<any>({
    queryKey: ["/api/equipment", equipId, "warranty"],
    queryFn: async () => {
      const res = await fetch(`/api/equipment/${equipId}/warranty`);
      return res.json();
    },
  });

  if (isLoading) return <Loader2 className="w-3 h-3 animate-spin" />;
  if (!warranty) return null;

  if (warranty.warrantyStatus === "active") {
    return (
      <div className="space-y-1">
        <Badge className="bg-green-500/10 text-green-600 border-green-500/30 gap-1" data-testid={`badge-warranty-${equipId}`}>
          <ShieldCheck className="w-3 h-3" /> Warranty Active
        </Badge>
        <div className="text-xs text-muted-foreground space-y-0.5 pl-1">
          {warranty.partsWarranty && (
            <p>Parts: {warranty.partsWarranty.remainingYears > 0 ? `${warranty.partsWarranty.remainingYears}yr remaining` : "Expired"} ({warranty.partsWarranty.totalYears}yr total)</p>
          )}
          {warranty.compressorWarranty && (
            <p>Compressor: {warranty.compressorWarranty.remainingYears > 0 ? `${warranty.compressorWarranty.remainingYears}yr remaining` : "Expired"} ({warranty.compressorWarranty.totalYears}yr total)</p>
          )}
          {warranty.heatExchangerWarranty && (
            <p>Heat Exchanger: {warranty.heatExchangerWarranty.remainingYears > 0 ? `${warranty.heatExchangerWarranty.remainingYears}yr remaining` : "Expired"} ({warranty.heatExchangerWarranty.totalYears}yr total)</p>
          )}
          <p className="text-[10px] italic">{warranty.note}</p>
        </div>
      </div>
    );
  }

  if (warranty.warrantyStatus === "expired") {
    return (
      <div>
        <Badge variant="destructive" className="gap-1" data-testid={`badge-warranty-${equipId}`}>
          <ShieldAlert className="w-3 h-3" /> Warranty Expired
        </Badge>
        <p className="text-xs text-muted-foreground mt-1">{warranty.message}</p>
      </div>
    );
  }

  return (
    <Badge variant="secondary" className="gap-1" data-testid={`badge-warranty-${equipId}`}>
      <ShieldQuestion className="w-3 h-3" /> {warranty.message || "Warranty Unknown"}
    </Badge>
  );
}

export default function CustomerDetail() {
  const params = useParams<{ id: string }>();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState<Partial<Customer>>({});
  const [addEquipOpen, setAddEquipOpen] = useState(false);
  const [newEquip, setNewEquip] = useState({ unitType: "outdoor", make: "", model: "", serial: "" });

  const { data: customer, isLoading } = useQuery<Customer>({
    queryKey: ["/api/customers", params.id],
  });

  const { data: equipmentList } = useQuery<Equipment[]>({
    queryKey: ["/api/customers", params.id, "equipment"],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${params.id}/equipment`);
      return res.json();
    },
    enabled: !!params.id,
  });

  const { data: sessions } = useQuery<TestSession[]>({
    queryKey: ["/api/customers", params.id, "sessions"],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${params.id}/sessions`);
      return res.json();
    },
    enabled: !!params.id,
  });

  const { data: allReports } = useQuery<Report[]>({
    queryKey: ["/api/reports"],
  });

  const updateMutation = useMutation({
    mutationFn: async (data: Partial<Customer>) => {
      const res = await apiRequest("PATCH", `/api/customers/${params.id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers", params.id] });
      toast({ title: "Customer Updated" });
      setEditing(false);
    },
  });

  const addEquipMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", `/api/customers/${params.id}/equipment`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers", params.id, "equipment"] });
      toast({ title: "Equipment Added" });
      setAddEquipOpen(false);
      setNewEquip({ unitType: "outdoor", make: "", model: "", serial: "" });
    },
  });

  const deleteEquipMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/equipment/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers", params.id, "equipment"] });
      toast({ title: "Equipment Removed" });
    },
  });

  const customerReports = allReports?.filter(r =>
    sessions?.some(s => s.id === r.sessionId)
  ) || [];

  

  if (isLoading) {
    return (
      <div className="p-4 max-w-4xl mx-auto space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="p-4 text-center">
        <p className="text-muted-foreground">Customer not found</p>
        <Link href="/customers"><Button variant="link">Back to Customers</Button></Link>
      </div>
    );
  }

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/customers">
          <Button variant="ghost" size="icon" data-testid="button-back-customers">
            <ArrowLeft className="w-4 h-4" />
          </Button>
        </Link>
        <h1 className="text-xl font-bold flex-1" data-testid="text-customer-name">{customer.name}</h1>
        {!editing ? (
          <Button variant="outline" size="sm" onClick={() => { setEditing(true); setEditData(customer); }} data-testid="button-edit-customer">
            <Edit className="w-4 h-4 mr-1" /> Edit
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button size="sm" onClick={() => updateMutation.mutate(editData)} disabled={updateMutation.isPending} data-testid="button-save-customer-edit">
              <Save className="w-4 h-4 mr-1" /> Save
            </Button>
            <Button variant="outline" size="sm" onClick={() => setEditing(false)} data-testid="button-cancel-edit">Cancel</Button>
          </div>
        )}
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Customer Information</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {editing ? (
            <div className="space-y-3">
              <div>
                <label className="text-xs text-muted-foreground">Name</label>
                <Input value={editData.name || ""} onChange={e => setEditData({ ...editData, name: e.target.value })} data-testid="input-edit-name" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Address</label>
                <Input value={editData.address || ""} onChange={e => setEditData({ ...editData, address: e.target.value })} data-testid="input-edit-address" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground">Phone</label>
                  <Input value={editData.phone || ""} onChange={e => setEditData({ ...editData, phone: e.target.value })} data-testid="input-edit-phone" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Email</label>
                  <Input value={editData.email || ""} onChange={e => setEditData({ ...editData, email: e.target.value })} data-testid="input-edit-email" />
                </div>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Notes</label>
                <Textarea value={editData.notes || ""} onChange={e => setEditData({ ...editData, notes: e.target.value })} rows={2} data-testid="input-edit-notes" />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {customer.address && (
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-muted-foreground mt-0.5" />
                  <span className="text-sm" data-testid="text-customer-address">{customer.address}</span>
                </div>
              )}
              {customer.phone && (
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-muted-foreground" />
                  <a href={`tel:${customer.phone}`} className="text-sm text-primary hover:underline" data-testid="text-customer-phone">{customer.phone}</a>
                </div>
              )}
              {customer.email && (
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-muted-foreground" />
                  <a href={`mailto:${customer.email}`} className="text-sm text-primary hover:underline" data-testid="text-customer-email">{customer.email}</a>
                </div>
              )}
              {customer.notes && (
                <p className="text-sm text-muted-foreground italic" data-testid="text-customer-notes">{customer.notes}</p>
              )}
              {!customer.address && !customer.phone && !customer.email && (
                <p className="text-sm text-muted-foreground">No contact information added yet.</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {customer.address && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2"><MapPin className="w-4 h-4" /> Location</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg overflow-hidden" data-testid="customer-map">
              <img
                src={`/api/static-map?address=${encodeURIComponent(customer.address)}`}
                alt="Customer location map"
                className="w-full h-[200px] object-cover"
              />
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-2"><Wrench className="w-4 h-4" /> Equipment ({equipmentList?.length || 0})</CardTitle>
            <Dialog open={addEquipOpen} onOpenChange={setAddEquipOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm" data-testid="button-add-equipment">
                  <Plus className="w-3 h-3 mr-1" /> Add
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Add Equipment</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-muted-foreground">Unit Type</label>
                    <select
                      className="w-full border rounded-md px-3 py-2 text-sm"
                      value={newEquip.unitType}
                      onChange={e => setNewEquip({ ...newEquip, unitType: e.target.value })}
                      data-testid="select-equip-type"
                    >
                      <option value="outdoor">Outdoor Unit</option>
                      <option value="indoor">Indoor Unit</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Manufacturer</label>
                    <Input value={newEquip.make} onChange={e => setNewEquip({ ...newEquip, make: e.target.value })} placeholder="e.g. Trane, Carrier" data-testid="input-equip-make" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Model</label>
                    <Input value={newEquip.model} onChange={e => setNewEquip({ ...newEquip, model: e.target.value })} placeholder="Model number" data-testid="input-equip-model" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">Serial</label>
                    <Input value={newEquip.serial} onChange={e => setNewEquip({ ...newEquip, serial: e.target.value })} placeholder="Serial number" data-testid="input-equip-serial" />
                  </div>
                  <Button className="w-full" onClick={() => addEquipMutation.mutate(newEquip)} disabled={addEquipMutation.isPending} data-testid="button-save-equipment">
                    {addEquipMutation.isPending ? "Adding..." : "Add Equipment"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </CardHeader>
        <CardContent>
          {(!equipmentList || equipmentList.length === 0) ? (
            <p className="text-sm text-muted-foreground text-center py-4" data-testid="text-no-equipment">
              No equipment registered. Equipment is automatically added when you complete a session with scanned nameplates.
            </p>
          ) : (
            <div className="space-y-3">
              {equipmentList.map(eq => {
                const specs = (eq.specs || {}) as any;
                return (
                  <div key={eq.id} className="border rounded-lg p-3 space-y-2" data-testid={`card-equipment-${eq.id}`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px]">{eq.unitType === "indoor" ? "Indoor" : "Outdoor"}</Badge>
                        <span className="font-semibold text-sm">{eq.make || "Unknown"}</span>
                      </div>
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive" onClick={() => deleteEquipMutation.mutate(eq.id)} data-testid={`button-delete-equip-${eq.id}`}>
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-xs">
                      {eq.model && <div><span className="text-muted-foreground">Model:</span> {eq.model}</div>}
                      {eq.serial && <div><span className="text-muted-foreground">Serial:</span> {eq.serial}</div>}
                      {specs.refrigerantType && <div><span className="text-muted-foreground">Refrigerant:</span> {specs.refrigerantType}</div>}
                      {specs.tonnage && <div><span className="text-muted-foreground">Tonnage:</span> {specs.tonnage}</div>}
                      {specs.voltage && <div><span className="text-muted-foreground">Voltage:</span> {specs.voltage}</div>}
                      {specs.seerRating && <div><span className="text-muted-foreground">SEER:</span> {specs.seerRating}</div>}
                      {specs.rla && <div><span className="text-muted-foreground">RLA:</span> {specs.rla}</div>}
                      {specs.lra && <div><span className="text-muted-foreground">LRA:</span> {specs.lra}</div>}
                      {specs.yearManufactured && <div><span className="text-muted-foreground">Year:</span> {specs.yearManufactured}</div>}
                      {specs.minCircuitAmpacity && <div><span className="text-muted-foreground">MCA:</span> {specs.minCircuitAmpacity}</div>}
                      {specs.maxFuseSize && <div><span className="text-muted-foreground">Max Fuse:</span> {specs.maxFuseSize}</div>}
                    </div>
                    <WarrantyBadge equipId={eq.id} />
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2"><ClipboardList className="w-4 h-4" /> Service History ({sessions?.length || 0})</CardTitle>
        </CardHeader>
        <CardContent>
          {(!sessions || sessions.length === 0) ? (
            <p className="text-sm text-muted-foreground text-center py-4" data-testid="text-no-sessions">No service sessions yet.</p>
          ) : (
            <div className="space-y-2">
              {sessions.map(s => (
                <Link key={s.id} href={`/sessions/${s.id}`}>
                  <div className="border rounded-lg p-3 cursor-pointer hover:bg-accent/50 transition-colors flex items-center justify-between" data-testid={`card-session-${s.id}`}>
                    <div>
                      <p className="font-medium text-sm">{s.name}</p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Calendar className="w-3 h-3" />
                        {new Date(s.createdAt).toLocaleDateString()}
                        <span>·</span>
                        <span>{s.systemType}</span>
                        <span>·</span>
                        <span>{s.refrigerantType}</span>
                      </div>
                    </div>
                    <StatusBadge status={s.status === "active" ? "info" : s.status === "completed" ? "pass" : "warning"} label={s.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {customerReports.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2"><FileText className="w-4 h-4" /> Reports ({customerReports.length})</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {customerReports.map(r => (
                <Link key={r.id} href={`/reports/${r.id}`}>
                  <div className="border rounded-lg p-3 cursor-pointer hover:bg-accent/50 transition-colors flex items-center justify-between" data-testid={`card-report-${r.id}`}>
                    <div>
                      <p className="font-medium text-sm">{r.title}</p>
                      <p className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleDateString()}</p>
                    </div>
                    <StatusBadge status={r.overallStatus === "pass" ? "pass" : r.overallStatus === "fail" ? "fail" : "warning"} label={r.overallStatus} />
                  </div>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
