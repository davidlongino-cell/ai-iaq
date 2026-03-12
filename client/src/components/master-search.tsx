import { useState, useRef, useEffect, useCallback } from "react";
import { useLocation } from "wouter";
import { Search, Users, ClipboardList, FileText, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { resolveUrl } from "@/lib/queryClient";

interface SearchResult {
  customers: { id: string; name: string; address: string | null; type: "customer" }[];
  sessions: { id: string; name: string; customerName: string | null; status: string; type: "session" }[];
  reports: { id: string; title: string; type: "report" }[];
}

export function MasterSearch() {
  const [, navigate] = useLocation();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  const search = useCallback(async (q: string) => {
    if (q.length < 2) {
      setResults(null);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(resolveUrl(`/api/search?q=${encodeURIComponent(q)}`));
      const data = await res.json();
      setResults(data);
      setOpen(true);
    } catch {
      setResults(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleChange = (val: string) => {
    setQuery(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(val), 250);
  };

  const handleSelect = (path: string) => {
    setOpen(false);
    setQuery("");
    setResults(null);
    navigate(path);
  };

  const clear = () => {
    setQuery("");
    setResults(null);
    setOpen(false);
  };

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  const totalResults = results
    ? results.customers.length + results.sessions.length + results.reports.length
    : 0;

  return (
    <div ref={containerRef} className="relative flex-1 max-w-md" data-testid="master-search">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <Input
          placeholder="Search customers, sessions, reports..."
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => { if (results && query.length >= 2) setOpen(true); }}
          className="pl-9 pr-8 h-8 text-sm"
          data-testid="input-master-search"
        />
        {query && (
          <button
            onClick={clear}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            data-testid="button-clear-search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && results && query.length >= 2 && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-popover border rounded-lg shadow-lg z-50 max-h-80 overflow-auto" data-testid="search-results-dropdown">
          {totalResults === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">
              No results for "{query}"
            </div>
          ) : (
            <>
              {results.customers.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider bg-muted/50">
                    Customers
                  </div>
                  {results.customers.map((c) => (
                    <button
                      key={c.id}
                      className="w-full px-3 py-2 flex items-center gap-2 hover:bg-accent text-left text-sm transition-colors"
                      onClick={() => handleSelect(`/customers/${c.id}`)}
                      data-testid={`search-result-customer-${c.id}`}
                    >
                      <Users className="w-4 h-4 text-blue-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{c.name}</div>
                        {c.address && <div className="text-xs text-muted-foreground truncate">{c.address}</div>}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {results.sessions.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider bg-muted/50">
                    Sessions
                  </div>
                  {results.sessions.map((s) => (
                    <button
                      key={s.id}
                      className="w-full px-3 py-2 flex items-center gap-2 hover:bg-accent text-left text-sm transition-colors"
                      onClick={() => handleSelect(`/sessions/${s.id}`)}
                      data-testid={`search-result-session-${s.id}`}
                    >
                      <ClipboardList className="w-4 h-4 text-emerald-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{s.name}</div>
                        <div className="text-xs text-muted-foreground truncate">
                          {s.customerName && `${s.customerName} · `}
                          <span className={s.status === "active" ? "text-emerald-600" : "text-muted-foreground"}>{s.status}</span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {results.reports.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider bg-muted/50">
                    Reports
                  </div>
                  {results.reports.map((r) => (
                    <button
                      key={r.id}
                      className="w-full px-3 py-2 flex items-center gap-2 hover:bg-accent text-left text-sm transition-colors"
                      onClick={() => handleSelect(`/reports/${r.id}`)}
                      data-testid={`search-result-report-${r.id}`}
                    >
                      <FileText className="w-4 h-4 text-amber-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{r.title}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
