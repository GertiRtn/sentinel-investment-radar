import {identity,json,failure} from '@/lib/sentinel/api';
import {database,iso} from '@/db/store';
import type {FinancialFact} from '@/lib/sentinel/financial';
import {DATA_CHECK_RULES} from '@/lib/sentinel/data-checks';
import {dataCheckDryRun,type DryRunEntity} from '@/lib/sentinel/data-check-dry-run';
export const dynamic='force-dynamic';
const CASE_LIMIT=5000,COMPANY_LIMIT=300,CHUNK=50;

/**
 * Data checks dry run (data-check-dry-run-v1). Read-only and on request only, like /api/label-rules-dry-run: the owner's
 * stored cases (newest first), then for their SEC companies the three figures the checks use (revenue, net income,
 * diluted EPS), the successful SEC reads and the industry code. Nothing fetched, written or changed. Returns counts per
 * check and up to five example case ids; no figures, headlines, symbols or company names.
 *   GET /api/data-checks-dry-run
 */
export async function GET(request:Request){try{
 const owner=await identity(request),now=iso(),db=database();
 const rows=(await db.prepare(`SELECT id,created_at,json_extract(body,'$.identity.cik') cik,json_extract(body,'$.figureSelection') fsel FROM signal_log WHERE owner=? AND kind='discovery_case' ORDER BY created_at DESC,id DESC LIMIT ${CASE_LIMIT}`).bind(owner).all<{id:string;created_at:string;cik:unknown;fsel:unknown}>()).results;
 const cases=rows.map(r=>({id:String(r.id),asOf:String(r.created_at),entityId:/^\d{10}$/.test(String(r.cik??''))?'sec:'+r.cik:null,figureSelection:typeof r.fsel==='string'?r.fsel:null}));
 const all=[...new Set(cases.map(c=>c.entityId).filter((x):x is string=>!!x))],ids=all.slice(0,COMPANY_LIMIT);
 const entities=new Map<string,DryRunEntity>(ids.map(id=>[id,{sic:null,facts:[],successfulReads:[]}]));
 const metrics=DATA_CHECK_RULES.metrics as readonly string[];
 for(let i=0;i<ids.length;i+=CHUNK){
  const part=ids.slice(i,i+CHUNK),q=part.map(()=>'?').join(',');
  const [ents,facts,runs]=await db.batch([
   db.prepare(`SELECT id,sic FROM entity WHERE id IN (${q})`).bind(...part),
   db.prepare(`SELECT * FROM financial_fact WHERE entity_id IN (${q}) AND metric IN (${metrics.map(()=>'?').join(',')})`).bind(...part,...metrics),
   db.prepare(`SELECT entity_id,raw_event_id,known_from FROM sec_run WHERE entity_id IN (${q}) AND status='success'`).bind(...part),
  ]);
  for(const e of ents.results as any[])entities.get(String(e.id))!.sic=e.sic==null?null:String(e.sic);
  for(const f of facts.results as FinancialFact[])entities.get(f.entity_id)?.facts.push(f);
  for(const r of runs.results as any[])entities.get(String(r.entity_id))?.successfulReads.push({rawEventId:String(r.raw_event_id),knownFrom:String(r.known_from)});
 }
 return json(dataCheckDryRun(cases,entities,now,{cases:rows.length>=CASE_LIMIT,companies:all.length>COMPANY_LIMIT}));
}catch(e){return failure(e)}}
