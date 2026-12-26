/**
 * Data checks (data-checks-v1, 2026-12-26). Display and counts only: a check never changes a figure, rule, label,
 * score, screen, P/E, free cash flow or selection. Pure and deterministic, computed from figures a view has already
 * derived (no extra read). Each check is "flag, never pass": it is `flagged`, `clear` (it ran and found nothing),
 * `not_checked` (it could not run, with the reason) or `not_applicable`. A check that cannot run is never shown as clear.
 *
 * All checks look at the latest annual period that has revenue, net income or diluted EPS (the period the key figures
 * and the case's P/E use). C3 looks at those three figures only.
 *  C1 diluted EPS and net income have opposite signs (same period).
 *  C2 revenue below net income (skipped for financial companies; not checked when the industry code is unknown).
 *  C3 a full-year figure comes from a quarterly report (10-Q or 10-Q/A) instead of the annual filing.
 *  C4 revenue changed more than 10x (up or down) from the prior annual period (both positive).
 *  C5 the revenue tag used is below half of the total `Revenues` tag reported in the same filing.
 * Only C1, C3 and C5 are shown to the user; C2 and C4 are counted (dry run) until their false-positive rate is known.
 * Changing a check, a threshold or which checks are shown means a new version, never an edit.
 */
import { isFinancial } from './investment-case';
import { filingUrl } from './company-page';

export const DATA_CHECKS_VERSION = 'data-checks-v1';
export const DATA_CHECK_RULES = Object.freeze({
  version: DATA_CHECKS_VERSION,
  displayed: Object.freeze(['C1', 'C3', 'C5'] as const),
  revenueChangeFactor: 10,
  revenueTagShare: 0.5,
  metrics: Object.freeze(['revenue', 'net_income', 'eps_diluted'] as const),
  quarterlyForms: Object.freeze(['10-Q', '10-Q/A']),
});
export const DATA_CHECK_IDS = ['C1', 'C2', 'C3', 'C4', 'C5'] as const;
export type DataCheckId = typeof DATA_CHECK_IDS[number];
export type DataCheckState = 'flagged' | 'clear' | 'not_checked' | 'not_applicable';
export type DataCheck = {
  id: DataCheckId; state: DataCheckState; displayed: boolean; period: string | null;
  /** Plain line for the user, only when flagged. Never says a figure is wrong: it conflicts or needs checking. */
  text: string | null; reason: string | null;
  sources: { form: string | null; filed: string | null; accession: string | null; tag: string | null }[];
};
type Fact = { source_tag?: string; value?: number; form?: string; filed?: string; accession?: string; period_start?: string; period_end?: string };
type Fig = { metric: string; value: number | null; period_end: string; method?: string; inputs?: Fact[]; alsoReported?: Fact[] };

const LABEL: Record<string, string> = { revenue: 'revenue', net_income: 'net income', eps_diluted: 'diluted earnings per share' };
const DAY = 86400000;
const money = (v: number) => { const a = Math.abs(v), s = v < 0 ? '-' : ''; return a >= 1e9 ? `${s}$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${s}$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${s}$${(a / 1e3).toFixed(0)}K` : `${s}$${a.toFixed(0)}`; };
const src = (f: Fact | undefined) => f ? { form: f.form ?? null, filed: f.filed ?? null, accession: f.accession ?? null, tag: f.source_tag ?? null } : null;
const reported = (f: Fig | undefined) => !!f && f.value !== null && Number.isFinite(f.value) && String(f.method ?? '').startsWith('reported:') && !!f.inputs?.[0];

