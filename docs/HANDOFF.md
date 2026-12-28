# Sentinel — Session Handoff Log

Append a dated entry at the end of every session. **Never rewrite an earlier entry.** Same principle as the research journal: the record of what was believed and when is the point.

Template at the bottom.

---

## 2026-09-17 — Claude (Cowork) — independent code review

**Worked on:** first direct read of the repository. Previous sessions had only browser-level observation of the deployed app.

**Verified by running, not by reading:**

- `node --test tests/` — **23 tests pass** (9 in `work-order03.test.mjs`, 14 across `feeds`/`persistence`/`worker-feeds`). Miniflare with real D1, migrations applied, `disableNetConnect()`.
- **36 SQL triggers** enforce immutability at the database level across `raw_event`, `fact`, `signal_log`, `resolution_record`, `entity`, `filing`, `financial_fact`, `collector_run`, `workspace_revision`. This is stronger than the spec asked for — application code cannot mutate these tables even if a future session tries.
- `known_from = e.filed + 'T23:59:59.999Z'` confirmed in `parseFacts`. Look-ahead bias avoided, conservatively (end of UTC day).
- `selectFacts` restatement ordering confirmed correct; test fixtures include a real restatement (Revenues restated 100 → 120 under a later accession).
- `evaluate()` confirmed: any `unknown` child forces overall `unknown`. Cannot pass while unevaluable.
- `material_weakness_disclosed` returns `unknown` with an honest reason rather than inferring from 8-K item codes.

**Better than specified:** `companyFile()` distinguishes a `public` clock (what was publicly knowable at T, reconstructed from filing dates) from a `recorded` clock (what Sentinel actually held at T). These are genuinely different questions and most systems conflate them. Keep both.

**Five open issues, none fixed this session:**

1. **Replay determinism is cached, not recomputed.** `evaluateCriterion` returns `JSON.parse(replay.snapshot_json)` when a prior evaluation exists for the same `as_of`. The "replay matches" test therefore compares a snapshot to itself and proves nothing about `evaluate()` being deterministic. Worse: a snapshot taken before the 12-year archive backfill completed rests on incomplete data and is pinned permanently; a later, more complete ingest would give a different and more correct answer for that same moment, and the cache hides the divergence. **Fix: recompute and compare, flag mismatch rather than silently serving the stale snapshot.**

2. **`consecutive_periods` counts fiscal YEARS, not quarters.** `selectFacts` drops anything that is not a 330–380 day period. A kill criterion with `consecutive_periods: 2` therefore takes two years to confirm, not two quarters. Reason strings are honest about this, but it is a large latency difference for a thesis-breaking condition. **Needs a deliberate decision, not inheritance.**

3. **Alerts do not disclose estimated confidence.** `ebitda`, `net_debt_to_ebitda`, `roic`, `invested_capital` and the incremental-ROIC family are computed with `estimate=true` → `confidence:'estimated'`, but the alert body carries only `current: c.values[0]?.value`. A trip on `net_debt_to_ebitda > 3.5` will not say the EBITDA is a proxy (operating income + D&A) and the ratio is an estimate. Provenance gap in the place it matters most.

4. **`evaluateEntity` passes `c` as both criterion and memo** — `evaluateCriterion(c, c, asOf)`. Works only because the SELECT joins memo columns onto the criterion row. Any future read of `memo.id` inside that function silently gets a criterion id. Latent, not live.

5. **`effective_tax_rate` excludes loss years and tax benefits** (`pretax > 0 && tax >= 0 && tax <= pretax`). Correct by principle — unavailable beats wrong — but NOPAT and ROIC go unavailable for any loss-making year. On cyclicals, where ROIC history matters most, this will be frequent.

**The critical unknown: no real SEC call has ever happened.** All 23 tests run under `disableNetConnect()` with small synthetic fixtures. A real large filer's `companyfacts` payload exceeds 10MB; the code guards at 35MB then does sequential fetches through a 2/sec token bucket inside a Cloudflare Worker with CPU and subrequest limits. That combination passes easily on fixtures and is plausible to fail on real data. **Untested, and cannot be tested from a sandbox without sec.gov egress.**

**Repo bug found, unrelated to any work order:** `pnpm-workspace.yaml` has no `packages:` field, so `pnpm install` fails outright on a fresh clone. Add `packages:` with `- '.'` under it. Not fixed here — flagged for a standalone commit.

**Nothing committed or pushed this session.** Local changes were debugging artifacts only (the workspace patch above, and a lockfile rewritten by an install that bypassed `minimumReleaseAge`). Both reverted; tree left clean.

**Next action, in order:**

1. **Run one real SEC ingest from the deployed environment** — a mid-sized US filer, not Apple. Record the outcome. Then retry with a large filer specifically to find the ceiling. Everything else is polish on code that has not met real data.
2. Work Order 04: the five issues above, plus whatever the real ingest exposes.
3. Note for the parked hosting decision: the stack is already Cloudflare Workers + D1, and **Cloudflare Cron Triggers** provide always-on scheduling natively. The platform is not the obstacle it was assumed to be — which makes the recurring `/api/*` 503s worth diagnosing rather than migrating away from.

---

## Template

```
## YYYY-MM-DD — <which AI / who> — <one-line topic>

**Worked on:**
**Verified by running:**        (state how, not just that)
**Changed:**                    (files, and why)
**Open / broken:**
**Could NOT verify, and why:**
**Next action:**
```


---

## 2026-09-17 — Codex — production ingest blocked at sign-in

**Worked on:** Read the current GitHub AGENTS.md and this handoff in full, then summarized the verified baseline before any code change. Attempted to reach the deployed watchlist for the required real SEC ingest.

**Verified by running:** Sites get_site confirmed the owner-accessible live deployment (version 5). Live D1 overview returned binding DB. Reading sec_run and financial_fact with limit 1 returned rows: [], has_more: false for each: both tables were empty at inspection. Clicking the deployed site's Continue with ChatGPT link reached auth.openai.com, which displayed "Performing security verification" and a Cloudflare "Verify you are human" checkbox (Ray ID a3c9a2a2aa50abf8). No watchlist submission was made. Recent Worker error logs (30-minute window, limit 10) returned no events; this is not evidence that an ingest succeeds or avoids resource limits.

**Changed:** Appended this handoff entry only. No application code, database schema, triggers, dependencies, runtime configuration or deployment changes. No test rerun; the 23-test/36-trigger baseline remains the independent review's finding.

**Open / broken:** Task 1 remains blocked by interactive sign-in verification. Neither the mid-sized filer nor Apple was ingested. All five Task 2 issues remain unstarted, including the quarterly-period decision.

**Could NOT verify, and why:** End-to-end ingest completion, wall-clock time, companyfacts payload bytes, per-filer financial_fact row counts, and Worker CPU/subrequest/memory limits are unmeasured because authentication prevented the watchlist action. The zero-row database observation is a pre-ingest baseline, not a successful zero-result ingest. Browser guidance requires explicit user permission before attempting the CAPTCHA.

**Next action:** Obtain permission to attempt the visible human-verification challenge or use the supported manual browser handoff, complete normal sign-in, and run the mid-sized filer then Apple through the deployed watchlist. Report actual measurements before starting Task 2. Preserve the existing invariants and annual-period semantics.

---

<!-- Entries below were written in the deployed Sites project (snapshot v36) and are restored here verbatim. -->


## 2026-11-09 — Codex — simpler starting screen

Added a Start here screen with paths to market updates, the watchlist, research examples and the journal. The future simulated trading pilot is labeled as upcoming. Existing workspace and research functionality are retained.

Verified: all 23 existing fixture tests passed. Managed preview did not finish starting in this environment, so browser interaction remains unverified.

Next: verify the navigation in the deployed site, then design the simulated pilot experience.

## 2026-11-09 — Codex — interactive pilot walkthrough

Replaced the inactive pilot placeholder with a clearly labeled, session-only walkthrough using fictional Bitcoin or Apple prices and a $50 example. The user can step through an illustrative purchase and sale; the UI states that there is no broker connection, automatic monitoring, live data, fees or persistence. No trading, portfolio, brokerage or existing data APIs were added. The 23 existing fixture tests passed. Browser preview service remained starting, so interactive browser verification was unavailable.

Next: validate real paper-trading data capture and a durable simulation ledger separately; never promote walkthrough values as real signals or account balances.

## 2026-11-10 — Codex — SEC quarterly research view

Production SEC runs for Etsy and Apple reported success; Etsy's 2025 revenue displayed by Sentinel was checked against its original 10-K. Added a separate view of directly reported approximately three-month facts, respecting filing and recorded cutoffs and keeping annual criteria unchanged. Year-to-date and instant figures are excluded; missing quarters are not estimated. Automatic monitoring is not active.

Verification: 25 Node tests passed in the site checkout, including fixture tests for historical cutoffs, restatements, and exclusion of non-quarter durations. The deployed quarterly view still needs a real-company comparison after publication. Run markers report processed observations rather than inserted fact counts; total ingest duration and payload sizes were not measured.

## 2026-11-10 — Codex — unattended SEC refresh preparation

Added an authenticated Site MCP tool that checks up to five saved companies per call, prioritizing the oldest prior attempt, and exposes the most recent check status on company files. It uses the caller's verified identity/contact and scopes its query to the caller's own watchlist. Existing SEC caching, rate limits, append-only captures, and failure records remain in use. No trading or background thesis evaluation is enabled.

Local verification: work-order03 tests passed including an actual fixture-backed refresh of three companies, rejection of missing identity, and isolation of another owner's empty watchlist; TypeScript passed. The tool and any proposed schedule require production authorization and independent readback verification; do not claim the schedule is working before then. SEC data may remain cached for 24 hours. One invocation checks at most five companies.

## 2026-11-10 — Codex — plain-language annual company summary

Added a deterministic sourced summary of latest annual revenue, net income and operating cash flow. Previous-period comparisons require the same tag, unit, a year-apart period and similar duration; percentage change is withheld for a nonpositive prior value. The UI identifies missing values, stale captures and reporting-scope caveats and cites both source records. It uses existing as-of-selected figures, does not infer investor recommendations or modify thesis checks. Corrected manual-refresh copy to acknowledge the scheduled check; first scheduled run remains unverified.

Verification: TypeScript passed; 28 tests passed on rerun including two new summary tests. An existing SEC rate timing test failed once under concurrent full-suite load and passed on rerun; timing flakiness remains an open issue. Build and deployed visual verification are tracked separately.

## 2026-11-10 — Codex — executive summary and filing explanation

Added a deterministic executive sentence from the sourced annual revenue, net income and operating cash flow comparisons, preserving unknowns and the selected cutoff. Added an on-demand current-view-only revenue explanation reader: it checks watchlist ownership, constructs a narrow SEC report URL from matched filing metadata, follows no redirects, uses the SEC rate limiter, archives and hashes the raw HTML, and displays only one unambiguous short direct statement. It does not infer causes or generate trading advice. Missing or ambiguous explanations remain unavailable. Historical views cannot use this current-source explanation.

Validation: TypeScript passed. The 30-test suite passed before the additional route integration test; the 11-test work-order suite passed after it, including access isolation, source capture and a synthetic filing statement. Live SEC narrative retrieval, real-world extraction and visual QA remain unverified. Source may contain multiple matching statements; in that case the reader intentionally returns unavailable. The earlier intermittent SEC request-timing test remains an open issue.

## 2026-11-10 — Codex — company summary clarity

Responded to founder feedback that the company summary was visually crowded. Kept the executive sentence and moved the three reported metrics into compact responsive cards; the direct company quote has a dedicated section. Exact figures, provenance, capture and caveats remain available in expandable sections. No calculation, source selection, filing reader, historical cutoff or trading behavior changed. Founder screenshot confirmed the Etsy revenue explanation from the deployed reader; no claim is made for every company.

Verification: 31 existing Node tests and TypeScript passed. The production build and visual review are tracked separately.

## 2026-11-10 — Codex — saved practice portfolio

Added a private, append-only $50 USD practice ledger under Trading pilot. User-entered symbol, quantity, price, source and reason create simulated trades with a 0.1% fee assumption (rounded up, minimum one cent). The server rejects insufficient cash, oversells and stale concurrent writes; retry identifiers make repeat requests idempotent. Portfolio state is rebuilt from immutable paper_trade signal records; no schema migrations or live orders. Original example remains accessible. Manually entered last trade prices are clearly labelled and are not a current valuation.

Verified: 32 Node tests passed, including D1-backed balance, fees, idempotency, oversell, account isolation and stale revision, and TypeScript passed. Build and visual QA tracked separately. This is manual paper trading only: no stock price feed, automated decisions, spread/slippage modelling, current valuation, profit/benchmark report or real broker integration. Scheduled SEC updater and all existing features remain separate.

## 2026-11-10 — Codex — first investment brief

Added a private, rules-based investment brief for SEC watchlist companies. It synthesizes available annual filing figures, identifies missing price, valuation, complete news and validation, and currently returns WAIT for every stock because those inputs are not connected. It does not claim to be a tested buy/sell strategy. Users may append a source-preserving, timestamped brief snapshot and see the last ten saved snapshots. Preserved company-file access, append-only signal_log and paper ledger; no real or simulated orders are placed. Current/previous values retain filing and capture references; stale data is flagged.

Verification: 33 tests passed, including D1-backed watchlist ownership, evidence, missing-price WAIT, snapshot persistence and duplicate retry; TypeScript passed. Live UI and production read/write remain unverified pending deployment. Next: investigate a permitted no-cost stock data source, add price timestamps and valuation evidence, then validate a decision rule in shadow mode; the existing WAIT-only prototype is not a directional recommendation engine.

## 2026-11-10 — Codex — Alpaca IEX stock quote adapter

Prepared a read-only stock-quote connection for saved SEC companies. Server-only credentials are optional; no account, secret or paid plan was added. The authenticated POST endpoint uses Alpaca's IEX latest quote endpoint, limits the symbol to the selected watched company, verifies bid/ask and provider timestamp, records the source and capture time, caches for 60 seconds, and reports stale quotes over five minutes old and provider errors honestly. The brief remains WAIT because a quote alone does not establish valuation or a tested strategy. Existing live and paper trading are not connected.

Verification: 36 Node tests and TypeScript passed, including fixture-backed owner isolation, source capture, secret redaction, caching, malformed/crossed/future data and stale marking. Actual Alpaca authentication, quote access, exchange entitlements, display and costs are unverified because no account/credentials are present. Alpaca's free IEX feed is a single-exchange quote, not the consolidated US market or an execution guarantee.

---

## 2026-11-12 — Claude (Claude Code) — consolidate deployed v36 as the new baseline

**Worked on:** Development moves from ChatGPT/Codex to Claude Code. Audited the deployed Sites code (branch `snapshot/deployed-site-2026-11-12`, "site version 36") against the founder's 12 Nov platform brief, and prepared it to become `main`.

**Verified by running:** `pnpm install --frozen-lockfile` then `node --test tests/*.test.mjs` on this branch: **61 tests, 61 pass, 0 fail** (Node 22.23.4, pnpm 11.25.0). Trigger count unchanged at 36 (24 in 0001, 12 in 0000, 0 in 0002). Everything else in the audit is from reading code, not observing production.

**Changed:**
- `pnpm-workspace.yaml`: restored `packages: ['.']`; without it a fresh install fails. The snapshot had dropped the 17 Sep fix.
- `AGENTS.md`: restored (the snapshot dropped it) and rewritten around the brief's discovery vision. Invariants kept; added #10 (outcomes recorded for WAIT/rejected cases too). Documents the ChatGPT Sites deployment, the external scheduler and the platform-header auth risk.
- `CLAUDE.md`: new; imports AGENTS.md so Claude Code loads the same rules.
- `docs/HANDOFF.md`: restored the 17 Sep entries and the template from `main`; the Nov entries from the snapshot are appended verbatim below them. No entry was edited.
- `tsconfig.tsbuildinfo`: removed from git and ignored (build cache).
- No application code, schema, triggers, dependencies or lockfile changed.

**Open / broken:** see "Known issues" in AGENTS.md. Most important: INVESTIGATE measures data completeness, not attractiveness; 5-day-only outcomes; outcome capacity of 1/run; one-request pipeline. The handoff has no entries for the discovery, case, outcome and throughput work that is in v36. That work was reported in ChatGPT but never logged here.

