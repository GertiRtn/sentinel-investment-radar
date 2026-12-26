import {env} from 'cloudflare:workers';
import {database,hash,iso} from '@/db/store';
import {compareForwardBars,OUTCOME_HORIZONS,horizonWaitDays} from './outcome-observation';
type Pair={caseId:string;caseAt:string;symbol:string;cik:string|null;horizon:number};
type Bars={symbol:string;text:string;payload:any;rawId:string;digest:string};
/**
 * Due (case, horizon) pairs that have NO outcome record yet (outcome-selection-v2, 2026-12-26).
 * Until 2026-12-26 this read the 400 oldest complete cases and filtered in memory, so once 400 older cases existed no
 * newer case was ever reached. Now the query itself keeps only pairs that are due (the horizon calendar below) and
 * unrecorded, before the limit, so every such pair can be reached however many older cases exist.
 * Order: pairs never attempted first, oldest due date first; then attempted pairs, oldest last attempt first. Pairs
 * attempted in the last six hours are skipped (the existing retry rule), so they cannot block others.
 * Records written before horizons existed carry horizonIntervals 5; attempts without a horizon count as 5.
 * Set-based, not one lookup per pair: each kind is read once through its existing partial index (discovery_case_lookup,
 * outcome_case_lookup, outcome_attempt_lookup, named with INDEXED BY) and joined on one text key (case id | horizon) through automatic
 * indexes. A per-pair version scanned the owner's whole history for every pair in D1's planner, and a join on the
 * untyped case id fell back to horizon only (both measured: scripts/outcome-workload.mjs). No new index.
 */
export const OUTCOME_SELECTION_VERSION='outcome-selection-v2';
const DUE_PAIRS_SQL=`WITH h(n,cutoff,wait) AS (VALUES (5,?,${horizonWaitDays(5)}),(20,?,${horizonWaitDays(20)}),(60,?,${horizonWaitDays(60)}),(120,?,${horizonWaitDays(120)})),
c AS MATERIALIZED (SELECT id,created_at,json_extract(body,'$.symbol') AS symbol,json_extract(body,'$.identity.cik') AS cik FROM signal_log INDEXED BY discovery_case_lookup WHERE owner=? AND kind='discovery_case' AND created_at<=? AND json_extract(body,'$.status')='complete'),
done AS MATERIALIZED (SELECT DISTINCT CAST(json_extract(body,'$.caseId') AS TEXT)||'|'||COALESCE(json_extract(body,'$.horizonIntervals'),5) AS k FROM signal_log INDEXED BY outcome_case_lookup WHERE owner=? AND kind='discovery_outcome'),
att AS MATERIALIZED (SELECT CAST(json_extract(body,'$.caseId') AS TEXT)||'|'||COALESCE(json_extract(body,'$.horizonIntervals'),5) AS k,MAX(created_at) AS last FROM signal_log INDEXED BY outcome_attempt_lookup WHERE owner=? AND kind='outcome_attempt' GROUP BY 1),
p AS (SELECT c.id,c.created_at,c.symbol,c.cik,h.n AS horizon,julianday(c.created_at)+h.wait AS due,c.id||'|'||h.n AS k FROM c JOIN h ON c.created_at<=h.cutoff)
SELECT p.id,p.created_at,p.symbol,p.cik,p.horizon,att.last AS last_attempt FROM p LEFT JOIN att ON att.k=p.k
WHERE NOT EXISTS (SELECT 1 FROM done WHERE done.k=p.k) AND (att.last IS NULL OR att.last<=?)
ORDER BY att.last IS NOT NULL,CASE WHEN att.last IS NULL THEN p.due END,att.last,p.created_at,p.id,p.horizon LIMIT ?`;

export async function dueOutcomePairs(owner:string,limit:number,nowMs=Date.now()):Promise<Pair[]>{
 const D=86400000,cut=(h:number)=>new Date(nowMs-horizonWaitDays(h)*D).toISOString(),cooldown=new Date(nowMs-6*3600000).toISOString();
 if(OUTCOME_HORIZONS.join()!=='5,20,60,120')throw new Error('Outcome horizons changed: update the due-pair query.');
 const rows=(await database().prepare(DUE_PAIRS_SQL).bind(cut(5),cut(20),cut(60),cut(120),owner,cut(5),owner,owner,cooldown,limit).all<any>()).results;
 return rows.map(r=>({caseId:String(r.id),caseAt:String(r.created_at),symbol:String(r.symbol??''),cik:r.cik??null,horizon:Number(r.horizon)}));
}