/** The checks for one company's annual figures. `sic` is the SEC industry code (null when unknown). Reads nothing, changes nothing. */
export function dataChecks(figures: readonly Fig[], sic: string | null | undefined): { version: string; period: string | null; checks: DataCheck[]; shown: DataCheck[] } {
  const M = DATA_CHECK_RULES.metrics as readonly string[];
  const annual = figures.filter(f => M.includes(f.metric) && reported(f));
  const period = annual.map(f => f.period_end).sort().at(-1) ?? null;
  const at = (metric: string, end: string | null) => end ? annual.find(f => f.metric === metric && f.period_end === end) : undefined;
  const rev = at('revenue', period), ni = at('net_income', period), eps = at('eps_diluted', period);
  const make = (id: DataCheckId, state: DataCheckState, o: { text?: string | null; reason?: string | null; sources?: (ReturnType<typeof src>)[] } = {}): DataCheck => ({
    id, state, displayed: (DATA_CHECK_RULES.displayed as readonly string[]).includes(id), period,
    text: state === 'flagged' ? o.text ?? null : null, reason: o.reason ?? null, sources: (o.sources ?? []).filter((s): s is NonNullable<typeof s> => !!s) });
  const year = period ? `the year to ${period}` : '';
  const none = 'No reported annual figure to check.';

  // C1: opposite signs of diluted EPS and net income for the same year. A zero on either side is not a conflict.
  const c1 = !period ? make('C1', 'not_checked', { reason: none })
    : !eps || !ni ? make('C1', 'not_checked', { reason: `Diluted earnings per share or net income is not reported for ${year}.` })
    : eps.value! * ni.value! < 0 ? make('C1', 'flagged', { sources: [src(eps.inputs![0]), src(ni.inputs![0])],
        text: eps.value! > 0
          ? `Data check: reported earnings per share is positive but reported net income is a loss for ${year}. Check the filing.`
          : `Data check: reported earnings per share is negative but reported net income is a profit for ${year}. Check the filing.` })
    : make('C1', 'clear');

  // C2: revenue below net income. Banks, brokers and insurers can legitimately report this, so they are skipped.
  const sicKnown = sic !== null && sic !== undefined && /^\d{3,4}$/.test(String(sic).trim());
  const c2 = !sicKnown ? make('C2', 'not_checked', { reason: 'Industry code unknown, so a financial company cannot be ruled out.' })
    : isFinancial(String(sic).trim()) ? make('C2', 'not_applicable', { reason: 'Financial company (SEC industry code 6000-6799 except REITs, 6798).' })
    : !period || !rev || !ni ? make('C2', 'not_checked', { reason: `Revenue or net income is not reported for ${year || 'any year'}.` })
    : rev.value! < ni.value! ? make('C2', 'flagged', { sources: [src(rev.inputs![0]), src(ni.inputs![0])],
        text: `Data check: reported revenue (${money(rev.value!)}) is below reported net income (${money(ni.value!)}) for ${year}. Check the filing.` })
    : make('C2', 'clear');

  // C3: a full-year figure taken from a quarterly report. Duration figures only (a 10-Q legitimately repeats year-end balances).
  const shown = [rev, ni, eps].filter((f): f is Fig => !!f && !!f.inputs![0].period_start);
  const fromQ = shown.filter(f => (DATA_CHECK_RULES.quarterlyForms as readonly string[]).includes(String(f.inputs![0].form)));
  const c3 = !shown.length ? make('C3', 'not_checked', { reason: none })
    : fromQ.length ? make('C3', 'flagged', { sources: fromQ.map(f => src(f.inputs![0])),
        text: `Data check: full-year ${fromQ.map(f => LABEL[f.metric]).join(' and ')} for ${year} ${fromQ.length > 1 ? 'come' : 'comes'} from a quarterly report (${fromQ[0].inputs![0].form} filed ${fromQ[0].inputs![0].filed}), not the annual filing. Check the filing.` })
    : make('C3', 'clear');

  // C4: revenue changed more than 10x from the prior annual period (330-400 days earlier, as derive pairs years).
  const priorEnd = period ? annual.filter(f => f.metric === 'revenue' && f.period_end < period && Date.parse(period) - Date.parse(f.period_end) >= 330 * DAY && Date.parse(period) - Date.parse(f.period_end) <= 400 * DAY).map(f => f.period_end).sort().at(-1) ?? null : null;
  const prev = at('revenue', priorEnd), F = DATA_CHECK_RULES.revenueChangeFactor;
  const c4 = !rev || !prev ? make('C4', 'not_checked', { reason: 'Revenue for this year or the prior year is not reported.' })
    : !(rev.value! > 0 && prev.value! > 0) ? make('C4', 'not_checked', { reason: 'Revenue is zero or negative in one of the two years.' })
    : rev.value! / prev.value! > F || rev.value! / prev.value! < 1 / F ? make('C4', 'flagged', { sources: [src(rev.inputs![0]), src(prev.inputs![0])],
        text: `Data check: reported revenue changed more than ${F}x from the year to ${priorEnd} (${money(prev.value!)}) to ${year} (${money(rev.value!)}). Check the filing.` })
    : make('C4', 'clear');

  // C5: the revenue tag used vs total Revenues in the same filing.
  const chosen = rev?.inputs?.[0], total = rev?.alsoReported?.find(x => x.source_tag === 'Revenues' && x.accession === chosen?.accession && Number(x.value) > 0);
  const c5 = !rev || !chosen ? make('C5', 'not_checked', { reason: `Revenue is not reported for ${year || 'any year'}.` })
    : chosen.source_tag === 'Revenues' ? make('C5', 'clear', { reason: 'The figure used is the total Revenues tag.' })
    : !total ? make('C5', 'not_checked', { reason: 'The same filing reports no total Revenues tag to compare with.' })
    : rev.value! < DATA_CHECK_RULES.revenueTagShare * Number(total.value) ? make('C5', 'flagged', { sources: [src(chosen), src(total)],
        text: `Data check: the revenue figure used (${chosen.source_tag}, ${money(rev.value!)}) is less than half of total revenues reported in the same filing (${money(Number(total.value))}) for ${year}. Check the filing.` })
    : make('C5', 'clear');

  const checks = [c1, c2, c3, c4, c5];
  return { version: DATA_CHECKS_VERSION, period, checks, shown: checks.filter(c => c.state === 'flagged' && c.displayed) };
}

/** What a view sends to the browser: only the displayed flags, plus the version line. */
export function dataCheckView(figures: readonly Fig[], sic: string | null | undefined, cik: string | null | undefined) {
  const r = dataChecks(figures, sic);
  return { version: r.version, period: r.period, checkedWith: `checked with ${r.version}`, flags: r.shown.map(c => ({ id: c.id, text: c.text!, sources: c.sources.map(x => ({ ...x, url: filingUrl(cik, x.accession) })) })),
    notRun: r.checks.filter(c => c.displayed && c.state === 'not_checked').map(c => ({ id: c.id, reason: c.reason })),
    note: 'A data check only points at figures that conflict or need checking against the filing. Nothing flagged does not confirm the figures, and no flag changes any figure, rule, score or ranking.' };
}