**Could NOT verify, and why:** whether v36 is exactly what is live (the brief cites "Library version 69", which may be a different counter); whether the hourly ChatGPT scheduled task is still running; production queue size and outcome counts; whether the exposed Alpaca paper keys were rotated. None of these are reachable from the repository.

**Next action:** founder merges this PR. Then: rotate Alpaca keys; split the INVESTIGATE label and pre-register a real screening rule; add 20/60/120-day outcomes with batched fetching; decide hosting (stay on Sites vs own Cloudflare, which needs auth replaced first).


## 2026-11-12 — Codex — screen v2 readiness and research rules

**Worked on:** Split data readiness from event, relevance and P/E research rules; route new cases and label historic records.

**Verified by running:** Baseline 61 passing; updated suite 64 passing, zero failures. `pnpm build` succeeded. TypeScript check passed before the final UI grouping change; the build passed with that change.

**Changed:** Price assessment, discovery collection and cases, watchlist news, discovery API and UI, dashboard mapping and tests. Outcome records are displayed by screen version and conclusion; historic records remain unchanged.

**Open / broken:** Rules are unvalidated. v1 WAIT and v2 WAIT are not equivalent: v2 readiness excludes direct-role matching. Outcome coverage and throughput remain limited.

**Could NOT verify, and why:** Browser rendering, scheduled operation and production behavior were not exercised; no deployment was performed.

**Next action:** Review the PR and experimental rules before merge or any deployment.

## 2026-11-12 — Codex — relevance matching and analyst queue ordering

**Worked on:** Improved headline-only company relevance and discovery assessment routing for new cases on PR #14.

**Verified by running:** `node --test tests/*.test.mjs`: 64 passed before and 66 passed after, zero failures. `pnpm build` succeeded. Focused relevance and D1-backed queue tests passed, including the reserved oldest slot.

**Changed:** `lib/sentinel/news-assessment.ts` and `tests/news-assessment.test.mjs` add `headline-relevance-v2`, cleaned names, restricted first-word aliases, direct-action and possessive matching, and negative fixtures. `lib/sentinel/discovery-case.ts` and `tests/work-order03.test.mjs` place analyst-only candidates behind other topics on normal slots; every third slot remains oldest-first. Existing stored relevance and cases are not rewritten.

**Open / broken:** Headline matching and aliases remain heuristics, not verified entity or event resolution. Research screen rules remain unvalidated and old and new WAIT definitions differ. Queue and outcome throughput limitations remain.

**Could NOT verify, and why:** Production matching, scheduled processing, real-provider coverage and browser rendering were not exercised; no deployment was performed.

**Next action:** Review PR #14 and the experimental rules before merging or deploying.

---

## 2026-11-12 — Claude (Claude Code) — CI, replay recompute, alert provenance

**Worked on:** In parallel with Codex's screen-v2 work (PR #14), on branch `fix/ci-and-criteria` from `main` at c50347d. No overlap with PR #14 files.

**Verified by running:** `node --test tests/*.test.mjs` → **64/64 pass** (61 before + 3 new in `tests/criteria-replay.test.mjs`). `tsc --noEmit` → 0 errors.

**Changed:**
- `.github/workflows/ci.yml` (new): frozen install, full tests, type check and Sites build on every PR and on pushes to main.
- `lib/sentinel/criteria.ts`:
  - Replay no longer serves the earlier snapshot. Every evaluation recomputes; when an earlier evaluation of the same `as_of` exists, `compareReplay()` records `replayOf {evaluationId, matches, earlierResult, differences}` in the new evaluation, and a mismatch appends an Operational alert ("REPLAY DIFFERS…"). Both evaluations are kept (append-only).
  - Alert evidence now carries `confidence`, `method` and `estimated` per condition, and the alert note says when values are estimates (e.g. EBITDA proxy). Closes September issue 3.
  - `evaluateEntity` passes an explicit memo object instead of `c` twice (September issue 4).
- `tests/work-order03.test.mjs`: the replay test now asserts the replay names the earlier evaluation, `matches === true`, and no mismatch alert. `tests/criteria-replay.test.mjs` (new): a matching replay; a moment evaluated before a backfill (unknown) differing after it (trip); a changed input set flagged even when the result is unchanged.
- `AGENTS.md` known issue 6 updated.

**Decided, not changed:** effective tax rate for loss years stays unavailable (September issue 5): correct by the "unavailable beats wrong" principle. `consecutive_periods` years vs quarters (issue 2) still needs a founder decision.

**Could NOT verify:** the CI workflow itself until GitHub runs it on this PR; the mismatch alert end-to-end through the API (covered by the pure comparison tests, not a fixture backfill).

**Next action:** merge PR #14 and this PR; then Nemotron shadow mode.

---

## 2026-11-12 — Claude (Claude Code) — Nemotron shadow reader (evaluation only)

**Worked on:** Took over from Codex's scaffold (`f8175dd`) on branch `shadow-reader`, from `main` at f681c25.

**Verified by running:** `node --test tests/*.test.mjs` → **80/80** (69 before + 10 in `tests/shadow-reader.test.mjs` + 1 integration test in `work-order03`). `tsc --noEmit` 0 errors. `pnpm build` succeeds. The integration harness now runs with `SHADOW_READER_ENABLED=1` and a mocked NVIDIA endpoint, so every existing batch test also runs with the reader on; all still pass.

**Changed:**
- `lib/sentinel/shadow-reader.ts`: reader (Nano Omni default; `enable_thinking:false`; temperature 0; 1500 tokens; 8 s timeout; one attempt), thinking/code-fence stripping, strict zod schema, verbatim-quote and number-outside-quote checks, allow-listed `storedReading`, comparison mapping (rules `direct_candidate` ↔ model subject/counterparty; rules topics ↔ model event types) and CSV export with formula-injection guard.
- `lib/sentinel/shadow-store.ts`: runs after `assessDiscoveryBatch` has created its cases; max 10 readings and 20 s per run; appends `shadow_reading` rows; never throws.
- `lib/sentinel/discovery-case.ts`: `assessDiscoveryQueue` also returns `caseId`; the batch calls the shadow hook after its loop and reports `shadow: {status, attempted, statuses}`. Case content and conclusions unchanged.
- `app/api/shadow-comparison/route.ts` (new) and a CSV download link in `components/sentinel/discovery.tsx`.
- `AGENTS.md`: "Shadow reader" section.

**Design choice:** Codex's plan ran the reader inside each case assessment. That would spend up to 8 s per case from the batch's 35 s budget and reduce how many cases are assessed, a silent product change. It now runs after the loop instead.

**Could NOT verify:** a real call to NVIDIA (no key here, and none should be used in tests); whether the Nano Omni model honours `enable_thinking:false` (handled either way); real latency and the free-tier quota. All are observable after deploy through each reading's `status`, `httpStatus` and `latencyMs`.

**Next action:** founder merges, redeploys the Site, sets `SHADOW_READER_ENABLED=1`. After about a week, download the CSV, label about 100 rows, and compare.

---

## 2026-11-12 — Claude (Claude Code) — outcome horizons 5/20/60/120 and more observations per run

**Worked on:** Known issues 3 and 4. Branch `outcome-horizons` from `main` at c8884cd.

**Verified by running:** `node --test tests/*.test.mjs` → **83/83** (80 before + 3 new). `tsc --noEmit` 0 errors. `pnpm build` OK.

**Changed:**
- `lib/sentinel/outcome-observation.ts`: `compareForwardBars(…, intervals=5)` (the 5-interval result is unchanged); `OUTCOME_HORIZONS = [5,20,60,120]`; `horizonWaitDays` (5 → 8 days as before; 20 → 29, 60 → 85, 120 → 169).
- `lib/sentinel/outcome-collector.ts`: picks the oldest case with a due horizon that has no record yet, per horizon. A record without `horizonIntervals`, or an attempt without one, counts as 5, so existing records and cooldowns keep their meaning. The 5-interval record keeps its original id key (no duplicates). New `observeOutcomes(owner, 8, 20000)`; the MCP run uses it instead of one observation per run.
- `app/api/discovery/route.ts` groups outcomes by screen version · label · horizon; `components/sentinel/discovery.tsx` shows the horizon on every outcome line.
- Tests: horizon math; an end-to-end old case producing four separate records in one run with no repeats; a short-history case recording 5 and waiting on 20 (with the attempt and cooldown logged, nothing guessed).
- `AGENTS.md`: known issues 3 and 4 and the current-system line.

**Could NOT verify:** real Alpaca bar coverage over 120 trading days for thinly traded IEX symbols (missing bars give `pending`, never a guess), and real run time on Sites.

**Next action:** founder merges and publishes. Watch `outcomeObservation.counts` in the hourly run output for backlog.

---

## 2026-11-12 — Claude (Claude Code) — morning-brief dashboard at /brief

**Worked on:** The founder asked for an executive-summary dashboard ("save me time, show only what matters"). The design was researched (BLUF, sell-side morning note, progressive disclosure) and prototyped in Lovable (project "Sentinel Research Dashboard", sample data only). Lovable's free credits ran out, so the dashboard layout was built directly in Sentinel. Branch `morning-brief` from `main` at 9236d69.

**Verified by running:** `node --test tests/*.test.mjs` → **90/90** (83 before + 6 in `tests/morning-brief.test.mjs` + 1 integration test). `tsc` 0 errors; `pnpm build` OK; locally `/brief` returns 200 and `/api/morning-brief` returns 401 without sign-in.

**Changed:**
- `lib/sentinel/morning-brief.ts` (pure): bottom line (conclusion → radar → watchlist → system warning, including "no scan for N hours"), takes (v2 INVESTIGATE, max 3; why/check lines from the existing `news-assessment` templates; one key fact with source), radar (v2 MONITOR, closest misses first, reason derived from stored rule results), waiting, status level, outcome counts per horizon (counts only, no averages).
- `app/api/morning-brief/route.ts`: loads the owner's last-24 h cases, watched entities with filings and news from that window, the last checkpoint, queue size, outcome counts and shadow readings, plus case details for the side panel.
- `app/brief/page.tsx`: dashboard layout in Sentinel's existing theme. `app/page.tsx`: "Morning brief →" link in the header. The home page is otherwise unchanged.

**Could NOT verify:** how the page looks with real data (no browser or sign-in here). The founder should check it after publishing.

**Next action:** founder merges, publishes, opens /brief, and gives feedback. If approved, make /brief the home page.

## 2026-11-12 — Claude Code: navigation restructure (Batch 1 of 4)

- Four main tabs: **Brief** (home, embeds the morning brief), **Discover** (was Hot market + Market discovery), **Following** (was Watchlist + Thesis checks + Alerts), **Practice** (was Trading pilot). Everything else sits in a **Library** dropdown.
- Old tab names still resolve through `TAB_ALIAS` in `app/page.tsx`, so existing internal links keep working. `/brief` still works as its own page (`components/sentinel/morning-brief.tsx`, `MorningBriefView`).
- Plain labels for v2 screen results only: INVESTIGATE → "Strong case", MONITOR → "Watch", WAIT → "Not enough data" (`friendlyLabel`, exact match). v1 labels are unchanged ("Data ready (v1 label)"), so a v1 data-completeness pass never shows as a strong case.
- No data, schema or rule changes. Verified: `node --test tests/*.test.mjs` 90/90, `tsc --noEmit` clean, `pnpm build` OK. UI not checked in a browser. Look at it on the Site after publishing.
- Next: Batch 2 (evidence score 0–100, needs an AGENTS invariant 6 amendment with the founder's approval), Batch 3 (Practice rebuild), Batch 4 (Discover ranking + Following thesis monitor).

## 2026-11-12 — Claude Code: evidence score 0–100 (Batch 2 of 4)

- New `lib/sentinel/evidence-score.ts` (`evidence-score-v1`). Eight checks, fixed points summing to 100: material event (15), company named directly (15), P/E 0–30 (15), latest quarter revenue up year on year from SEC quarterly figures (15), annual revenue up (10), profitable (10), positive operating cash flow (10), fresh SEC data (10). Unknown = 0 points and shown as unknown; under 60 known points there is no score ("Not enough data to score"). Bands: 70+ strong, 40–69 mixed, under 40 weak.
- Founder approved the score on 2026-11-12; AGENTS invariant 6 is amended with the limits (checklist only, never a probability, versioned, judged by outcomes per band).
- `discovery-case.ts` stores `evidenceScore` and `quarterlyRevenue` on new cases. Older cases are recomputed at read time from stored fields with the quarterly check unknown, so most will show "Not enough data to score" or a lower score until new cases arrive.
- Brief: takes and watch items sorted by score; bottom line says "(evidence N/100)"; take cards show the badge and what is holding the score back; the case sheet shows the full checklist with sources. `morning-brief-v2`.
- The morning-brief test that banned the word "score" now bans buy/sell/hold/price target/probability/confidence and requires every score to come from `evidence-score-v1`.
- The weights are a hypothesis set before looking at outcomes. Not yet done: track record per score band (needs outcomes; planned with Practice in Batch 3).
- Verified: tests (see PR), tsc, build. Not checked in a browser.

## 2026-11-12 — Claude Code: Practice v2 (Batch 3 of 4)

- Practice is now $10,000 of virtual money with live prices. The server prices every open and close from a recorded IEX quote midpoint. The quote's raw-event id and time are stored, and a price typed in the request is rejected. SPY is recorded at each trade, so every position has its own benchmark: the same dollars in SPY at the same moments.
- Opening requires a thesis, an exit plan, what would prove it wrong, and the founder's own conviction 0–100 (his number, recorded before the outcome, so it fits invariant 5). Opening from a case ("Practice-trade this" in the brief's case sheet, link `/#practice?case=…&symbol=…`) copies the case's evidence score from the stored record, not from the client.
- Live: the Practice tab refreshes every 60 s while visible. The quote cache is 60 s and up to 12 open symbols are priced. A missing price shows "unknown" and the portfolio value becomes unknown, never guessed.
- History: `markPractice` in the hourly MCP run appends one `practice_mark` per UTC day (skipped when a position cannot be priced). The chart starts after the first mark.
- Reviews at 1 week / 1 month / 3 months ("Still holding" / "Thesis broken — close") are stored as `practice_review`. Scorecard by evidence band and by conviction band: count and beat-SPY count; median gap only from 5 trades per band.
- All records are append-only signal_log kinds (`practice_trade`, `practice_review`, `practice_mark`); conditional append on the trade count, as with the old ledger. The old $50 ledger stays under a fold.
- Gross returns: no fees, taxes or slippage, and the page says so. Closed-market quotes are allowed (up to 5 days old, spread ≤ 2%) and labelled with their time.
- Verified: unit tests (`tests/practice.test.mjs`), a Miniflare API test with mocked IEX quotes in work-order03, tsc, build. Not verified against real Alpaca or in a browser.

## 2026-11-12 — Claude Code: Discover ranking + Following monitor (Batch 4 of 4)

- Discover now opens with "Ranked by evidence — read these first". It covers the last 7 days of cases, one row per symbol (duplicate reports merged and counted), and orders scored cases by evidence score: ties go to the stronger screen label, then the newer report, and unscored cases come last. Each row has a "Why here" line and a "Practice-trade this" link. The raw feed and outcome records sit under a fold, and Discovery now comes above Hot market. `discover-rank-v1`.
- Following now opens with a thesis monitor (`GET /api/following`, `thesis-monitor-v1`). Each followed company gets a status from the founder's own kill criteria: Broken if any tripped; Weakening if all pass but a condition is already met without its full streak (read from the evaluation snapshot); Holding only if every criterion was evaluated and passes; Can't check if anything is unknown or unevaluated; No thesis if there is no memo or criterion. It also lists the last 7 days of changes: new filings, news, criterion alerts and Sentinel cases with their score. Rows are ordered Broken first and changed first, and a company with nothing new reads "No change this week".
- Verified: tests 111/111 (unit + Miniflare smoke for `/following` and `/discovery` ranking), tsc, build. Not checked in a browser.
- Merge order: #19 → #20 → #21 → this. Then ask Codex to publish the latest main to the Site in one go.
- Open founder decisions: `consecutive_periods` counts fiscal years (affects Weakening/Broken timing); whether to switch on the shadow reader (SHADOW_READER_ENABLED=1); rotate the Alpaca keys exposed earlier in a ChatGPT chat.

