import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Brain,
  Search,
  Trash2,
  Database,
  Zap,
  ClipboardList,
  MessageSquare,
  Activity,
  ArrowLeft,
  Filter,
} from "lucide-react";
import { useState } from "react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useGoBack } from "@/hooks/use-go-back";
import { FadeIn, StaggeredList } from "@/components/ui-enhancements";

interface BrainMemory {
  id: string;
  sessionId: string | null;
  customerId: string | null;
  category: string;
  source: string;
  summary: string;
  context: any;
  systemType: string | null;
  refrigerantType: string | null;
  equipmentMake: string | null;
  equipmentModel: string | null;
  tags: string[] | null;
  createdAt: string;
}

interface BrainStats {
  totalMemories: number;
  categories: Record<string, number>;
  sources: Record<string, number>;
  systems: Record<string, number>;
}

const categoryIcons: Record<string, any> = {
  session_reading: ClipboardList,
  diagnostic_issue: Zap,
  tech_note: MessageSquare,
  live_monitoring: Activity,
};

const categoryLabels: Record<string, string> = {
  session_reading: "Session Reading",
  diagnostic_issue: "Diagnostic Issue",
  tech_note: "Tech Note",
  live_monitoring: "Live Monitoring",
};

const categoryColors: Record<string, string> = {
  session_reading: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  diagnostic_issue: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  tech_note: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
  live_monitoring: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
};

export default function BrainPage() {
  const goBack = useGoBack("/");
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);

  const { data: stats, isLoading: statsLoading } = useQuery<BrainStats>({
    queryKey: ["/api/brain/stats"],
  });

  const { data: memories, isLoading: memoriesLoading } = useQuery<BrainMemory[]>({
    queryKey: [search ? "/api/brain/search" : "/api/brain/memories", search],
    queryFn: async () => {
      const url = search
        ? `/api/brain/search?q=${encodeURIComponent(search)}`
        : `/api/brain/memories?limit=100${categoryFilter ? `&category=${categoryFilter}` : ""}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Failed to load");
      return res.json();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/brain/memories/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/brain/memories"] });
      queryClient.invalidateQueries({ queryKey: ["/api/brain/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/brain/search"] });
      toast({ title: "Memory removed" });
    },
  });

  const filtered = memories?.filter(m => !categoryFilter || m.category === categoryFilter) ?? [];

  return (
    <div className="h-full overflow-auto">
      <div className="p-6 max-w-4xl mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={goBack} data-testid="button-back">
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight flex items-center gap-2" data-testid="text-brain-title">
                <Brain className="w-6 h-6 text-violet-500" />
                AI Brain
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Your proprietary HVAC knowledge base — learns from every job
              </p>
            </div>
          </div>
          <Badge variant="outline" className="gap-1.5" data-testid="badge-memory-count">
            <Database className="w-3 h-3" />
            {stats?.totalMemories ?? 0} memories
          </Badge>
        </div>

        {statsLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-20 rounded-xl" />)}
          </div>
        ) : stats && (
          <FadeIn>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="brain-stats">
              {Object.entries(stats.categories).map(([cat, count]) => {
                const Icon = categoryIcons[cat] || Database;
                const label = categoryLabels[cat] || cat;
                const colorClass = categoryColors[cat] || "bg-muted text-muted-foreground";
                return (
                  <Card
                    key={cat}
                    className={`cursor-pointer transition-all ${categoryFilter === cat ? "ring-2 ring-violet-500 shadow-lg" : "hover:shadow-md"}`}
                    onClick={() => setCategoryFilter(categoryFilter === cat ? null : cat)}
                    data-testid={`card-stat-${cat}`}
                  >
                    <CardContent className="p-3">
                      <div className="flex items-center gap-2">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${colorClass}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="text-lg font-bold">{count}</p>
                          <p className="text-[10px] text-muted-foreground leading-tight">{label}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </FadeIn>
        )}

        {stats && Object.keys(stats.systems).length > 0 && (
          <FadeIn delay={100}>
            <div className="flex flex-wrap gap-2">
              <span className="text-xs text-muted-foreground self-center">Systems learned:</span>
              {Object.entries(stats.systems).map(([sys, count]) => (
                <Badge key={sys} variant="secondary" className="text-[10px]" data-testid={`badge-system-${sys}`}>
                  {sys} ({count})
                </Badge>
              ))}
            </div>
          </FadeIn>
        )}

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search memories... (e.g. 'low superheat', 'Carrier', 'R-410A')"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9"
            data-testid="input-search-brain"
          />
        </div>

        {categoryFilter && (
          <div className="flex items-center gap-2">
            <Filter className="w-3 h-3 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">Filtered by:</span>
            <Badge variant="secondary" className="gap-1">
              {categoryLabels[categoryFilter] || categoryFilter}
              <button onClick={() => setCategoryFilter(null)} className="ml-1 hover:text-destructive">×</button>
            </Badge>
          </div>
        )}

        {memoriesLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => <Skeleton key={i} className="h-24 rounded-lg" />)}
          </div>
        ) : filtered.length > 0 ? (
          <StaggeredList staggerMs={40}>
            {filtered.map(memory => {
              const Icon = categoryIcons[memory.category] || Database;
              const colorClass = categoryColors[memory.category] || "bg-muted text-muted-foreground";
              return (
                <Card key={memory.id} className="overflow-hidden" data-testid={`memory-${memory.id}`}>
                  <CardContent className="p-3">
                    <div className="flex items-start gap-3">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${colorClass}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="text-xs font-medium">{categoryLabels[memory.category] || memory.category}</span>
                          {memory.systemType && <Badge variant="outline" className="text-[9px]">{memory.systemType}</Badge>}
                          {memory.refrigerantType && <Badge variant="outline" className="text-[9px]">{memory.refrigerantType}</Badge>}
                          {memory.equipmentMake && <Badge variant="outline" className="text-[9px]">{memory.equipmentMake} {memory.equipmentModel}</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
                          {memory.summary}
                        </p>
                        <div className="flex items-center justify-between mt-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-muted-foreground">
                              {new Date(memory.createdAt).toLocaleDateString()} {new Date(memory.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </span>
                            {memory.tags?.map(tag => (
                              <span key={tag} className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">{tag}</span>
                            ))}
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-muted-foreground hover:text-destructive"
                            onClick={() => deleteMutation.mutate(memory.id)}
                            data-testid={`button-delete-memory-${memory.id}`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </StaggeredList>
        ) : (
          <FadeIn>
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Brain className="w-12 h-12 text-muted-foreground/30 mb-4" />
                <p className="text-muted-foreground font-medium">
                  {search ? "No memories match your search" : "No memories yet"}
                </p>
                <p className="text-sm text-muted-foreground/70 mt-1 text-center max-w-sm">
                  {search
                    ? "Try different keywords"
                    : "Complete diagnostic sessions to start building your AI knowledge base. Every session, reading, and tech note feeds the brain."
                  }
                </p>
              </CardContent>
            </Card>
          </FadeIn>
        )}
      </div>
    </div>
  );
}
