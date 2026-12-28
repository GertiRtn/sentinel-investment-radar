/**
 * Data checks dry run (data-check-dry-run-v1, 2026-12-26). Pure. How often each data-checks-v1 check fires on the
 * owner's stored cases, with the SEC figures as the case view saw them: facts filed AND recorded by the case's
 * assessment time, from successful SEC reads by then, tag list xbrl-tags-v1 (exactly what `caseIdea` reads).
 * Counts only, plus up to five example case ids per check. No figure, headline, symbol or company name leaves it.
 * Nothing is stored and no case changes.
 */
import { derive, TAG_LIST_V1, FIGURE_SELECTION_V1, FIGURE_SELECTION_V2, type FinancialFact } from './financial';
import { dataChecks, DATA_CHECK_IDS, DATA_CHECK_RULES, DATA_CHECKS_VERSION, type DataCheckId } from './data-checks';

export const DATA_CHECK_DRY_RUN_VERSION = 'data-check-dry-run-v1';
export const EXAMPLES_PER_CHECK = 5;
export type DryRunCaseRow = { id: string; asOf: string; entityId: string | null; figureSelection?: string | null };
export type DryRunEntity = { sic: string | null; facts: FinancialFact[]; successfulReads: { rawEventId: string; knownFrom: string }[] };

export function dataCheckDryRun(cases: DryRunCaseRow[], entities: Map<string, DryRunEntity>, now: string, truncated = { cases: false, companies: false }) {
  const counts = Object.fromEntries(DATA_CHECK_IDS.map(id => [id, { flagged: 0, checked: 0, notChecked: 0, notApplicable: 0, examples: [] as string[], displayed: (DATA_CHECK_RULES.displayed as readonly string[]).includes(id) }])) as Record<DataCheckId, { flagged: number; checked: number; notChecked: number; notApplicable: number; examples: string[]; displayed: boolean }>;
  let noCompany = 0, companyNotRead = 0, examined = 0;
  const byFigureSelection: Record<string, number> = {};
  // The fact set a case sees only grows with time, so its size identifies it per company: derive once per distinct set.
  const memo = new Map<string, ReturnType<typeof dataChecks>>();
  for (const c of cases) {
    if (!c.entityId) { noCompany++; continue; }
    const e = entities.get(c.entityId);
    if (!e) { companyNotRead++; continue; }
    const readAt = new Map<string, string>();
    for (const r of e.successfulReads) if (r.knownFrom <= c.asOf && (!readAt.has(r.rawEventId) || r.knownFrom < readAt.get(r.rawEventId)!)) readAt.set(r.rawEventId, r.knownFrom);
    const records = e.facts.filter(f => readAt.has(f.raw_event_id) && f.known_from <= c.asOf && f.recorded_at <= c.asOf);
    // Each case is checked with the figures as its own figure-selection version gave them (no version stored = v1).
    const selection = c.figureSelection === FIGURE_SELECTION_V2 ? FIGURE_SELECTION_V2 : FIGURE_SELECTION_V1;
    byFigureSelection[selection] = (byFigureSelection[selection] ?? 0) + 1;
    const key = c.entityId + '|' + records.length + '|' + selection;
    let r = memo.get(key);
    if (!r) { r = dataChecks(derive(records, c.asOf, c.asOf, TAG_LIST_V1, selection), e.sic); memo.set(key, r); }
    examined++;
    for (const k of r.checks) {
      const n = counts[k.id];
      if (k.state === 'flagged') { n.flagged++; n.checked++; if (n.examples.length < EXAMPLES_PER_CHECK) n.examples.push(c.id); }
      else if (k.state === 'clear') n.checked++;
      else if (k.state === 'not_applicable') n.notApplicable++;
      else n.notChecked++;
    }
  }
  const notes = [
    'Counts only. "checked" = cases where the check could run (flagged + clear); a check that cannot run is never counted as clear.',
    `Only ${DATA_CHECK_RULES.displayed.join(', ')} are shown to users; the others are counted until their false-positive rate is known.`,
    'Figures as the case view saw them: SEC facts filed and recorded by the case time, from successful reads by then (xbrl-tags-v1), selected with the case\'s own figure-selection version.',
  ];
  if (truncated.cases) notes.push('The case read hit its row limit: the oldest cases are not included.');
  if (truncated.companies) notes.push('The company limit was reached: cases of companies beyond it are counted as "company not read".');
  return { version: DATA_CHECK_DRY_RUN_VERSION, checksVersion: DATA_CHECKS_VERSION, generatedAt: now,
    cases: { read: cases.length, examined, noSecCompany: noCompany, companyNotRead, byFigureSelection }, checks: counts, notes };
}
