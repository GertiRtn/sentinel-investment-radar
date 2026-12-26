"use client";
import { AlertTriangle, ExternalLink } from "lucide-react";

type Source = { form: string | null; filed: string | null; accession: string | null; tag: string | null; url: string | null };
type View = { version: string; period: string | null; checkedWith: string; flags: { id: string; text: string; sources: Source[] }[]; notRun: { id: string; reason: string | null }[]; note: string } | null | undefined;

/** Data checks (data-checks-v1): a plain line per flag, the filing it points at, and the version. Display only. */
export function DataChecks({ v }: { v: View }) {
  if (!v) return null;
  if (!v.period) return <p className="text-xs text-muted-foreground">Data checks not run: no reported annual figures ({v.checkedWith}).</p>;
  return (
    <section aria-label="Data checks" className={`rounded-lg border p-3 text-xs ${v.flags.length ? "border-amber-400/50" : "border-border"}`}>
      {v.flags.length === 0
        ? <p className="text-muted-foreground">No data check flagged for the year to {v.period} ({v.checkedWith}). This does not confirm the figures.</p>
        : <ul className="space-y-2">{v.flags.map(f => (
          <li key={f.id} className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-300" aria-hidden />
            <span>{f.text}{f.sources.map((s, i) => { const u = s.url; return <span key={i} className="ml-1 text-muted-foreground">{s.form} filed {s.filed}{s.tag ? ` (${s.tag})` : ""}{u && <a className="ml-0.5 inline-flex items-center underline" href={u} target="_blank" rel="noreferrer">filing<ExternalLink size={10} /></a>}{i < f.sources.length - 1 ? ";" : ""}</span>; })}</span>
          </li>))}</ul>}
      {v.flags.length > 0 && <p className="mt-2 text-muted-foreground">{v.checkedWith}. {v.note}</p>}
      {v.notRun.length > 0 && <p className="mt-1 text-muted-foreground">Not run: {v.notRun.map(n => `${n.id} (${n.reason})`).join("; ")}</p>}
    </section>
  );
}