## 2026-11-12 (evening) — Claude Code: research team v1 + offline backtest (founder brief "research team and quantitative research engineering")

**Baseline:** main 07a6573 (PRs 14–22 merged); `node --test tests/*.test.mjs` 111/111 on that commit. The deployed Site revision was not verified from this session.

**Built (branch `research-team-v1`):**
- `lib/sentinel/evidence-pack.ts` (`evidence-pack-v1`): a point-in-time pack per case. SEC figures are loaded with `companyFile(..., asOf=case time, 'recorded')`, so a fact must be filed and recorded by the case time. Annual: revenue, net income, operating income, CFO, capex, cash, total debt, equity, EPS, diluted shares, share-count change (latest year plus the prior year). Quarterly: three-month revenue, net income and CFO with the same quarter a year earlier. Also the quote, P/E, screen, score, missing items and cautions. Only `shareable` items can reach a model.
- `lib/sentinel/research-team.ts` (`research-team-v1`, prompt `research-team-prompt-v1`): one call returns evidence / bull (≤3) / bear (≤3) / editor. Strict zod schema; checks on citations, verbatim quotes, numbers, forbidden language and credentials. Errors give a status (`disabled` / `unavailable` / `timeout` / `invalid` / `partial` / `ok`) and fall back to a deterministic rules template.
- `app/api/research-team/route.ts`: GET runs for a case and the feature state; POST is a synchronous run with the request id as the record id (idempotent), a 20 s per-case cooldown, and append-only `research_run`. Owner-scoped (404 cross-owner). Raw model text is stored but never returned to the browser.
- `components/sentinel/research-team-panel.tsx` in the brief's case sheet. It shows positives, risks with "would be wrong if", missing information, the editor's open disagreements and checks, and every source with its link, times, staleness and "not sent to any model". It is labelled "Model-assisted research (unvalidated)" or "Rules template — no AI model ran".
- `lib/sentinel/event-backtest.ts` (offline only, fixtures): next-open fill after signal + latency, explicit spread/fee/slippage on both sides, an SPY comparator with the same costs, rejected fills on missing bars, a clock-order check, determinism.
- `docs/RESEARCH-ROADMAP.md`: P3 plan, the reference-project review (TradingAgents Apache-2.0, OpenBB Apache-2.0 since v5, Qlib MIT; ideas only, nothing imported) and how the three books map onto the design.

**Verified here:** tests 127/127 after (111 before; none loosened), `tsc --noEmit` clean, `pnpm build` OK. The model path is tested with mocked fetch only. The route is tested in Miniflare with the feature off (as by default), so no network is reachable.

**Not verified:** the real NVIDIA endpoint, free-tier terms and quota for this use, real latency, the live Site, and the browser UI. Discover rows have no case sheet, so the panel is only reachable from the Brief's case sheet.

**Enablement (founder only; not done):** set the Site variable `RESEARCH_TEAM_ENABLED=1` (and optionally `RESEARCH_MODEL` to an allow-listed id). `NVIDIA_API_KEY` is already a Site secret. Leave `SHADOW_READER_ENABLED` as it is.

**Open risks carried forward:** D1 overload in outcome observation (this feature adds no hourly load); Alpaca key rotation still unconfirmed; evidence-score weights unvalidated; IEX is a single-exchange midpoint; share basis unverified; provider news coverage partial.

## 2026-11-12 (late) — Claude Code: outcome observation load fix + Discover case sheet

- **D1 overload (reported in a recent run):** `lib/sentinel/outcome-collector.ts` used to run, for every (case, horizon) pair, a correlated query over all the owner's cases × 4 horizons with JSON NOT EXISTS checks. That is up to 8 such scans per run. It also fetched and archived the stock and SPY bars again for each pair, which meant up to 16 × ~300 KB raw writes. Now there is one D1 batch of three light reads (`dueOutcomePairs`, selecting only symbol and cik, not whole case bodies, with at most 400 oldest cases), matching in memory, one bar request per symbol per run, and SPY once per run. Each raw payload is written once (INSERT OR IGNORE by hash). Selection order, idempotency, the six-hour cooldown and the outcome record format are unchanged.
- Tests: the horizon test's mocks now allow one request per symbol (previously four). It asserts `requests.bars === 2`, which is a stricter check, and every outcome assertion is unchanged.
- **Discover:** each ranked row has "Open case & research team", which opens the same case sheet as the Brief (`CaseSheet` exported from `components/sentinel/morning-brief.tsx`). That makes the Research team panel reachable from Discover.
- Verified: full test suite, tsc, build (counts in the PR). Not verified: production D1 load after the change, and the browser UI.

## 2026-11-12 (night) — Claude Code: live-site check + security identity v2