/** One bar request per symbol per run, from the earliest needed date; SPY is fetched once and shared. */
async function fetchBars(ticker:string,start:string,now:string,credentials:{ALPACA_DATA_KEY_ID:string;ALPACA_DATA_SECRET:string}):Promise<Bars>{
 const params=new URLSearchParams({timeframe:'1Day',start:start.slice(0,10),end:now.slice(0,10),limit:'1000',adjustment:'all',feed:'iex',sort:'asc'});
 const response=await fetch('https://data.alpaca.markets/v2/stocks/'+encodeURIComponent(ticker)+'/bars?'+params,{headers:{'APCA-API-KEY-ID':credentials.ALPACA_DATA_KEY_ID,'APCA-API-SECRET-KEY':credentials.ALPACA_DATA_SECRET,Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error('Historical bar source unavailable (HTTP '+response.status+').');
 const text=await response.text();if(text.length>300000)throw new Error('Historical response too large.');const payload=JSON.parse(text);if(payload.next_page_token)throw new Error('Historical observations exceeded one page; no result recorded.');
 const digest=await hash(text);return {symbol:ticker,text,payload,digest,rawId:'outcome-raw:'+await hash(ticker+':'+digest)};
}

async function observePair(owner:string,pair:Pair,cache:Map<string,Promise<Bars>>,starts:Map<string,string>,now:string){
 const db=database(),{caseId,symbol,horizon}=pair;
 try{
  if(!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(symbol))throw new Error('Unusable symbol.');
  const credentials=env as unknown as {ALPACA_DATA_KEY_ID?:string;ALPACA_DATA_SECRET?:string};if(!credentials.ALPACA_DATA_KEY_ID||!credentials.ALPACA_DATA_SECRET)throw new Error('Historical data is not connected.');
  const creds=credentials as {ALPACA_DATA_KEY_ID:string;ALPACA_DATA_SECRET:string};
  // Each symbol's bars start at the earliest case date this run needs for it, so every pair is computed from its own case date.
  const get=(t:string)=>{if(!cache.has(t)){const p=fetchBars(t,starts.get(t)??pair.caseAt,now,creds);p.catch(()=>{});cache.set(t,p);}return cache.get(t)!;};
  const results=[await get(symbol),await get('SPY')];
  const comparison=compareForwardBars(results[0].payload,results[1].payload,pair.caseAt,now,horizon);if(!comparison)throw new Error(`Fewer than ${horizon+1} matching completed IEX daily bars are available.`);
  // Raw bars are archived (dedup by content hash), so each payload is written once however many horizons use it.
  const statements:D1PreparedStatement[]=results.map(r=>db.prepare('INSERT OR IGNORE INTO raw_event(id,source,fetched_at,published_at,known_from,content_hash,payload,http_status) VALUES(?,?,?,NULL,?,?,?,200)').bind(r.rawId,'alpaca:iex:adjusted-bars:'+r.symbol,now,now,r.digest,r.text));
  const outcome={version:'forward-observation-v1',horizonLabel:`${horizon} trading-day intervals`,caseId,symbol,caseAt:pair.caseAt,observedAt:now,benchmark:'SPY',feed:'IEX',adjustment:'all',...comparison,rawIds:results.map(r=>r.rawId),limitations:'Gross adjusted daily close observations, not executable fills or a paper trade. Fees, spreads, slippage and taxes are excluded. IEX is a single exchange, and corporate-action adjustments depend on the provider. This observation includes WAIT cases and does not establish recommendation performance.'};
  const id='outcome:'+await hash(JSON.stringify([owner,caseId,horizon===5?'five-matched-daily-intervals-v1':`matched-daily-intervals-${horizon}-v1`]));statements.push(db.prepare("INSERT OR IGNORE INTO signal_log(id,owner,created_at,kind,entity,body) VALUES(?,?,?,'discovery_outcome',?,?)").bind(id,owner,now,pair.cik?'sec:'+pair.cik:null,JSON.stringify(outcome)));
  const saved=await db.batch(statements);return {status:'observed',created:!!saved.at(-1)?.meta.changes,outcome};
 }catch(e){const message=e instanceof Error?e.message:'Historical observation unavailable.';await db.prepare("INSERT INTO signal_log(id,owner,created_at,kind,entity,body) VALUES(?,?,?,'outcome_attempt',NULL,?)").bind(crypto.randomUUID(),owner,iso(),JSON.stringify({caseId,horizonIntervals:horizon,message})).run();return {status:'pending',caseId,horizonIntervals:horizon,message:'Observation unavailable; retry after six hours.',detail:message};}
}

/** Earliest case date per symbol among the pairs, and for SPY the earliest of all. */
export function startsFor(pairs:{symbol:string;caseAt:string}[]){
 const m=new Map<string,string>();for(const p of pairs){for(const t of [p.symbol,'SPY']){const cur=m.get(t);if(!cur||p.caseAt<cur)m.set(t,p.caseAt);}}return m;
}

/** Observational follow-up for the first due pair in selection order (kept for callers and tests). */
export async function observeOneOutcome(owner:string){
 const [pair]=await dueOutcomePairs(owner,1);if(!pair)return {status:'idle',message:'No eligible cases awaiting observation.'};
 return observePair(owner,pair,new Map(),startsFor([pair]),iso());
}

/** Observe several due (case, horizon) pairs in one run, within a count and time budget. */
export async function observeOutcomes(owner:string,limit=8,budgetMs=20000){
 const started=Date.now(),now=iso(),items:any[]=[],pairs=await dueOutcomePairs(owner,limit);
 const cache=new Map<string,Promise<Bars>>(),starts=startsFor(pairs);
 for(const pair of pairs){if(Date.now()-started>=budgetMs)break;items.push(await observePair(owner,pair,cache,starts,now));}
 const counts:Record<string,number>={};for(const r of items)counts[r.status]=(counts[r.status]??0)+1;
 return {status:items.length?'complete':'idle',attempted:items.length,counts,limit,timeBudgetMs:budgetMs,requests:{bars:cache.size,dbReads:1},items:items.map((r:any)=>r.status==='observed'?{status:r.status,caseId:r.outcome.caseId,symbol:r.outcome.symbol,horizonIntervals:r.outcome.horizonIntervals,created:r.created}:r)};
}
