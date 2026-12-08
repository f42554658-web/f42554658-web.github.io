import { useEffect, useMemo, useState } from "react";
import { Search, UserCheck } from "lucide-react";
import { listServants, listStudents, type Servant, type Student } from "@/lib/db";
import { useI18n } from "@/lib/i18n";

interface Props {
  kind: "students" | "servants";
  excludeIds: Set<string>;
  onConfirm: (person: { id: string; name: string; stage: string }) => void;
}

export function ManualAttendance({ kind, excludeIds, onConfirm }: Props) {
  const { t } = useI18n();
  const [roster, setRoster] = useState<Array<Student | Servant>>([]);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Student | Servant | null>(null);

  useEffect(() => {
    (async () => {
      setRoster(kind === "students" ? await listStudents() : await listServants());
    })();
  }, [kind]);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [];
    return roster
      .filter((r) => {
        const stage = "stage" in r ? r.stage || "" : "";
        return (
          r.id.toLowerCase().includes(term) ||
          r.name.toLowerCase().includes(term) ||
          (r.phone || "").toLowerCase().includes(term) ||
          (r.address || "").toLowerCase().includes(term) ||
          stage.toLowerCase().includes(term)
        );
      })
      .slice(0, 8);
  }, [q, roster]);

  function confirm() {
    if (!selected) return;
    const stage = "stage" in selected ? selected.stage || "" : "";
    onConfirm({ id: selected.id, name: selected.name, stage });
    setSelected(null);
    setQ("");
  }

  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
      <p className="text-xs font-semibold text-muted-foreground">
        {t("manual_lookup")}
      </p>
      <div className="relative">
        <Search className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setSelected(null); }}
          placeholder={t("manual_search_ph")}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 pe-9 text-sm"
        />
      </div>
      {q && !selected && (
        <ul className="max-h-56 overflow-y-auto divide-y divide-border rounded-lg border border-border">
          {results.length === 0 ? (
            <li className="px-3 py-2 text-center text-xs text-muted-foreground">
              {t("no_results")}
            </li>
          ) : (
            results.map((r) => {
              const stage = "stage" in r ? r.stage || "" : "";
              const already = excludeIds.has(r.id);
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    disabled={already}
                    onClick={() => setSelected(r)}
                    className="flex w-full items-center justify-between px-3 py-2 text-start text-sm hover:bg-accent disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{r.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        #{r.id}{stage ? ` · ${stage}` : ""}{r.phone ? ` · ${r.phone}` : ""}
                      </p>
                    </div>
                    {already && (
                      <span className="ms-2 shrink-0 text-[10px] text-muted-foreground">✓</span>
                    )}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
      {selected && (
        <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
          <div>
            <p className="text-sm font-semibold">{selected.name}</p>
            <p className="text-xs text-muted-foreground">
              #{selected.id}
              {"stage" in selected && selected.stage ? ` · ${selected.stage}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={confirm}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
          >
            <UserCheck className="h-4 w-4" /> {t("confirm_attendance")}
          </button>
        </div>
      )}
    </div>
  );
}