**Live Site check** (Claude in Chrome, the founder's session, read-only except one rules-template research run on the EnerSys case):
- Pages and APIs respond: Brief, Discover (ranked by evidence, 141 rows), Following, Practice ($10,000, no trades yet) and Research team (AI off, key configured, model allowed). The rules-template run rendered positives with SEC citations and listed missing items. The Alpaca keys work after rotation: quotes are present on recent cases.
- **Main finding:** 0 strong and 0 watch, and 107 cases waiting for data. Of 152 stored cases, 111 have security status `unverified`. 70 of those failed only because v1 required the provider name to contain "Common Stock", which Alpaca omits for most NYSE names (GEV, COP, ICE, POST, KBR, ENS, HUBS…). That blocks the P/E, so the screen can never pass. Fixed in `security-identity-v2` (this PR). It affects new cases only; stored cases are not rewritten.
- Other observations: 1,621 topic-matched reports are queued against at most 6 assessments per run (known issue 5, capacity). No outcomes yet; that is expected, because the oldest case is from 2026-11-11 and the first horizon needs 8 calendar days. 137 of 152 cases are still `research-screen-v1` from before the v2 deploy. On Discover, the greeting, coverage notice and long disclaimer push the ranked list below the fold.
## 2026-11-12 (night) — Claude Code: quarterly kill criteria (founder decision: keep yearly and add quarterly)

- `lib/sentinel/criteria.ts`: comparisons accept optional `period: "quarter"` and `basis: "yoy_pct"`. Existing criteria have neither field and evaluate exactly as before; a test checks this byte for byte. Quarterly uses directly reported three-month 10-Q figures only (`quarterlyFigures`, known by the evaluation time). Supported metrics: revenue, net income, operating income, CFO, capex and EPS; anything else is `unknown`. YoY compares with the same quarter a year earlier, with the same tag and a positive base. Sentinel never derives fiscal Q4 (annual minus YTD), so a skipped quarter that ends on the fiscal year end does not break a streak; any other gap is unknown. Alerts show the measured value (the % for yoy) and `period`.
- `thesis-monitor-v2`: a trip from quarterly-only criteria → **Weakening** ("Quarterly early warning: …"); annual/event trips → **Broken**; unknowns still → Can't check (and mention any quarterly trip).
- The Thesis checks help text explains the two options with an example.
- Verified: 134/134 tests (7 new), tsc, build. Not verified in the browser; there are no kill criteria on the live Site yet (both followed companies show "No thesis").

## 2026-11-12 (late night) — Claude Code: case sheet "What changed?" (founder brief: discover improving situations early)

**Baseline:** main 021d666 (#25 and #26 merged, confirmed via the GitHub API); `node --test tests/*.test.mjs` 136/136.

**Built (branch `case-what-changed`):**
- `lib/sentinel/case-context.ts`:
  - `whatChanged(pack, case)` reuses `buildEvidencePack` (SEC facts filed **and** recorded by the case time) and `templateReading`. Each line is tagged as a reported claim, SEC fact, computed value, rule reading or missing item.
  - A % change is shown only for periods about a year apart, with the same reporting tag, similar period length and a positive base; otherwise there is no change and the reason is given.
  - Expectations and guidance are always `unknown`, because Sentinel has no such data.
  - `priceContext()`: before = 20 matched sessions ending at the last NY close before publication (flagged known at case time); after = up to 20 completed sessions (flagged as later than the case). Sessions not finished at fetch time are excluded, and only dates present for both the stock and SPY are used. DST-aware close time. It never says the event caused the move.
- `app/api/case-context/route.ts`: owner-scoped GET. Bars are fetched only with `?prices=1` (a user click), archived in `raw_event`, reused for 6 h via `source_state`, and never part of the hourly run. Missing ticker, publication time, credentials, 429 or HTTP errors → `unavailable` with the reason.
- `components/sentinel/what-changed.tsx` sits in the case sheet above the evidence score, so it is reachable from both the Brief and Discover (button labels say "Open case: what changed & research team").
- Labels: v2 `INVESTIGATE` now displays as **Meets research rules** (it was "Strong case"); stored conclusions, the v1 label and outcome-group partitions are unchanged and tested. Brief counters and headings were renamed to match.
- The Research team is unchanged: price data is licensed market data and is not added to the shareable pack or sent to any model.

**Verified:** 144/144 tests (136 before; none loosened). New: `tests/case-context.test.mjs` (7) and a Miniflare test covering owner isolation, no network until asked, archive/reuse, an unchanged case and ranking, and an unavailable ticker. `tsc` clean, `pnpm build` OK.

**Live state (read-only check via Chrome, about 20:53 UTC):** the last scan was 20:20 UTC (partial), with 1,621 queued. No case created since #25 was published yet (all 9 v2 cases still carry the v1 identity). 0 outcome records and 0 outcome attempts: the oldest case is from 2026-11-11, and outcomes need `horizonWaitDays(5)` = 8 calendar days plus 6 matched completed closes, so the outcome-load fix (#24) **has not run against real due pairs and remains unverified in production.**

**Not verified:** the browser rendering of the new section; real Alpaca bar responses for a real case (mocked only).

**Separate follow-ups (not done, by instruction):** discovery capacity (6 per run vs 1,621 queued); queue order and batch limits are unchanged.

## 2026-11-12 (late night) — Claude Code: Practice risk check prototype (founder roadmap: portfolio risk and Monte Carlo)

Started only after the "What changed?" PR (#27) was complete, tested and opened. This branch (`practice-risk`) is built on #27, so merge #27 first.

- **Data checked first:** Practice positions are live-marked from IEX quotes (`practiceSnapshot`). No daily history was stored per symbol, so the case-sheet bar fetch was moved into a shared helper, `lib/sentinel/daily-bars.ts`: on demand, archived append-only in `raw_event` (source `alpaca:iex:daily-bars:*`; renamed from `case-bars`, which was never deployed), reused for 6 h. The live Site has no open practice positions yet, so on real data the check will show "No open Practice positions" until a trade exists.
- **`lib/sentinel/practice-risk.ts` (pure):**
  - Concentration: weights incl. cash, largest position, effective number of positions, and a flag above 25%. An unpriced position blocks it.
  - Coverage: closes per symbol and shared trading days; at least 120 needed.
  - Simulation: a historical bootstrap of whole shared days, which keeps co-movement with no normality assumption. 10,000 paths, a 20-session horizon, a 252-day lookback, the mulberry32 seed 20261112, cash at 0%, holdings held unchanged.
  - Outputs: VaR and ES at 95%, percentiles, annualised volatility, a correlation matrix, and stresses (−10% / −20% on all positions, and the worst actual 20-session stretch replayed).
  - Assumptions and limits are listed in the output. Anything insufficient shows `unavailable`.
- **`GET /api/practice-risk`:** owner-scoped and read-only (no record written, no trade). `components/sentinel/practice-risk.tsx` adds a "Run risk check" button in the Practice tab.
- **Verified:** 152/152 tests. New: `tests/practice-risk.test.mjs` (7 tests: reproducibility, an exact constant-return case, ES ≥ VaR, cash dilution, correlation, concentration maths, missing/short/unshared history, extreme inputs). One Miniflare test covers an empty portfolio, the ok path with mocked bars, reproducibility with archive reuse, and an unchanged Practice record count and trades. `tsc` clean, build OK. Not verified: a browser view, real Alpaca history for real positions, or Worker CPU time with 12 positions (estimated 2.4M multiplications per run).
- **Known limits / next:** independent day draws ignore volatility clustering (a block bootstrap is next); no SPY beta yet; gross of costs; a fixed horizon.

## 2026-11-13 — Claude Code: idea card, identity and price reliability, automated Practice experiment (founder brief "my investment Jarvis")

**Baseline:** main 021a518 (#27 and #28 merged); `node --test tests/*.test.mjs` 152/152. Full assessment for the founder: `docs/VISION-ASSESSMENT.md`.

**Live Site, read-only check about 12:30 UTC (Claude in Chrome):** last scan 11:22 UTC, complete; 2,097 queued (1,621 the evening before); 200 recent cases, 75 on screen v2, **all WAIT**; 0 outcome records; Practice empty; #27/#28 endpoints respond. Of 52 cases assessed under security-identity-v2, 35 were ordinary shares and every one failed on "A recent, narrow, recorded IEX quote is unavailable". Cause: off-hours the IEX latest quote is the stale closing quote with a very wide spread (TSLA 374.96/413.75 at 05:25 UTC). Only one case ever had a P/E (COST, in market hours, under screen v1). The AMS case exists as described by the founder: "ams-OSRAM Reports Q3 2026 Financial Results" stored against American Shared Hospital Services, WAIT, score 50.

**Codex branch `codex/automated-practice-experiment`:** exists (3 commits on 021a518): a pure planner and 4 tests, not connected to anything, and its own HANDOFF entry listing what was missing. Not merged. Its policy numbers were kept; the module was rewritten as `lib/sentinel/auto-practice.ts` with the gaps it listed filled. That branch can be closed after this PR.

**Built (branch `idea-card-auto-practice`):**
- `lib/sentinel/event-match.ts` (`event-match-v1`): `named_in_headline` / `named_in_summary` / `name_conflict` / `ticker_only` / `unknown` from the stored headline and provider summary. Stored on new cases as `eventMatch`; older cases are read with the rule from their stored text (nothing rewritten).
- `lib/sentinel/last-close.ts` + `priceAssessment` (`price-basis-v2`): when no eligible live quote exists and the security is an ordinary share, the case fetches a 10-day window of IEX daily bars through the shared archive and uses the last completed close (at most 5 days old). `price.basis` is `live_midpoint` or `last_close`, with `priceLabel` and a limitation text. Screen rules R1–R3 and `research-screen-v2` are unchanged, but **more new cases will now reach MONITOR or INVESTIGATE**, so compare outcomes by `price.basis` as well as by label. Hourly load: at most 6 small bar requests per run, only for cases without a live quote.
- `lib/sentinel/discover-rank.ts` → `discover-rank-v2`: `name_conflict` rows go last and say why; every row carries `eventMatch`; Discover shows a warning when the company is not named.
- `lib/sentinel/idea-card.ts` (`idea-card-v1`), returned as `idea` by `GET /api/case-context` and shown above "What changed?" (`IdeaCard` in `components/sentinel/what-changed.tsx`). Deterministic; no model; no upside figure.
- `lib/sentinel/auto-practice.ts` (pure rules and ledger fold), `lib/sentinel/auto-practice-run.ts` (runner), `app/api/auto-practice/route.ts`, `components/sentinel/auto-practice.tsx` (in the Practice tab), and one step at the end of the hourly MCP run. Records: `auto_practice_control`, `auto_practice_decision`, `auto_practice_close`, `auto_practice_run`. Separate $10,000 from manual Practice. **Off until the founder clicks Start.** Rules are in `AUTO_RULES_TEXT`.

**Verified:** 170/170 tests (152 before; one assertion changed on purpose: the rank version string v1 → v2). New: `tests/idea-and-identity.test.mjs` (9), `tests/auto-practice.test.mjs` (8), one Miniflare end-to-end test (off-hours case → last close → INVESTIGATE → start → skip of the mismatch → fill on fresh quotes → no double fill → idea card and rank → stop → time exit → hourly step → manual Practice untouched → UPDATE/DELETE rejected). `tsc --noEmit` clean, `pnpm build` OK.

**Not verified:** anything in a browser; real Alpaca daily bars at the hourly step; the experiment against production D1 or real quotes; whether the Sites scheduler's request budget still fits with the extra step; the outcome-load fix (#24) against real due pairs (none due until about 19 November).

**Known limits of the experiment:** time exit only; oldest-first selection; fills at an IEX midpoint with a flat 15 bp cost per side; no dividends; needs market hours; one experiment at a time; `auto_practice_run` is written only when a check changed something.

**Next, in order:** (1) separate small PR adding `CREATE INDEX signal_owner_kind_time ON signal_log(owner, kind, created_at)`, since most queries walk every owner row; (2) discovery capacity; (3) founder starts the experiment after publishing and reviews the first fills; (4) Practice value shows "unknown" off-hours for the same wide-quote reason; (5) outcomes grouped by `price.basis` and `eventMatch.level`.

## 2026-11-13 (afternoon) — Claude Code: useful ideas on Brief and Discover, Practice layout, queue workload (founder brief "make Sentinel's ideas useful")

**Baseline:** main 02b2915 (#29 merged and published); 170/170 tests.

**Live Site, read-only (Claude in Chrome). No Practice record was changed.**
- 13:23 UTC: experiment active since 12:51 UTC; no hourly run had happened since the start (last scan 12:21), so nothing had been considered. Cash $10,000, no positions, no skips.
- 13:33 UTC: the 13:26 run was the first on the new version. It assessed 3 cases (not 6). **Last-close pricing works on real data:** Mastercard P/E 39.5 and Williams-Sonoma P/E 28.3, both `last_close`, both MONITOR, the first non-WAIT cases on screen v2. The experiment looked at those 3 cases; none met the rules, so nothing was opened, waiting or skipped. The market was closed (opens 14:30 UTC). Queue 2,241. Outcomes 0.
- **Found from that run:** Williams-Sonoma's own earnings release ("Williams-Sonoma, Inc. Announces Third Quarter 2026 Earnings…", evidence 85, P/E 28.3) failed only rule R2 "direct company role". Cause: the headline rule matched "Williams", then saw "-Sonoma, Inc." instead of a verb. Fixed as `headline-relevance-v3`.
- Not verified: any run during market hours; any fill; hourly-run errors (the MCP response is not visible from the browser).

**Database workload (measured, `scripts/db-workload.mjs`, synthetic data shaped like production, local Miniflare D1):**
- The dominant cost was the assessment queue pick: two correlated NOT EXISTS subqueries, run 6 times per hourly run. 805,177 rows read per call after one day of data, 11.3 million after a week (68 million per run). The Brief/Discover pending count used the same shape (6.6 million rows per page view at a week).
- The proposed index `signal_log(owner, kind, created_at)` is **not the fix**: it cut that query's rows by 1.7× but SQLite chose a worse plan and it took 31 s instead of 0.9 s at a week of data. It does help the small unbounded reads (ledger, practice records). It is not shipped; it needs testing against every remaining query first.
- Shipped instead: `discoveryQueue()` reads candidates, cases and attempts for the last 96 hours once per run and matches in memory (about 30,000 rows per run at a week of data). Same pick order (existing order tests pass unchanged). The pending count on Brief and Discover uses it. **Behaviour change:** reports older than 96 hours are no longer assessed, and the pending count covers 96 hours. The experiment ledger is one read instead of four.
- No migration in this PR. Append-only triggers untouched (36).

**Built (branch `useful-ideas-practice-ux`):**
- `lib/sentinel/idea-select.ts` (`idea-select-v1`), `app/api/ideas/route.ts`, `components/sentinel/idea-list.tsx`: "Where to look first" at the top of Brief and Discover. Up to five companies: cases that meet the rules first, then the closest (evidence ≥ 60, not a mismatch, not analyst-only), each with identity, what happened and when, why look, SEC changes with period and filing link, price before/after vs SPY (loaded per card from archived daily bars), P/E with its basis, strongest counterpoint, gaps and next check. When nothing qualifies it says why (counts and the most common gap) and links to all assessed cases.
- `lib/sentinel/case-idea.ts`: shared by `/api/case-context` and `/api/ideas`.
- `lib/sentinel/news-assessment.ts` → `headline-relevance-v3` (see above). New cases only. **More cases will pass R2.**
- Practice: the automated experiment is first, with a "Last check" line (every check is now logged as `auto_practice_run`), US market open/closed, and a "research case" link on every position, waiting item and skip. Manual trades sit under their own heading. No rule, accounting or record format changed.
- `docs/INVESTMENT-ROADMAP.md`.

**Verified:** 175/175 tests (170 before). Changed on purpose: `remaining` is a number again (was null), the run-log count (every check logged), the relevance version string. New: `tests/idea-select.test.mjs` (4), a relevance-v3 test, and ideas/queue-window assertions in the Miniflare end-to-end test. `tsc --noEmit` clean, `pnpm build` OK.

**Not verified:** browser rendering; the ideas page against production data and real bars; production rows read (D1 metrics are not visible from here); whether Sites applies new files under `drizzle/` automatically.

**Next:** (1) after publishing, check the 15:26 and 16:26 UTC runs for the first "meets research rules" case and the first fill; (2) confirm events from SEC 8-K/10-Q filings; (3) split the hourly run and raise the batch above 6; (4) the index, tested against all queries, as its own PR; (5) outcomes table by label, band, price basis and event type once results arrive.

## 2026-11-13 (later) — Claude Code: Investment thesis panel in the case sheet (founder brief "first version of Sentinel's investment reasoning")

**Baseline:** main 85a5b01 (#30 merged and published); 175/175 tests.

**Live Site, read-only at 13:59 UTC (no Practice record changed, experiment not started or stopped):**
- #30 is live: `/api/ideas` answers. 224 cases in 7 days; 0 meet the rules, 2 watch, 79 not enough data, 2 probable wrong-company, 17 analyst-only. "Where to look first" shows five "closest" companies, Williams-Sonoma first.
- Experiment active since 12:51 UTC, $10,000 cash, no positions, no skips, nothing waiting. It has seen 3 cases, none eligible. **No virtual fill has occurred.** No check record exists yet: the only run since the start (13:26 UTC) was on the version that logged checks only when something changed.
- Last scan 13:26 UTC, partial (more pages remained); 3 cases assessed in that run. Queue count 2,240. 0 outcomes.
- **Not verifiable from here:** hourly-run errors, and whether the queue rewrite reduced database reads (no run had happened on the #30 code when checked; D1 metrics are not visible).

**Built (branch `investment-thesis-panel`):**
- `lib/sentinel/thesis.ts` (`investment-thesis-v1`, pure): A why the case appeared (event, source, times, match supported / uncertain / likely wrong, analyst opinion vs company announcement vs report about the company vs unclear) · B up to three supporting observations (one revenue comparison, profitability, cash flow first), each with comparison basis, periods, filing link and what it does and does not establish · C up to three challenges, evidence-supported first, then explicit unknowns · D P/E with its actual price basis, time, EPS period and limitation, plus the on-request price move vs SPY marked "known when assessed" or "later" · E up to three research questions from the case's topic and gaps. A likely wrong-company case gets no supporting observations and `promoted: false`.
- Reuses `buildEvidencePack` → `whatChanged` (so a % change exists only where the context already judged the periods comparable), `caseEventMatch` and `priceContext`. No second engine, no model.
- Served as `thesis` by `GET /api/case-context` (rebuilt with prices on `?prices=1`); `components/sentinel/thesis-panel.tsx` is the first block of the case sheet (Brief and Discover). "The idea in brief", "What changed?", the score and the Research team are unchanged below it.
- "Where to look first" cards: "Reason for attention" and "Counterpoint" now come from `thesis.summary` (the first supporting observation and the first challenge or labelled unknown), and the button reads "Open full case and thesis". Selection and order are unchanged.
- Practice: "Last automated check" block from the stored `auto_practice_run` via `checkStatus()`: time, trigger, market open at that time, opened/closed/waiting/skipped, cases seen. New run records also store `market: {regularHours, freshSpyQuote}` (New York clock; holidays not checked). A field an older record lacks shows "unknown". No rule, accounting or existing record changed.

**Verified:** 183/183 tests (175 before; no existing assertion changed). New: `tests/thesis.test.mjs` (8: positives, counter-evidence, mismatch, analyst vs announcement, invalid comparison periods, filed-after-assessment exclusion, price/valuation timing, Practice status) and route assertions in the Miniflare end-to-end test (case sheet and dashboard share the same observations; mismatch not promoted; stored case byte-identical after reading; check status). `tsc --noEmit` clean; `pnpm build` OK.

**Tested with mocks only:** everything in the panel. SEC figures, quotes and bars are fixtures; the price-move section has not run on real bars.

**Not verified:** browser rendering of the panel, the cards and the Practice block; the panel on a real production case.

**Limits of v1:** observations come from annual and quarterly totals only (no segments, margins or guidance); "company announcement" is read from headline wording, not confirmed against a filing; profitability and cash flow use the latest annual figures; expectations are always unknown.

**Next:** confirm the event against the company's 8-K/10-Q; add margins and the newly filed quarter; verify the first market-hours check and fill on the live Site.

## 2026-11-13 (evening) — Claude Code: per-stage status for the hourly refresh (founder brief "discovery throughput and event verification", Goal 1 only)

**Baseline:** main 2322816 (#31 merged); 183/183 tests. Branch `pipeline-stages`. Goal 2 (event verification against SEC filings) is deliberately NOT in this PR; it is a separate, later piece of work.

**What the pipeline actually is (read from `app/mcp/route.ts`):** one external call runs, in order and in one request: SEC filings (≤5 companies, no time budget before this PR) → saved-company news (≤20 companies, no budget) → discovery collection (≤5 pages × 50, checkpointed) → assessment (≤6 cases, 35 s) → outcomes (≤8 pairs, 20 s) → Practice mark → automated experiment step. Each stage was already inside its own try/catch, so one stage throwing did not stop the others.

**Defects found:**
1. `isError` reflected only the filings results. A failed or partial news, discovery, assessment, outcomes or experiment stage still returned a clean success. (The old test even asserted `isError=false` while every news check had failed.)
2. No stage reported its elapsed time, and nothing recorded a run, so stage times and failures could not be read afterwards. That is why production behaviour is still unknown.
3. Filings and news had no time bound, so a slow SEC could consume the request before assessment started.

**Built (`pipeline-v1`):**
- `lib/sentinel/pipeline.ts` (pure): stage list, `parseStages`, `statusOf` (an unrecognised result shape is `failed`, never a pass), `runStage` (times a stage, turns an exception into a `failed` record), `summarise`. Statuses: complete / partial / idle / failed / skipped. Any failed stage means the run is not complete; partial (work remains) is not an error.
- `app/mcp/route.ts`: the hourly tool takes an optional `stages` list (default = all, original order, original response keys all kept). New `pipeline` object in the response: overall status, failed/partial/skipped lists, per-stage `{status, elapsedMs, message}`. `isError` is now true when any stage failed. The filings stage stops starting new companies after 30 s (a protective cap, NOT a measured value; deferred companies are the oldest-checked, so they go first next run) and reports `deferred`.
- Each run appends one `pipeline_run` record (no migration: it is just a new `kind`; the append-only triggers cover it). `GET /api/pipeline` returns the last 12 runs for the owner. No contact email or secret is stored.
- `assessDiscoveryBatch(owner, email, {limit, budgetMs})`: defaults unchanged (6 cases, 35 s). It now reports `budgetExhausted`, `elapsedMs` and per-case `elapsedMs`. **The batch size was not raised**: no measurement supports it.

**Deliberate behaviour change:** one existing assertion in `tests/work-order03.test.mjs` was changed. It expected `isError=false` while every news check had failed; it now expects `isError=true` and the failed stage named. The ChatGPT scheduled task will therefore see `isError` more often (any failed stage). That is the intent.

**Verified:** 192/192 tests (183 before + 9 new: 6 pure in `tests/pipeline.test.mjs`; 3 in `tests/work-order03.test.mjs` covering budget exhaustion with resume and no duplicate cases, two overlapping runs creating no duplicate case, and the stage selector, run record, owner isolation and append-only protection). `tsc` clean, build OK. Case ids are derived from the candidate and inserted with `INSERT OR IGNORE`, which is what makes overlap and retry safe.

**Measured on synthetic data (`scripts/db-workload.mjs 7000`, local Miniflare; NOT production):** at 7,395 `signal_log` rows (2.3 days) one full run reads about 62,700 rows by the current queries: queue 17,800 (bounded by the 96-hour window), Practice records 7,400 and the experiment ledger 4 × 7,400 (both scan the owner's whole history, so they grow with all data), experiment candidates 7,700. With `signal_log(owner, kind, created_at)` the same run reads about 17,800: the ledger reads fall to a few rows, and the index no longer slows anything measured now that the old queue query is gone. An assessment-only run reads only the queue (~17,800 at this size, bounded by the window). **The index is a candidate for its own PR** (it needs a migration and a re-test against every query); it was not added here.

**Cannot be measured from here, so not claimed:** per-stage wall time against real SEC / Alpaca providers, the platform's request time limit, production row reads, whether the queue rewrite helped. The new run records are what will show stage times after a few hourly runs: read `GET /api/pipeline`.

**Throughput:** code alone does not raise it. Capacity is about 6 cases per run, and the queue is thousands. The practical lever is a **second ChatGPT scheduled task** that calls the same tool with `{"stages":["assessment"]}` (every 30 minutes suggested: about 17,800 rows per run at the test size, so roughly 0.85M rows a day; every 15 minutes doubles that). Nothing was created or changed in the scheduled tasks. The existing hourly task keeps working unchanged. The Cloudflare free D1 allowance (5M rows read per day, from general knowledge) has NOT been checked for the Sites platform.

**Next:** (1) after publishing and a few hourly runs, read `/api/pipeline` and choose the batch size and schedule from the real stage times; (2) the kind index as its own PR; (3) Goal 2, event verification from SEC 8-K/10-Q text, as a separate PR.

## 2026-11-13 (night) — Claude Code (Opus): event verification against the company's SEC filings (brief "discovery throughput and event verification", Goal 2)

**Baseline:** main 7fab07b (#32 merged); 192/192 tests. Branch `event-verification`. Not published; no live check done in this session.

**What exists now (`event-verify-v1`):**
- Pure rules `lib/sentinel/event-verify.ts`. Three questions are kept apart: (1) company connection = existing `event-match-v1`, unchanged; (2) event evidence = does an examined 8-K by this company name the headline's counterparty; (3) stage = from 8-K item numbers only (1.01 agreed, 2.01 completed, 1.02 cancelled), compared with the headline's wording.
- Counterparty = the capitalised name after a cue word ("with", "from", "acquires", "to buy"...), with legal suffixes, generic title-case words and the company's own name removed. Amounts are matched only verbatim (spacing and unit words normalised, no arithmetic). **An amount alone never connects a filing.**
- Runner `event-verify-run.ts`, on demand only (case sheet button, `POST /api/event-verification`), never in the hourly run: submissions via `secFetch` (cached ≤24 h); at most 3 in-window 8-Ks (2 days before to 6 after publication, nearest first) plus up to 2 later 8-Ks with item 1.02/2.01 (timeline only); per filing the primary document and up to 2 EX-99 exhibits from `index.json`. SEC limiter, identifying User-Agent, 12 s per request, 5 MB cap, 25 s budget, Archive URL allow-list. Documents are archived (R2 + `raw_event`; accession folders are immutable, so reused). 60 s cooldown per case; record id derives from the sources, so a re-check of identical sources appends nothing.
- States: not_checked · supported · insufficient · conflicting · unavailable · wrong_company · not_company_event. Wrong-company and analyst-only cases never reach a filing. A termination filed on or before publication against an agreed/completed headline is `conflicting` (unresolved, not decided). A later termination is a timeline note on a `supported` result.
- Each evidence item stores accession, form, filed date, `knownFrom` (end of filing day), document URL, the verbatim span (≤320 chars, plain text), when Sentinel read it, and `availableAtAssessment`. A filing found later is shown as "filed after the case was assessed", never as known at the time.
- UI: "Event evidence" line under the company match in section A, with the button, spans, filing links and an "examined" fold. Never green. One thesis sentence reworded (it said "Sentinel has not checked it against a company filing"; now it points to Event evidence).

**Verified:** 204/204 tests (+12): 11 pure in `tests/event-verify.test.mjs` (claim extraction, HTML/entities/spans, window, ams-OSRAM vs American Shared Hospital Services, analyst opinion, unrelated filing in window, matching fixture with point-in-time flags, amount-only, proposed deal, agreement-not-completion, later cancellation vs prior cancellation, unavailable variants) and 1 Miniflare end-to-end (submissions + index + exhibit mocked: supported with span and raw id; old 8-K and 10-Q not examined; retry reuses the record with no SEC call; owner isolation; case body unchanged; record immutable; SEC 503 → unavailable). `tsc` clean, build OK. No migration (new `kind` only).

**Mocks only:** every SEC response. Never run against real EDGAR from here.

**Cannot establish (by design):** terms, financial effect, whether a deal closes; events not reported in an 8-K (most product news, analyst views, many contracts below materiality); foreign issuers (6-K/20-F) show unavailable; headlines with no named counterparty stay insufficient. Name matching is literal: an abbreviation or a different legal name in the filing is missed (false insufficient), and a common word that slips through the filters could produce a false supported. The fixture set is small and does not measure production accuracy.

**Not verified:** browser rendering; a real EDGAR 8-K; how often real cases come out supported vs insufficient.

**Next:** after publishing, run the check on a few real cases (EMCOR if still present) and read the spans by eye; if the counterparty rule misses often, look at the misses before loosening it. Do not feed `supported` into the screen, score, ranking or the experiment without a new version and the founder's approval.

## 2026-11-14 — Plain-English case brief

The first case screen now explains why a report appeared, gives up to two numbered, sourced comparable growth observations when available, and explains the recorded P/E in everyday terms. It states when comparable positives or price data are unavailable and does not change research decisions, ranking or Practice. News remains a reported claim. The display is deterministic and does not imply that a case is a buy recommendation; check the source and limitations. Existing source details remain in the expandable sections. The case-specific financial explanation is limited by the available recorded data; it is not an AI-generated investment thesis.

## 2026-11-14 — Investment decision preparation

Founder requested eventual buy/no-buy recommendations. Added investment-readiness-v1 as a read-only decision-preparation view, separate from screening and the frozen Practice experiment. It displays recorded sales, annual net income and operating cash flow when available, a historical price/earnings comparison, event-evidence guidance and explicit blockers. It always reports insufficient evidence for a recommendation: the current data and unvalidated rules cannot support a meaningful buy/no-buy conclusion. No changes to historical cases, rankings, rules or orders. A future actionable model requires a separately specified and validated method, point-in-time inputs and versioning; user authorization to pursue buy/no-buy output is recorded here.

## 2026-11-14 — Mobile case overview redesign

The case sheet now has a dark mobile-first overview with Overview, Financials and News tabs, a research-status card, sourced key metrics and an annual/quarterly revenue comparison where two compatible non-negative periods exist. Data remains from the original case-time evidence; no projections, prices or buy recommendations are invented. Existing source, thesis, verification, research team and virtual Practice controls remain in the case. Comparison data that cannot be charted is explicitly unavailable. No screening or experiment logic changed. The managed preview failed to start, so the layout was not visually verified in a browser.
## 2026-11-14 — Claude Code (Opus): market comparison around events (founder brief "event-driven factor analysis")

**Baseline:** main 54304eb (#33 merged); 204/204 tests. Branch `market-model`. Not published. The live Site was not checked against GitHub in this session; the founder's briefs mention a mobile case redesign and a decision-preparation view that are not in GitHub `main` or any branch I could see. Neither is in this source, so neither could be preserved or broken here.

**Built (`market-model-v1`, pure, `lib/sentinel/market-model.ts`):**
- Sensitivity: OLS with intercept, r_stock = α + β·r_SPY + e, on simple daily close-to-close returns over matched dates (both series have a completed bar; a stock gap is skipped, so both returns always span the same dates). Window: up to 252 returns ending at the last close strictly before publication. Requires ≥120 returns, stock prices on ≥90% of SPY sessions, and the stock's last pre-event bar within 3 SPY sessions of SPY's. Reports β, α, R², SE(β) and a ±1.96·SE range, matched and missing days, dates. Wording: "about X% for each 1% move in the market"; "most ... lined up with the market" only when R² > 0.5 ("some" from 0.2, else "little").
- Event: matched sessions after that close, at 1/5/20 when available. S = Π(1+r_s)−1, M = Π(1+r_SPY)−1, E = Π(1+β·r_SPY)−1, adjusted A = S − E. **The intercept is deliberately excluded from E**: a past average drift is not a market-based expectation. Also returned, never mixed: the with-intercept version, CAR = Σ(r_s − α − β·r_SPY), and the existing simple S − M. Each horizon has `laterInformation` (closed after the case's assessment time).
- Gross; Alpaca IEX bars with adjustment "all" (splits and dividends, as known when fetched). Unavailable, with one short "needed" sentence, for: wrong adjustment basis, no publication time, no pre-event session, stale stock prices, <120 days, <90% coverage, zero market variance. Invalid bars are dropped.
- Peer comparison: **unavailable by audit.** Sentinel stores only today's SEC industry code, only for companies it has ingested, and keeps prices only for symbols someone looked at. A credible peer comparison needs a peer list as it stood on the event date plus archived prices for each peer. No bulk download was made.

**Wiring:** `casePrice` (case sheet, on request only: "Show how the stock moved vs SPY") now fetches from 400 days before publication instead of 45, and returns `{...priceContext, marketModel}` from the same archived bars. price-context-v1 output is unchanged (it reads the last 20 sessions before and up to 20 after). Nothing is stored; no case, outcome, screen, score, ranking or Practice record is read for writing or changed. UI: `components/sentinel/market-model.tsx` under the stock-vs-SPY move in section D: beta, two plain sentences, a table (stock · SPY · expected from market · market-adjusted, with "Later" tags), and a details fold with method, range, R², intercept variant, CAR, the simple difference, basis, limits and the peer gap. No colour for good or bad.

**Verified:** 212/212 tests (+8 in `tests/market-model.test.mjs`: hand-checked OLS (x=[1,2,3,4], y=[2,4,5,8] → β 1.9, α 0, R² 1−0.70/18.75); known β 1.5 and α 0.0002 recovered from prices; positive and negative event jumps with independently computed S, E, A, CAR and S−M; intercept variant; no look-ahead (post-event prices leave β and R² unchanged; sessions unclosed at fetch are dropped; publication after the close); later-information labels; all unavailable states; small gaps; wording; peers. Plus a route assertion in `tests/work-order03.test.mjs`: with ~40 days and flat SPY the model says unavailable with what it needs.) `tsc` clean, build OK.

**Real-data feasibility example: not possible in this session.** The sandbox cannot reach Alpaca, the founder's key must not be used here, and the live Site does not have this code. First real check: after publishing, open a case on the Site, click "Show how the stock moved vs SPY", and compare beta with a public source for the same window (expect small differences: IEX closes, and a different window).

**What this is not:** a forecast, a probability, evidence of an edge, or evidence that an event caused a move. Correct arithmetic on one stock says nothing about whether market-adjusted moves after Sentinel's cases are useful; that needs the outcome record by label and band.

**Next (each its own decision):** add market-adjusted moves to the outcome record as a separately versioned, append-only observation, so outcomes by evidence band can be read market-adjusted; a beta line on the future company page; the pairs study only with the prerequisites in `docs/PAIRS-STUDY-BRIEF.md`.

## 2026-11-14 (later) — Claude Code (Opus): company page v1 (founder: "fix it and update Sentinel", after the Lovable prototype)

**Baseline:** main f586e11 (#34 merged); 212/212. Branch `company-page`. Not published.

**Design reference:** Lovable project "Signal Scout Investment Desk" (sample data only). Read through the Lovable connector; no Lovable credits spent and nothing copied from it except the layout. Fixed against the prototype: each event's own company match (the prototype hard-coded "named"); user-facing status labels instead of the stored INVESTIGATE; automatic chart scales; "View as table" for both charts; the assessment states what is actually missing (the prototype's sample contradicted itself: "missing a P/E under 30" next to P/E 24.1).

**Built:** `/company?symbol=` (`app/company/page.tsx`, `components/sentinel/company-page.tsx`), `GET /api/company-page` (owner-scoped, read-only), pure builder `lib/sentinel/company-page.ts` (`company-page-v1`). Content and sources are listed in AGENTS.md. Entry points: "Company page" on idea cards and in the thesis panel header. "Open full research" opens the existing case sheet (WhatChanged plus Research team) in a side panel; Escape or a backdrop click closes it. Follow uses the existing `POST /api/watchlist`. "Practice with virtual money" links to the Practice tab (it works at any hour; the note says trades price only in US market hours). No new rule, score, label, schema or record kind. The only writes are the shared IEX price archive (as the case sheet already does) and Follow, which is the existing watchlist action.

**Verified:** 218/218 (+5 pure builder tests in `tests/company-page.test.mjs`: labels never promote v1 INVESTIGATE; key-figure change rules (negative base, two-year gap), negative FCF kept, P/E only from the case; quarterly gap; price ranges, staleness and markers; per-event match and verification, wrong-company not promoted, no-case state, no advice wording. +1 Miniflare route test: real request with mocked bars, owner isolation 404, unknown ticker 404, bad ticker 400, case unchanged, nothing appended to the record log.) `tsc` clean, build OK.

**Not verified:** any browser rendering (desktop or mobile), keyboard navigation in a real browser, real SEC figures and real IEX prices on the page. The sandbox cannot reach the founder's Chrome or the Site's database.

**Before publishing (ask Codex):** confirm the deployed Site has no code that is missing from GitHub `main`. Earlier briefs mention a mobile case redesign and a decision-preparation view that are not in `main`; publishing `main` would replace them. Then open `/company?symbol=<a ticker with a case>` on desktop and phone and check that the price chart, key figures, financials, events, side panel and Follow work.

**Known limits:** the case lookup uses `json_extract(body,'$.symbol')` over the owner's discovery cases (a scan; fine at today's size, revisit with the planned index). Companies are reachable only if they have a case or are followed; there is no global search yet. Industry code is today's SEC code, shown as a number.

<!-- The two entries below were written on the deployed Site by Codex (14 Nov) and reconciled into GitHub on 15 Nov. -->
### Workspace visual refresh
- Extended the company page's dark visual language to the main workspace, navigation and research cards, with mobile-sized controls. Existing screen decisions and data flows are unchanged.
- The managed local preview timed out during startup in this environment; verify the published screens visually on mobile and desktop.

## 2026-11-14 — Remaining workspace pages visual refresh

Refined Discover, Following and Practice using the dark company-page visual language. Discover introduces the research feed and keeps provider limitations visible in a disclosure; Following uses clearer company cards and direct company-page links; Practice presents manual positions as cards on small screens while retaining the full desktop table and all virtual-portfolio operations. Older watchlist controls, sample alerts and market news remain available in expandable sections. No data, screening, evidence-score or automated experiment logic was changed. Managed preview startup timed out; mobile and desktop rendering and interaction need visual verification.

## 2026-11-14 (afternoon) — Claude Code (Opus): company page polish after the first live check

**Live check (read-only, Chrome, ~12:45 UK):** #35 is published. `/company?symbol=EME` renders with real data (last close $659.47 on 13 Nov, 6M chart with the event marker, SEC key figures with 10-K links, FY2021–25 financials, assessment "Meets research rules", evidence 100/100). EMCOR is the first case shown as meeting all three research rules. `/api/pipeline`: the 11:18 hourly run was complete in 82 s (filings 38 s, news 4 s, discovery <1 s, assessment 38 s, outcomes idle, experiment 2 s). Single-stage runs at 12:22–12:23 (probably Codex's post-publish check). No recurring assessment-only schedule was seen yet.
**Fixed (branch `company-page-polish`):** the expectations unknown appeared twice on the assessment card (an unknown counterpoint now replaces the fixed line); the P/E note read "IEX midpoint (IEX midpoint)" and now says "Price: …" with the period labelled "EPS for year to"; the financials axis uses $B when values reach a billion. 218/218 tests, build OK. Not rechecked in a browser.

## 2026-11-15 — Claude Code (Opus): investment case research prototype (spec v3.2)

**Baseline:** main 33a1905 (#36 merged); 218/218. Branch `investment-case`. Not published. Spec: Project doc `claude/sentinel-investment-case-spec-v3.2-2026-11-15.md` (after three review rounds with ChatGPT and the founder).

**Built:** pure `lib/sentinel/investment-case.ts` (`investment-case-v1`): checks, characteristics, four mechanisms, verdict precedence, observation rules (`observe`, `combine`); runner `investment-case-run.ts` (point in time: `companyFile(..., asOf=case time, 'recorded')`, IEX closes completed before the case, latest filing check); `GET/POST /api/investment-case`; panel on the company page ("Investment case · Research prototype", button "Assess the investment case"). One append-only `investment_case` record per case and version (id from owner, case and version); a repeat returns the stored record. No migration.

**Founder rules applied:** unavailable or unchecked = unknown, never "not a concern"; turnaround requires a supported runway check or positive annual operating cash flow; a mechanism with both a not-applicable and a contradicted condition is *not applicable* (precedence not applicable > contradicted > supported > not established), and every condition is still listed.

**Verified:** 239/239 (+20 synthetic cases in `tests/investment-case.test.mjs`: all 13 from spec section 10, plus the unknown-not-concern rule, the turnaround viability rule, not-applicable vs contradicted, material concerns, held up while the price fell, the listing-notice window, and no advice wording; +1 Miniflare route test: one record, reuse, owner isolation, case unchanged, record immutable, no experiment record). `tsc` clean, build OK.

**Not verified:** real companies (needs the deployed Site and its data); browser rendering.

**Spec conflicts and gaps found against the real code and data (founder decisions):**
1. *The cover-page share count is not collected* (only us-gaap tags are parsed). "Small company" uses last close × weighted diluted shares, labelled approximate. The share-count flag is always unavailable. Fix: parse `dei:EntityCommonStockSharesOutstanding` in ingest (small change, new metric).
2. *Single-quarter operating cash flow is mostly unavailable:* `quarterlyFigures` keeps only 75–105-day facts, and 10-Q cash flow is year to date. Cash-burn improvement is therefore almost always unknown. Fix: derive discrete quarters from same-basis year-to-date differences.
3. *P/E against its own history is not built* (shown as not checked).
4. *Event verification may be newer than the case.* The record uses the latest check and flags `laterThanAssessment`; the spec doesn't say whether a later check may affect the verdict (it only can via conflicting → insufficient, or the deal mechanism, which never makes a priority).
5. *Later observations:* rules and baselines are recorded and the evaluation functions are tested, but collecting the next filings and returns by verdict is not built (spec build step 5).
6. Company type uses today's SIC code (as the spec states).

**Next:** after publishing, run "Assess the investment case" on EME, SIEB, GOAI and ROLR from their company pages and review the output by hand against the filings (illustrative, not tests). Do not use verdicts for notifications or experiments before that review.

## 2026-11-15 (evening) — Claude Code (Opus): Site and GitHub reconciled

**What happened:** Codex could not publish #37 because the Site's source has a separate Git history. On comparison, the Site held work that was not in GitHub: 4 new files and changes to 19 others. Codex pushed it as `site-snapshot-2026-11-15` (one commit on top of `main` 3c434d1; tree verified equal to the deployed Site).

**Finding:** the Site was exactly #35 (`bd0e9ed`) plus Codex's own work in 20 files:
- case overview (`case-overview.tsx`, Overview / Financials / News tabs);
- `plain-brief.ts`;
- `investment-readiness.ts` (always "insufficient for recommendation", with blockers);
- Practice notes made optional;
- a dark visual refresh of Brief, Discover, Following and Practice;
- 2 HANDOFF entries.

It did not have #36 (company page polish) or #37 (investment case).

**Reconciliation (branch `reconcile-site-2026-11-15`):** `main` plus the Site's own diff (`bd0e9ed..site-snapshot`), applied three ways. Only `docs/HANDOFF.md` conflicted (both sides appended); both are kept, the Site's entries first and marked. Check: the result differs from the Site snapshot *only* by #36 and #37 (9 files), so nothing from the Site was lost. 242/242 tests (239 + the Site's 3), `tsc` clean, build OK. AGENTS.md: Practice notes optional, the case overview and readiness note described, and a new rule that GitHub `main` is the single source of truth.

**Review notes for the founder (not changed):**
- The Site's case overview and readiness note use the phrase "buy decision" in negated form ("not enough evidence yet for a buy decision"). Invariant 7 forbids buy/sell wording in case bodies; this negation was kept because it is the founder's live wording, but it should be confirmed or reworded.
- The case overview colours revenue change green/red (direction of a reported figure, not a check).

**Next:** merge, then Codex publishes `main` as a normal commit on the Site's branch (the Site tree must then equal `main`). After that, run the investment case on EME, SIEB, GOAI and ROLR and review.

## 2026-11-15 (late) — Claude Code (Opus): good news vs bad news (founder decision)

**Founder:** news-driven ideas must come from promising news (deals, mergers, contract wins, beats, approvals), never from scandals or bad news; bad news is treated as harmful to the future.

**Built (`news-direction-v1`, pure, `lib/sentinel/news-direction.ts`):** good / bad / mixed / neutral from fixed word lists over the headline (the provider summary only when the headline is silent), with the matched words. Scandal and solvency always make it bad. A cancelled or withdrawn deal drops the deal words, so "terminates merger" is bad news, not mixed. Stored on new cases (`newsDirection`); older cases are computed from their stored text.

**Applied:**
- `idea-select-v2`: only good news meets the rules; neutral wording can at most be "closest", with "news not clearly positive" stated; bad and mixed are never shown, only counted (`counts.badNews`).
- `discover-rank-v3`: bad or mixed news is listed after the rest, wrong companies still last, and every row shows its label.
- Morning brief: only good-news cases are "worth a closer look"; neutral rule-meeting cases count with the watch list; bad or mixed news gets one sentence ("… recorded but not shown as ideas").
- Company page: a label on each event and on the assessment card.

**Not changed (deliberately):** research screen v2, the evidence score, the investment-case prototype (v1), and the running experiment (`auto-practice-v1` still opens eligible INVESTIGATE cases whatever the news direction; excluding bad news needs a new experiment).

**Tests:** 248/248 (+6 in `tests/news-direction.test.mjs`). Existing tests updated deliberately: fixtures that represented rule-meeting ideas had neutral headlines ("reports results", "news"), and now use good-news wording ("wins contract", "record quarterly results"); version strings bumped; `counts.badNews` added to two assertions. One real gap was found by an old fixture and fixed in the word list: "beats guidance".

**Expected on the live data:** EME ("To Acquire …") is good news and stays a rule-meeting idea. SIEB, GOAI and ROLR ("Reports Third Quarter … Results") are neutral unless their provider summaries say otherwise, so they can at most be "closest".

**Limits:** word lists misread some headlines ("shares fall despite earnings beat" reads as mixed). The label describes the wording, not the future. Review the labels on the live Site and refine the lists as a new version.

## 2026-11-16 — Claude Code (Fable): decision workflow (founder brief "decision workflow, option A+")

**Baseline:** main 251c40a (248/248). Branch `decision-workflow`. Not merged, not published. `claude/sentinel-investment-case-dev-b98dgz` (auto-practice-v2, PR #41) was not merged or touched; this branch does not edit `investment-case-run.ts` or `pipeline.ts`. Both branches append to AGENTS.md and this file, so the second to merge needs an append-only resolution.

**Preflight:** the Site could not be reached from the sandbox (no URL, no signed-in session), so **the Site's tree was not compared with 251c40a**. Do that before any publish. SEC and Alpaca were blocked at first; the founder approved a session environment that allows `data.sec.gov` and `www.sec.gov`. Alpaca stayed unreachable (no key), so no real price was fetched.

**Built (details in AGENTS.md, "Decision workflow"):** 3A cover-page share count · 3B what the price assumes · 3C keep / add the stock / add SPY · 3D snapshot, reopen unchanged, three-part review, replay · 3F discovery funnel counts. No migration (new record kinds `decision_snapshot`, `decision_review`; new fact metrics). Click path: Discover → a case → Company page → "What the price assumes" → "What acting would change" → Compare → Save snapshot → Reopen → Record this review.

**Verified:** 263/263 (`node --test tests/*.test.mjs`): 248 before + 10 pure (`tests/decision-workflow.test.mjs`) + 3 harness (`tests/research-harness.test.mjs`) + 2 Miniflare route tests in `tests/work-order03.test.mjs` (the whole path with a mocked SEC payload and seeded bars: implied growth 5.00% from the hand calculation, three options checked by hand, snapshot byte-identical on reopen, review appended once per day, snapshot immutable, owner isolation, nothing else written; funnel route reconciles). `tsc` clean, build OK.

**Real filings (offline, `scripts/research/implied-offline.mjs`, SEC companyfacts fetched 2026-11-16):**
- *EMCOR (EME), complete only offline.* Share count parsed: 43,782,004 (cover date 2026-10-23, 10-Q filed 2026-10-29). With the app's tag list the result is **unavailable**: EMCOR reports capex as `PaymentsToAcquireProductiveAssets`, which `TAGS.capex` does not hold. Reading that tag offline, and typing the $659.47 close of 13 Nov noted in this file (not a recorded quote): market value $28.87B; base cash flow $1,189.3M (CFO $1,302.1M − capex $112.8M, FY2025); the price assumes about **24.5% a year for 5 years** at 12% / 2% (sensitivity 15.2% to 32.2%). Reported history of the same cash flow: $283M, $449M, $821M, $1,333M, $1,189M (+59%, +83%, +62%, −11%). Leverage: not checked (no supported debt tag). An illustration of the mechanics, not a result the Site would show today.
- *Diamondback (FANG), incomplete.* Missing: a price (none reachable here) and base cash flow: its capital spending is tagged `PaymentsToAcquireOilAndGasProperty`, which mixes drilling with acquisitions and is not a supported capex tag. Share count parsed (279,167,841, cover date 2026-10-30). Debt $14.49B against operating cash flow $8.76B is 1.7×, inside the 4× limit.

**Funnel counts on real data:** not produced (needs the Site's database). The fixture and the route test reconcile; on the Site open the fold on Discover.

**Not verified:** anything in a browser; the Site path; real prices; replay on real cases (the number of replayable cases is unknown from here: run `GET /api/decision-snapshot?view=replay` on the Site and read `replayed`, `business` and `investment`; expect almost every thesis result to be "not yet").

**Choices to confirm:**
1. The comparison values Practice holdings at the last completed IEX close, not a live quote (works off-hours, and is the same price the snapshot stores).
2. "Keeping the portfolio" in the review means the budget stays in cash (result 0); the stock and SPY use the same dates and the same 15 bp per side.
3. A leverage check that cannot run ("debt untagged") lets the calculation proceed with a visible caveat, as the brief says; debt above 4× operating cash flow blocks it.
4. Share count older than 200 days is shown as old, not blocked.
5. The funnel fold loads only when opened, so opening Discover costs no extra reads.
6. ES95 and the `practice_mandate` form were not built (optional in the brief). The mandate record is read if one exists.

**Prediction feasibility (3G):** `docs/specs/prediction-feasibility-2026-11-16.md`. Fundamentals are workable point in time from `companyfacts` (frames has no filing date); 67% of 2012 filers are gone from today's ticker list, so delisted companies' fundamentals exist. **Blocker: historical prices** (not reachable; delisted coverage unknown). Harness built and tested on synthetic data only. No performance claim.

**Architecture handoff (3H):** `docs/specs/architecture-handoff-2026-11-16.md`.

**Needs live data or a future date:** every thesis checkpoint (next filings); real implied-expectations results (after the next ingest stores share counts, and after the capex tag list is widened); funnel counts; replay depth; browser checks.

**Next:** (1) widen the capex and debt tag lists as one versioned change (with PR 2's debt fields); (2) compare the Site tree, publish, then walk the click path on EME and one financial company; (3) the stretch shortlist on Discover was not started.

## 2026-11-16 (later) — Claude Code (Opus): snapshot wording and saved-vs-shown check (PR #42)

**Problem:** the Save screen said the options were saved "exactly as they are now", but the server recalculates them when Save is pressed, so a saved record could differ from what was on screen.
**Fix:** the server still recalculates and stores only its own values. The browser now sends the comparison it showed (`shown`); `compareShownToSaved` (pure, `decision-snapshot.ts`) checks it figure by figure (budget, starting total, and per option: status, cash after, entry and exit costs, invested amount, stock weight to 0.1 point, each scenario value) and the save response returns `calculatedAt` and `check` (`matches` / `differs` with each difference / `not_checked`). `shown` is never stored. The panel shows the saved values, when they were calculated, and a highlighted table of any figure that changed. New wording: "Saved as calculated when you pressed save".
**Verified:** 265/265 (+1 pure, +1 Miniflare: a practice purchase between compare and save; the stored snapshot holds the recalculated cash $9,300, not the $9,800 on screen, and the response lists both). `tsc` clean, build OK. Not checked in a browser.

## 2026-11-16 (evening) — Claude Code (Opus): review fixes batch 1 (review of main 4fed266)

**Baseline:** main 4fed266 (#42 merged); 265/265. Branch `review-fixes-batch1`. Not merged, not published. Details in AGENTS.md ("Review fixes, batch 1").

**Done:** (1) share-count backfill through the normal ingest, with a parser marker per company; "SEC data not loaded yet" and "SEC read failed: …" are separate, and `secFor` no longer turns errors into null. (2) 20-F/40-F share counts → "Unavailable: ADR ratio not stored." (3) a visible "Checks not run: …" line under the headline. (4) no snapshot without a price (422); one request id per comparison and an in-flight guard, so a double click makes one snapshot. (5) checkpoint `overdue` after the due date, with the filing it waits for. (6) 20 companies priced per comparison; the rest labelled "not priced: over the limit of 20 companies per comparison". (7) `xbrl-tags-v2` (wider capex and debt tags), opt-in per reader, every figure records its tag list; v1 figures unchanged (tested: v1 output identical with and without the v2-only facts). implied-expectations is now v2.

**Verified:** 273/273 (+7 pure in `tests/decision-workflow.test.mjs`, +1 Miniflare covering backfill, both load states, refusal without a price, concurrent double save → one record, and 21 holdings → 2 over the limit). Three existing assertions changed deliberately (the share-count message wording). `tsc` clean, build OK. Banned-word scan of every added line: none.

**EMCOR and FANG (offline, SEC companyfacts fetched 2026-11-16, `scripts/research/implied-offline.mjs` now reads xbrl-tags-v2):**
- *EMCOR:* now computes from its own tags (capex `PaymentsToAcquireProductiveAssets` $112.8M; CFO $1,302.1M; base $1,189.3M FY2025, 10-K filed 2026-02-26). Shares 43,782,004 (10-Q cover 2026-10-23). With the $659.47 close of 13 Nov typed for the check (not a recorded quote): market value $28.87B; the price assumes about 24.5% a year for 5 years (sensitivity 15.2%–32.2%). Checks not run: noncontrolling interests, preferred stock, debt (not tagged). EMCOR reports no borrowing balance tag at all (lines of credit repaid; finance leases $6.3M are not counted as debt), so leverage stays "not checked".
- *FANG:* base cash flow now available: $5,235M (CFO $8,758M − drilling and development $3,523M, `PaymentsToExploreAndDevelopOilAndGasProperties`; the $5,938M acquisitions tag is not used). Shares 279,167,841 (10-Q cover 2026-10-30). Debt $14.49B = 1.7× operating cash flow, inside the limit; net debt $14.39B (context). **Still unavailable here only for the price** (no Alpaca access from the sandbox). Note for review: FANG reports noncontrolling interests of $6.0B (`MinorityInterest`, Viper); the check is "not checked" and shown, but on the equity basis this matters and should be parsed next.

**Not verified:** browser; the Site; the backfill against real SEC from the Site (only mocked here).
**Next:** parse noncontrolling interests and preferred stock (`MinorityInterest`, `PreferredStockValue`) so those checks can run; then PR 2 of auto-practice-v2 (debt fields done here for the decision workflow only).

## 2026-11-17 — Claude Code (Opus): share safety (multi-class, splits, noncontrolling interests)

**Baseline:** main 19f244d (#43 merged); 273/273. Branch `share-safety`. Not merged, not published. Details in AGENTS.md ("Share safety").

**Done:** (1) stock-split check between the cover-page date and the price date from unadjusted vs split-adjusted IEX closes; a usual ratio adjusts the count and says so, anything else or an unreadable price series holds the result back. (2) share classes: another listing under the same SEC company, or several counts in one filing, means no market value and "Checks not run: share classes"; a count older than 400 days means no market value. (3) banned-word tests on rendered output: every string, template piece and JSX text node of the three workflow components (TypeScript AST), and every string returned by every workflow route across computed, split-adjusted, held-back, multi-listing and error states (Miniflare). (4) `xbrl-tags-v3` parses noncontrolling interests (incl. redeemable) and preferred stock; above 10% of market value the headline is held back.

**Verified:** 280/280 (+6 in `tests/share-safety.test.mjs`, +1 Miniflare route test). Five existing assertions changed deliberately: version strings (v2 → v3, tag list v2 → v3) and the order of the "Checks not run" line (NCI and preferred are now checked after debt). `tsc` clean, build OK. Banned-word scan of every added line: none.

**Real SEC files (offline, fetched 2026-11-16; the split check cannot run here, so it was operator-asserted "none" for this run only):**
- EMCOR: computes (24.5% at the typed $659.47 close). NCI $1.0M (0.004% of market value), preferred $0. Checks not run: debt (not tagged).
- FANG: NCI $5.995B at 2025-12-31 is now parsed. With 279,167,841 shares, it exceeds 10% of market value at any price below $214.75, so on the Site the headline would be held back at today's typical prices. Preferred stock: not tagged. Still no price from the sandbox.
- GOOGL: no market value. The companyfacts file has no cover-page share count (Alphabet reports per class, which companyfacts drops), and GOOG, GOOGM and GOOGN are also listed.
- BRK.B: no market value. Financial company (SIC 6331); the latest cover-page count is from 2011; BRK.A is also listed.

**What the parsing cannot handle:**
- Class totals: companyfacts drops the class dimension, so there is no per-class count, no per-class price and no conversion ratio. Summing classes would need the filing's own XBRL instance (a different source) plus each class's price and ratio. Until then, multi-class companies have no market value.
- A split announced but not yet effective, or one IEX does not reflect, cannot be seen; the check reads prices only.
- A ticker list that includes notes, warrants or preferred listings (Alphabet's GOOGM and GOOGN look like that) also holds the result back. That is conservative: it says "share classes" where the other listing may not be a common class.
- NCI and preferred use book value, not market value. A small book value can hide a large economic claim.
- Mezzanine preferred stock under other tags (`TemporaryEquityCarryingAmountAttributableToParent`) is not read.

**Not verified:** the browser; the split check against real IEX unadjusted bars from the Site.

## 2026-11-17 (later) — Claude Code (Opus): valuation safety, batch 2 (same branch and PR as share safety, #44)

**Founder brief "BATCH 2: valuation safety".** Built on `share-safety` so there is one PR. Two rules from the earlier commit changed on the founder's instruction: a split since the share count is now **unavailable** (it was adjusted), and NCI with no tag is now **"not reported"** (it was "not checked").

**Done:** (1) split since share count → "Unavailable: split since share count"; never adjusted. (2) 10-K/A: classes only from several values on one date inside one filing; tested on real amendment shapes (Tesla 10-K/A 2022-05-02 repeating the 10-K count; Plug Power 10-K/A 2022-03-14 with a new date and count) plus a corrected-count variant. (3) GOOGL and BRK.B: "Unavailable: share classes" (summing needs every class count, which companyfacts cannot show). (4) NCI and preferred: >10% → unavailable; present but unreadable → unavailable; none → "not reported"; read before `facts-parser-v3` → checks not run. (5) banned words removed from existing user-facing text (incl. negated); a static test over every source file and a route test over every route and owner (proved by putting "cheap" back in idea-select: the route test failed on it).

**Verified:** 282/282. Existing assertions changed deliberately: wording of share-class, split and claim messages; "Checks not run" contents (NCI/preferred now "not reported" when absent); the parser marker version (v2 → v3); two idea-card/idea-select wording assertions. `tsc` clean, build OK. Not touched: news-direction, event-match, capex v1, auto-practice (#41), pipeline logic (only a wording string in `app/mcp/route.ts`), deploy settings.

**Real SEC files (offline; split check operator-asserted "none" because IEX is unreachable here):** EMCOR computes (NCI $1.0M ok, preferred $0); FANG NCI $5.995B parsed, preferred not reported, still no price here (held back below $214.75/share once a price exists); GOOGL unavailable (no cover total, other listings; NCI and preferred not reported); BRK.B unavailable (insurer, 2011 count, BRK.A). No real file in the sample had a claim tag in a non-USD unit, so the "unreadable" path is tested on a constructed EUR fact only.

**Bumping the parser to `facts-parser-v3`** means every company read before today shows "Checks not run: noncontrolling interests, preferred stock" until its next SEC refresh or "Load share counts".

**What the parsing cannot handle:** per-class counts (companyfacts drops the class dimension, so summing classes is never possible from it); splits not yet visible in IEX prices; other listings that are notes or preferred (they still block as "share classes", conservatively); NCI and preferred compared at book value; mezzanine preferred under other tags (`TemporaryEquityCarryingAmountAttributableToParent`) not read; an amendment that changes the count on the same date is treated as a correction, which would hide a genuinely new class added only by amendment (none seen).

## 2026-11-17 (night) — Claude Code (Opus): company page design port (Lovable "Signal Scout Investment Desk", 7b5ec85)

**Base:** branch `share-safety` (PR #44, not yet merged), on the founder's "go". Branch `company-page-design`. Not merged, not published.

**Ported, presentation only:** the design's tokens and classes from `styles.css` (scoped to `.company-page`, so other pages are unchanged); the page structure from `CompanyPage.tsx` (top bar, breadcrumb, monogram, 48 px price with source chip, two-column grid with "What the price assumes" and "What acting would change" in the main column, assessment / investment case / recent events / positions in the side column, footer); the chart styling from `CompanyCharts.tsx` (segmented controls, legend dots, SPY switch, token colours, event keys); the card layouts from `DecisionPanels.tsx` (state box with "Unavailable" pill and the real reasons, "Checks not run" box, "How this was worked out" fold, comparison as one card per option below 640 px, "Save snapshot" button, on-screen-vs-saved box). No data, calculation, endpoint, version or stored record changed. Existing `components/ui/switch.tsx` reused; no new dependency.

**Not ported (as instructed):** "Value per share if…" table, sample constants, prototype tag, sample-state dropdown, simulated buttons, the "quote refreshes" checkbox, the link to a decisions page, and the design's evidence-strength bar (the current display is kept).

**Deviations from the design, to review:** the side column is not sticky (the real one is taller than a screen, so sticky would hide events and positions until the end of the page); the design's "To justify today's price…" headline is replaced by the API's own sentence; the market-value inputs moved into the fold, with a one-line source under the headline; "not reported" notes for noncontrolling interests and preferred stock are shown in view.

**Verified:** 282/282 tests (the static banned-word scan of every source string and the route test pass with no exception added); `tsc` clean; build OK. Screenshots of the real built page at 1440 and 390 px, every "What the price assumes" state: `docs/design/company-page-2026-11-17/` (fixtures from the real pure functions; tooling in `scripts/design/`). Not checked: the deployed Site, real company data in a browser, and keyboard and screen-reader use beyond the existing labels.

## 2026-11-25 — Claude Code (Opus): research evaluation, stage 1 (Phase 2)

**Baseline:** main 3c37b8f; 282/282. Branch `research-eval-stage1`. Not merged, not deployed, not published. The Practice experiment and its rules are untouched. Codex's uncommitted working copy (`sentinel-research` on the founder's Mac) was not reachable and was not used; its review stays open until it is on a branch. Separately, #45 (company page design) was re-opened against main as #46.

**Built:**
- `lib/sentinel/research-stats.ts` (shared costs on both legs, validity checks, correct median, seeded block bootstrap).
- `harness-v2`, which fixes the four audit defects (windows crossing sets, stock-only costs, invalid rows accepted, even-count median).
- `selection-comparison-v1`: pure module plus a read-only route, selected vs assessed-not-selected vs SPY from stored outcome records, counts only below 20 per group, and the news-direction version and source recorded per case.
- `meetsIdeaRules` exported from `idea-select.ts`. The idea list behaves as before.
- Details in AGENTS.md ("Research evaluation") and `docs/specs/research-evaluation-stage1-2026-11-25.md`.

**Verified:**
- 296/296: harness tests rewritten 3 → 6, +10 in `tests/selection-comparison.test.mjs`, +1 Miniflare route test. All test data is synthetic and labelled.
- `tsc` clean; build OK; banned-word checks pass on the new route's output.
- One harness assertion was changed deliberately: the 30-day gap between sets is replaced by "no window crosses into a later set".

**Not verified / no real data:** production D1 and Alpaca are unreachable from the sandbox, so there are no real counts. Run `GET /api/selection-comparison?horizon=5` and `?horizon=20` on the Site after deployment (founder's decision). 20-interval screen-v2 outcomes cannot exist before about 2026-12-11.

**Documented, not fixed (founder decides):** decision-replay entry at the last close before the decision, which credits pre-decision moves. Proposed fix: `decision-replay-v2`, with entry at the first close after the case and fixed horizons.

**Next:** see section 5 of the spec. In short:
- Accumulate at least 20 outcomes per group at 20 intervals.
- A point-in-time universe and delisted coverage.
- The replay fix, if replay is ever used.
- Freeze a rule before reading the test set.
- A prospective virtual experiment compared with all assessed cases.

## 2026-11-25 (later) — Claude Code (Opus): `/api/selection-comparison` review (auth, rate limit, errors)

**Auth:** the shared `identity()`. Signed out gets 401 "Sign in to access your research". All three reads are filtered by the owner. It is a GET, so there is no origin check, the same as every other read-only route. The auth still trusts the Sites platform headers (see "How it runs").

**Rate limit:** none, the same as the other read-only routes (`ideas`, `discovery-funnel`). The only routes with a limit or cooldown are those that call an outside source or a model.

Measured locally on synthetic data (`signal_log` shaped like production: 6 KB case bodies, 4 outcomes and 10 candidates per case):

| Cases | Rows read (case read) | Time | Response |
|---|---|---|---|
| 3,000 | about 48,000 | about 0.2 s | 0.95 MB |
| 20,000 | 320,000 | about 1.1 s | 6.3 MB |

- Rows read equal every row the owner has in `signal_log`: there is no index on `kind`, and known issue 8 says to measure before adding one.
- The response is mostly the per-case list, which carries the news-direction version for each compared case.
- Production D1 was not measured.

**Errors:**
- 400 "horizon must be 5, 20, 60 or 120." for any other value, including 'abc', '', '5.5' and '-5'.
- 401 as above.
- Anything else gets the shared 503 text: "The server could not complete this request. Your unsaved input is still on screen." The second sentence is odd for a route with no page, but it is shared by every route.

**Fixed (dca4d65):** the case read kept the oldest 20,000 rows and so would have dropped the newest screen-v2 cases. It now reads screen-v2 cases only, newest first, plus one count of older-screen cases, and says that the oldest are missing if the limit is hit. New tests cover the 401, the bad horizons and the older-screen count. 296/296; `tsc` clean.

**Open for the founder:** whether to add a cooldown, or make the per-case list opt-in (for example `?cases=1`), before the case count grows. Neither is needed at today's volume.

## 2026-11-25 (evening) — Claude Code (Opus): "Load share counts" on stale SEC data; company page layout

**Branch `company-page-share-refresh`, built on #46** (`company-page-design-main`), because #46 rewrites the same panel. PR against main. Merge #46 first; nothing is merged or published.

**1. Missing button (live check, EME).**
- *Cause:* the button was drawn only inside the "Unavailable" state. EME's calculation completes, but its SEC data predates `facts-parser-v3` ("Checks not run: noncontrolling interests, preferred stock"), and the API already returned `canLoadShareCounts: true`. Main has the same bug.
- *Fix:* the control sits under "Checks not run" in both states. It shows when `canLoadShareCounts` is true and `sec.parserCurrent` is false, with one line explaining why. It also shows, as before, when the SEC read is missing or failed. The backfill route is unchanged; it already finds a company from the owner's cases when it is not saved.

**Does the hourly run re-read stale companies?**
- *Saved companies (watchlist):* yes. The filings stage re-reads 5 per run, the longest-unchecked first, within 30 s, through the normal ingest, which writes the current parser marker. Every saved company is reached within about (saved count ÷ 5) hours. It is ordered by the last check, not by parser age.
- *Companies known only from discovery cases:* no. They are re-read only when a new case about them is assessed and their last discovery read is at least 24 h old. A company with no new news keeps its old read indefinitely.
- *Proposed, not built:* a parser catch-up step at the end of the filings stage, only when its 30 s cap has not been reached. At most 1 company per hourly run whose parser marker is missing. Chosen from companies with screen-v2 cases in the last 7 days, newest case first. Skip any company with a failed SEC read in the last 6 h. Normal SEC limiter and ingest. That is at most 24 extra company reads a day, about 2 SEC requests each. It changes the hourly run, so it needs the founder's approval and should be checked against `pipeline_run` stage times.

**2. Layout.** #46 already puts "What the price assumes" and "What acting would change" in the main column under Financials, as in the Lovable design. The live Site shows main, which does not have #46 yet. No further change is needed here.

**Screenshots:** `docs/design/company-page-2026-11-25/`, at 1440 and 390 px, 2× density, fictional fixtures (see its README). `scripts/design/screenshots.mjs` takes an optional `SCALE`.

**Verified:** 296/296; `tsc` clean; build OK. **Not verified:** the live Site, and the button against real SEC from the Site.

## 2026-11-25 (night) — Claude Code (Opus): free cash flow mismatch, one capex list and one function

**Baseline:** main 0e10571 (#48 merged), 296/296. Branch `fcf-capex-shared`. Not merged, not published.

**Cause:**
- Key figures read figures with `xbrl-tags-v1` (capex = `PaymentsToAcquirePropertyPlantAndEquipment` only) and subtracted without checking the filing.
- The price card read `xbrl-tags-v3` (that tag plus `PaymentsToAcquireProductiveAssets` and `PaymentsToExploreAndDevelopOilAndGasProperties`) through `cashflowScenarios`, with stricter checks.
- The card's history table was a third copy with looser checks.
- EMCOR reports capex only as ProductiveAssets, so one surface showed Unknown and the other $1.19B.

**Done:**
- `CAPEX_TAGS` (`capex-tags-v3`) and `xbrl-tags-v4` in `financial.ts`.
- `freeCashFlow()` (`free-cash-flow-v1`), used by `keyFigures`, `cashflowScenarios`, `impliedExpectations` and `cashFlowHistory`.
- Provenance on both surfaces: `capexTagList`, `capexTag`, `fcfVersion`, and `tagList` where applicable.
- Version bumps: `implied-expectations-v4`, `company-page-v2`.
- Stored snapshots and cases are untouched and keep their old labels.
- The parser is unchanged: v4 adds no tag that is not already stored.

**Ambiguous tags left out (founder decides):**
- `PaymentsToAcquireProductiveAssets`: SEC's definition also covers "software, and other intangible assets".
- `PaymentsToExploreAndDevelopOilAndGasProperties`: covers exploration as well as development.
- Including either needs a new list version. If ProductiveAssets is included, EMCOR shows $1,189,313,000 on both surfaces.

**EMCOR, read-only from SEC companyfacts fetched 2026-11-25 (10-K 0000105634-26-000025, year to 2025-12-31):**
- Operating cash flow $1,302,063,000; ProductiveAssets $112,750,000; difference $1,189,313,000.
- Old paths: Unknown (v1) vs $1,189,313,000 (v3).
- New: Unknown on both, with the same "Capital spending is not tagged" note.
- On the Site, EMCOR's price card becomes unavailable until the founder decides.

**Tests:**
- 296 before, 301 after: `tests/free-cash-flow.test.mjs`, (a) to (d) plus the list itself.
- Existing assertions changed deliberately:
  - version strings `implied-expectations-v3` → v4 and `company-page-v1` → v2;
  - the EMCOR-style Miniflare fixture (BKF) now expects unavailable with the note;
  - hand-built test figures gained the tag name, period start and confidence that real figures always have.
- `tsc` clean, build OK.

**Not verified:** the live Site.

## 2026-11-26 — Claude Code (Opus): capex-tags-v4 (follow-up to #49)

**Baseline:** main 2f6e519 (#49 merged), 301/301. Branch `capex-tags-v4`. Not merged, not published.

**Done (founder-approved list, in priority order):**
- `capex-tags-v4` = `PaymentsToAcquirePropertyPlantAndEquipment`, `PaymentsToAcquireProductiveAssets`, `PaymentsToExploreAndDevelopOilAndGasProperties`.
- `freeCashFlow()` → `free-cash-flow-v2`: within the filing that reports operating cash flow, the first tag present wins; tags are never summed; another tag with a different value is named.
- The note "Other capital-spending tag also reported: <tag> ($x). Sentinel uses <tag> ($y), the first tag in capex-tags-v4, and never adds tags together." shows on Key figures (its note line) and on the price card (visible under the headline).
- `derive` keeps the other listed facts for the same item and year as `alsoReported`, only when there are some. That is how the note can see them; values and choices are unchanged.
- Readers moved from `xbrl-tags-v4` to `xbrl-tags-v5` (v4 is kept, with v3 capex, for stored labels).
- Provenance: `capexTagList: capex-tags-v4`, `capexTag`, `otherCapexTags`, `capexNote`, `fcfVersion`.
- `implied-expectations-v4` and `company-page-v2` are not bumped; the capex list and function versions record the change.

**Real check (read-only, SEC companyfacts fetched 2026-11-25/26; both surfaces agree):**
- EMCOR 2025: $1,302,063,000 − $112,750,000 [ProductiveAssets] = **$1,189,313,000**.
- Diamondback 2025: $8,758,000,000 − $3,523,000,000 [ExploreAndDevelop] = **$5,235,000,000**. Its card is unavailable for an unrelated reason (noncontrolling interests above 10%), so the comparison is with the card's history row for that year. `PaymentsToAcquireOilAndGasProperty` ($5.938B, includes acquisitions) is not in the list and is not used.
- Apple FY2026: $145,097,000,000 − $9,041,000,000 [PP&E] = **$136,056,000,000**.

**Tests:** 301 before, 301 after.
- The five v3 tests in `tests/free-cash-flow.test.mjs` were replaced by five v4 tests: the list; each tag alone; two tags with different values (first wins, note on both surfaces, never summed; same value gives no note); none (Unknown, "Capital spending is not tagged"); (d) same number on both surfaces.
- The BKF Miniflare fixture (EMCOR-style) asserted the v3 outcome. It now computes again with ProductiveAssets.
- `tsc` clean, build OK. **Not verified:** the live Site.

## 2026-11-26 — Claude Code (Opus): label rules v2 (batch 3a)

**Baseline:** main c76189b (#50 merged), 301/301. Branch `label-rules-v2`. Not merged, not published. Rules and versions are in AGENTS.md ("Label rules v2").

**Built:**
- `event-match-v2` with `partial_name_only`.
- `analystOpinion()` checked first by `headline-routing-v2`, `news-direction-v2` (`not_company_news`) and `headline-relevance-v4`.
- The role is labelled "Role from headline wording: not verified".
- `verified-party-v1` from existing filing checks, shown on the company page.
- New cases record their label versions, and their routing is recomputed at assessment.
- Read-time recomputation is labelled "(recomputed with …)".
- Counts-only dry run `GET /api/label-rules-dry-run`.
- The funnel gained a "not company news" bucket so its reconciliation holds.
- The company page shows "not company news" in grey.

**Deviations, for the founder:**
1. "to Buy/Hold/Sell/…" is narrowed to rating positions, and "analyst estimates/expectations/forecasts/consensus" is an added exception. Literally applied, "to Hold … Conference Call", "to Buy <company>" and "Tops Analyst Estimates" would have become analyst opinions.
2. The brief's fixture "Microsoft to Acquire Activision" (SEC name "Activision Blizzard") is "Partial name only" with no role under rule 1. It is an affected party only with the full name. Both are tested.
3. `auto-practice-v1` stays on `event-match-v1`, because the experiment is running. `auto-practice-v2` is not on main.
4. Verified party stored at assessment is always "Not verified", because filing checks run later and cases are append-only.
5. Word forms are as written: "analyst", "rating", "upgrade(s)", "downgrade(s)". "Analysts", "ratings" and "upgraded" alone are not matched.

**Tests:**
- 301 before, 311 after: +9 in `tests/label-rules-v2.test.mjs`, +1 Miniflare dry-run test.
- Existing assertions changed deliberately: version strings (`event-match-v1`, `headline-relevance-v3`, `news-direction-v1`); stored-v1-kept assertions, which now expect "recomputed with v2"; two v3 role tests, which now call `assessCompanyRelevanceV3`; the funnel's direction object; and the selection-comparison fixture's versions.
- `tsc` clean, build OK.

**Not verified:** real stored cases (D1 is unreachable from here). Run the dry run on the Site after a deployment.

## 2026-11-26 (later) — Claude Code (Opus): assessment capacity, batch 3b (option C, reduced scope)

**Baseline:** main a329a76 (#51 merged). Branch `assessment-capacity`. Not merged, not published. Details in AGENTS.md ("Assessment capacity").

**Built:**
- An assessment lease (5 min, per owner): a second batch returns `busy`.
- Per-stage `pipeline_stage` rows: new, append-only, written as each stage finishes.
- `GET /api/pipeline` → `steps` (last run, success and failure per step).
- A shared Alpaca 429 backoff for daily bars and asset details: 60 s doubling to 15 min, cleared by a success. The batch starts no new case while paused.
- `scripts/assessment-workload.mjs` to measure rows read per assessment-only call.
- **Not changed:** batch size (6), time cap (35 s), queue order, assessment logic, labels, experiment rules and timing, hourly run order.

**Throughput (computed, not measured):**
- Before and after this PR: 6 assessments an hour, because nothing calls the assessment-only stage yet.
- With a ChatGPT scheduled task calling `{"stages":["assessment"]}`: every 30 min ≈ 18 an hour; every 15 min ≈ 30 an hour. When the hourly run and an extra call coincide, one of them records `busy`.

**Limits and margins:**
- SEC: shared bucket at 2/s vs SEC's 10/s, a 5× margin.
- Alpaca: about 18 calls per batch at most. The account limit was not checked (200/min is from general knowledge).
- D1 reads are the binding limit:
  - about 85,000 rows per assessment-only call (synthetic: ~30,000 queue, ~9,000 per case for the company's ~3,000 facts and ~1,500 filings);
  - every 30 min that is about 4.1M a day for those calls alone;
  - the hourly run itself is about 3M a day (computed);
  - against a 5M-a-day free allowance (general knowledge; not checked for Sites).
  - An extra call every 60 minutes (offset by 30) is the most that fits without a read-cost change.

**Experiment check (no change):**
- Selection is oldest assessment first, among cases assessed after the start, within 96 h of their assessment, with a fresh quote at the check.
- It does not depend on when an assessment finishes. A case assessed between hourly runs is considered at the next hourly check.
- More assessments mean more candidates. With at most 2 opens per check and 5 positions, more will wait and some will expire at 96 h. That is the same rule, with more volume.

**Tests:** 311 before (main a329a76), 318 after.
- +4 Miniflare: the lease (busy, expiry, release, no duplicates); batch equal to one by one with queue order unchanged; Alpaca backoff (doubling, no call while paused, cleared by success, the batch waits); per-stage rows (one per stage, a failing step does not block the others, last success per step, owner isolation, never updated).
- +3 pure: busy status, last per step, backoff schedule.
- `tsc` clean, build OK.

**Not verified:** the Site, real D1 row counts, real stage times, and the platform's request limit.

## 2026-12-26 — Claude Code (Opus): fix 1, outcome scan selection (STOPPED for the founder's decision: rows read rose more than 10%)

**Baseline:** main 91f4645 (#52 merged). Branch `outcome-scan-selection`, pushed, **no PR**: the brief says to stop for a decision if rows read rise more than 10%, and they do.

**Built (`outcome-selection-v2`, in `lib/sentinel/outcome-collector.ts`):**
- The due, unrecorded (case, horizon) pairs are selected in SQL before the limit, instead of from the 400 oldest complete cases.
- Order: never attempted first, oldest due date first; then oldest last attempt. Pairs in the 6-hour wait are skipped.
- Unchanged: 8 pairs and 20 s per run, the 6-hour rule, the bar rules, the horizon calendar and the record formats. No new record kind.
- Also fixed: bars are fetched per symbol from the earliest case date among the run's pairs. The new order no longer guarantees the oldest case comes first, and the old code fetched from the first pair seen, which could have given an older case a wrong entry date.

**Query shape (measured with `scripts/outcome-workload.mjs`, constructed data):**
- A per-pair version read 659,855,975 rows. D1's planner did not use the per-case expression indexes, so it scanned the owner's whole history for every pair.
- A set-based version joined on the untyped case id read 892,704 rows. The join fell back to horizon only.
- **The shipped shape** materialises the cases once and joins on one text key, "case id | horizon".

**Rows read per outcome run (constructed):**
- 30 days (96,380 rows, 2,880 complete cases): before 15,005 · after 21,122 (+41%) · alternative (read all cases, outcomes and attempts once, filter in code) 6,500.
- 60 days (191,720 rows, 5,760 complete cases): before 15,193 · after 54,242 (+257%) · alternative 11,120 (−27%). The SQL version grows faster than the case count; the alternative grows about 2 rows per case.
- The rise is the cost of reaching every case: about 7 rows per complete case per run, growing with the number of cases. The old query stopped after 400 cases.

**Tests:**
- Main today: 318 tests, 314 pass, 4 fail. The 4 are pre-existing and date-dependent (AGENTS known issue 9).
- Branch: 323 tests, 319 pass, the same 4 fail.
- New: 401 old cases + 1 newer due case is processed and existing records are unchanged; order and cooldown; fairness (30 failing pairs vs 1 fresh); a late outcome equals the on-time one, through the collector (including the bar-start fix) and in the pure rule.

**Decision needed:**
- (a) Ship the SQL-filtered version (+41% at 30 days).
- (b) Ship the read-once-filter-in-code version (−57%; not "in the query" as item 1 asked).
- (c) Ask for an index (not added, per the brief).

## 2026-12-26 (later) — Claude Code (Opus): fix 1 shipped as the read-once version (founder decision)

**Decision (founder, 2026-12-26):** use the read-once version. Do not ship the filter-in-SQL version, which read 41%–257% more.

**Built (`outcome-selection-v2`):**
- `dueOutcomePairs` reads every complete case, every outcome record and every attempt once (`OUTCOME_SELECTION_SQL`, existing partial indexes via `INDEXED BY`).
- A pure `selectDuePairs` keeps due, unrecorded pairs not attempted in the last 6 hours, in this order: never attempted first by earliest due date, then oldest last attempt.
- Kept: 8 pairs / 20 s, the 6-hour rule, the per-symbol earliest-date bar fetch, all record formats, and the 5 new tests.
- `scripts/outcome-workload.mjs` (local, constructed, read-only towards production) now compares old against read-once only.

**Rows read per outcome run (constructed):**
- 2,880 complete cases: 15,005 before → 6,500 after.
- 5,760 complete cases: 15,193 before → 11,120 after.
- Linear in the number of cases; revisit if cases reach tens of thousands.

**Tests:** 323 tests, 319 pass. The same 4 date-dependent decision-workflow tests fail as on main, now issue #53 (not fixed here). `tsc` clean, build OK.

**Not verified:** production. After publishing, read `/api/selection-comparison?horizon=5`: the selected group's "due with no record" should fall towards 0 over a few hourly runs. Also read `/api/pipeline`.

## 2026-12-26 (evening) — Claude Code (Opus): fix 2, outcome failures get a clear reason and a final state

**Baseline:** main fea3fca (#54 merged and published), 323 tests (319 pass; the 4 date-dependent failures are issue #53). Branch `outcome-final-state`. Not merged, not published.

**Built:**
- **Message:** a response with no bars for the stock (none, or an empty list) is now "No IEX bars returned for this stock in the date range" (was "Invalid historical bars"). SPY with no bars gets its own message. "Not enough matching bars" is unchanged.
- **One versioned constant,** `OUTCOME_UNAVAILABLE_RULE` (`outcome-unavailable-v1`, frozen): 8 attempts AND the latest at least 14 days after due AND the latest failure about the stock's data.
- **Only data failures count:** no bars, too few bars, duplicate bar, unusable symbol, and the old "invalid" message. Provider, network and configuration failures never make a pair final.
- **Final record:** when the rule first holds, one `outcome_unavailable` record (body version `outcome-unavailable-v1`, reason, attempt count, due date) is appended with a fixed id. Attempt records are never edited.
- **Selection:** skips final pairs, deciding from the attempt rows it already reads (the attempt query gains `COUNT(*)` and the last message). No new index, no extra read.
- **`/api/selection-comparison`:** counts `unavailable` per group on its own (never "due with no record", a gain or a loss), from one extra read of attempts through the existing partial index (on request only).

**Why the selection does not read the new records:** a new kind has no partial index, so finding them each hourly run would scan the owner's whole history. A new index would need a migration, and how migrations reach the Site is not documented here. If a planned index were missing, a query naming it would fail the outcome step.

**Rows read per outcome run (constructed):** unchanged from main: 6,500 at 2,880 cases and 11,120 at 5,760.

**Tests:** 330, 326 pass; the same 4 known failures.
- New pure tests: the messages; the rule's thresholds, data versus provider failures, and the frozen versioned constant; the comparison's own `unavailable` count.
- New Miniflare tests: the 8th no-bars failure past the threshold appends one record, attempts are unchanged and the route counts it; final pairs skipped while provider-failure and not-yet-14-days pairs stay; a temporary "too few bars" pair succeeds on retry; a provider outage at the threshold never becomes final.
- `tsc` clean, build OK.

## 2026-12-26 (late) — Claude Code (Opus): fix 3, data checks (display and counts only)

**Baseline:** main 6330a1d (#54 and #55 merged). Branch `data-checks`. Not merged, not published.

**Built (details in AGENTS.md, "Data checks"):**
- `data-checks-v1`: C1–C5 computed on the fly from figures the views already derive.
- C1, C3 and C5 shown on the case view and the company page, with the filing link and "checked with data-checks-v1".
- `GET /api/data-checks-dry-run` returns counts and up to 5 example case ids per check.
- Financial companies are identified by `isFinancial()` from investment-case (SIC 6000–6799 except REITs 6798). An unknown industry code means C2 is not checked.

**Rows read:** company page and case view, no new query (the checks use figures and the industry code those routes already read). The dry-run route is new and on request only.

**Real filings (SEC companyfacts fetched 2026-12-26, generic User-Agent):** MERCURY GENERAL (MCY, SIC 6331): C5 flagged ($29.6M chosen tag vs $5.99B Revenues), C2 not applicable, others clear. McEwen (MUX, SIC 1040): C1 and C3 flagged (10-Q filed 2026-05-06), others clear. Same under xbrl-tags-v1 and v5.

**Flagged counts on stored cases:** not measured (production D1 unreachable from the container). Run `/api/data-checks-dry-run` on the Site.

**Tests:** 337, 333 pass; the 4 known date-dependent failures (issue #53). 7 new tests:
- one per check, with true and false examples on MCY- and MUX-shaped fixtures;
- display and wording;
- outputs identical with and without the checks (deep-frozen inputs);
- the pure dry run;
- a Miniflare route test for the case view, the company page and the dry run, with nothing written.
`tsc` clean, build OK.

## 2026-12-28 — Claude Code (Opus): fix 4 (figure-selection-v2) STOPPED at the before/after check

**Baseline:** main 6628f5e (#54–#56 merged). Branch `figure-selection-v2` pushed, **no PR**: the brief says to stop if any figure other than MUX net income and MCY revenue changes, and some do.

**Built so far (untested beyond `tsc`):**
- `figure-selection-v2` in `financial.ts` (`selectFactsV2`, `FIGURE_SELECTION_RULES`, `caseFigureSelection`; `derive`/`companyFile` take a selection, default v1).
- New cases store `figureSelection`. The case view, investment case and research team follow each case's stored version (absent = v1).
- The selection note reaches the evidence pack.
- The data-check dry run uses each case's version.
- `/api/selection-comparison` counts figure versions apart.
- Company page, decision workflow, criteria and filing explanation are unchanged (v1).

**Before/after (14 Phase 1 companies, real SEC companyfacts fetched 2026-12-28, xbrl-tags-v1), latest two annual periods:**
- **Expected:** MUX net income 2025 −1,259,000 (10-Q 2026-05-06) → +34,434,000 (10-K 2026-03-17); MCY revenue 2025 29.6M → 5,992,468,000.
- **Also changed:**
  - MCY revenue 2024: 25.2M → 5,475,633,000 (same rule).
  - Derived MCY gross margin 2024/2025 and MUX cash conversion 2025 (null → 0.20). These are used only by `components/sentinel/company-research.tsx`, not by cases.

**Older periods:**
- MCY revenue 2018–2023: same rule.
- **HL FY2018:** net income −26,751,000 → −26,563,000 and diluted EPS −0.063 → −0.06. The v1 values come from a 10-Q filed 2021-11-05 (2021 Q3) that restates FY2018; v2 goes back to the 10-K's original values.
- 11 other companies: no change.

**Data-check flags:** v1 MCY C5, MUX C1+C3; v2 none. No other company flags under either.

Waiting for the founder's decision.

## 2026-12-28 (later) — Claude Code (Opus): fix 4 continued after the founder's decision

**Founder decision:**
- Accept every extra change in the before/after table; no rule to keep quarterly restatements (listed as a known limit).
- Move the company page and filing explanation to v2.
- Keep the decision workflow and kill criteria on v1, labelled "figures: v1".

**Checked first:** neither the company page nor the filing explanation feeds a stored case, outcome, experiment or comparison. The company page writes only the shared price archive; the filing explanation archives the SEC document it reads and returns its text.

**Built on top of the WIP commit:**
- Company page and filing explanation read v2 ("figures: v2"; the selection note is shown under the Key figures row).
- Decision workflow (`impliedFor` sources, `compareFor`), kill criteria (`criteria.ts`, `/api/criteria`, `/api/following`) pass v1 explicitly and return/show "figures: v1".

**Tests:** 344, 340 pass; the same 4 known failures (issue #53), identical failure messages on main and the branch. New:
- `tests/figure-selection.test.mjs` (5);
- two Miniflare tests: new versus old case for MUX- and MCY-shaped companies, the company page matching the new case, the dry run per version, and "figures: v1" on the v1 surfaces.
- The data-checks route test now expects the company page to show no flag for the MUX shape. That is the decided change.

**Rows read (`scripts/figure-selection-workload.mjs`, real SEC companyfacts and submissions, local Miniflare, main versus branch):** identical.
- MUX: 7,163 per assessment company file; 7,166 case view; 14,333 company page.
- MCY: 6,544; 6,548; 13,098.
- AAPL: 9,157; 9,162; 18,327.

PR opened, not merged.

## 2026-12-28 — Claude Code (Opus): fix 5, outcome batch size (`outcome-batch-v2`)

**Why:** in the live read, about 2,610 outcome pairs were due with no record. Runs did at most 8 pairs and used 1–4 s of their 20 s.

**Built (`lib/sentinel/outcome-collector.ts`, `OUTCOME_BATCH`):**
- Up to 24 pairs per run.
- The 20 s budget is a hard ceiling: no new pair starts with under 3 s left, and every bar request shares one deadline 1.5 s before the end. Both values are protective, not measured.
- A pair cut off by the budget records nothing (status `stopped`) and is picked again next run.
- The shared Alpaca pause is read before each pair and stops new pairs (nothing sent, nothing recorded).
- An HTTP 429 in the run stops the rest. The 429 is still an ordinary failed attempt, and the outcome step still does not set the shared pause, so backoff behaviour is unchanged.
- A run stopped with pairs left reports `partial`.
- Unchanged: selection and order, the 6-hour wait, failure and unavailable rules, record formats, values and horizons.

**Bar requests:** at most 25 per run (24 symbols + SPY), was 9.

**Rows read per whole run** (`scripts/outcome-batch-workload.mjs`, constructed 30 days, 2,880 complete cases, local Miniflare, real code):
- main: 6,500;
- branch: 6,524 (+0.4%: one pause-row read per pair).
- The 60-day construction did not finish within 15 minutes and was not measured.

**Tests:** three new route tests:
- 24 pairs in selection order with 25 requests;
- the budget stops new pairs, and a request open at the deadline is cut off with no attempt and stays within the budget;
- the pause stops new pairs, and a 429 stops the rest.

**Live check:** `/api/selection-comparison?horizon=5` `dueNoRecord` should fall about 3× faster. Look at the outcomes stage's `elapsedMs` in `/api/pipeline` too.

PR opened, not merged.
