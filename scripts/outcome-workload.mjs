// Rows read by the outcome step's selection (dueOutcomePairs), on CONSTRUCTED data shaped like production. Local only:
// a throwaway D1 in Miniflare. Compares the pre-2026-12-26 query (400 oldest complete cases, filtered in memory) with
// the due-pair query that filters in SQL. Usage: node scripts/outcome-workload.mjs [days=30,60]
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {Miniflare}=require(require.resolve('miniflare',{paths:[require.resolve('wrangler/package.json')]}));
const H=3600000,D=24*H,owner='owner',HORIZONS=[5,20,60,120],wait=i=>Math.ceil(i*7/5)+1,iso=ms=>new Date(ms).toISOString();
// The new selection is read from lib/sentinel/outcome-collector.ts itself, so what is measured is what ships.
const src=readFileSync('lib/sentinel/outcome-collector.ts','utf8'),m=src.match(/const DUE_PAIRS_SQL=`([\s\S]*?)`;/);
if(!m)throw new Error('DUE_PAIRS_SQL not found in outcome-collector.ts');
const DUE_SQL=m[1].replace(/\$\{horizonWaitDays\((\d+)\)\}/g,(_,n)=>String(wait(Number(n))));
for(const days of (process.argv[2]||'30,60').split(',').map(Number)){
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',d1Databases:['DB'],compatibilityDate:'2026-05-15'}),db=await mf.getD1Database('DB');
 for(const f of readdirSync('drizzle').filter(s=>s.endsWith('.sql')).sort())for(const sql of readFileSync('drizzle/'+f,'utf8').split('--> statement-breakpoint').filter(s=>s.trim()))await db.prepare(sql).run();
 const now=Date.parse('2026-12-26T12:00:00Z'),start=now-days*D,pad='';let batch=[],cases=0,outcomes=0,attempts=0;
 const flush=async()=>{if(batch.length){await db.batch(batch);batch=[]}},ins=async(id,at,kind,body)=>{batch.push(db.prepare('INSERT INTO signal_log(id,owner,created_at,kind,entity,body) VALUES(?,?,?,?,NULL,?)').bind(id,owner,at,kind,JSON.stringify(body)));if(batch.length>=1000)await flush();};
 const caseIds=[];
 for(let h=0;h<days*24;h++){const at=iso(start+h*H);
  for(let i=0;i<125;i++)await ins(`cand-${h}-${i}`,at,'discovery_candidate',{headline:'x',symbols:['S'+i],priority:i%3?'unclassified':'topic match',providerSummary:pad});
  for(let i=0;i<6;i++){const id=`case-${h}-${i}`;await ins(id,at,'discovery_case',{candidateId:`cand-${h}-${i}`,symbol:'S'+i,status:i<4?'complete':'unresolved',brief:{pad:pad.repeat(4)}});if(i<4){cases++;caseIds.push([id,start+h*H]);}}
  await ins('stage-'+h,at,'pipeline_stage',{stage:'outcomes',status:'complete'});}
 // Stuck state seen live: only the 400 oldest complete cases have outcomes (every due horizon recorded) ...
 for(const [id,t] of caseIds.slice(0,400))for(const n of HORIZONS)if(t<=now-wait(n)*D){outcomes++;await ins('out-'+id+'-'+n,iso(now-D),'discovery_outcome',{caseId:id,horizonIntervals:n});}
 // ... and seven pairs fail every six hours for the last 30 days.
 for(const [id] of caseIds.slice(400,407))for(let k=0;k<Math.min(days,30)*4;k++){attempts++;await ins(`att-${id}-${k}`,iso(now-k*6*H-60000),'outcome_attempt',{caseId:id,horizonIntervals:5,message:'Invalid historical bars.'});}
 await flush();
 const total=(await db.prepare('SELECT COUNT(*) n FROM signal_log').first()).n,cut=n=>iso(now-wait(n)*D),cooldown=iso(now-6*H);
 const old=await db.batch([
  db.prepare("SELECT id,created_at,json_extract(body,'$.symbol') AS symbol,json_extract(body,'$.identity.cik') AS cik FROM signal_log WHERE owner=? AND kind='discovery_case' AND created_at<=? AND json_extract(body,'$.status')='complete' ORDER BY created_at ASC,id ASC LIMIT ?").bind(owner,cut(5),400),
  db.prepare("SELECT json_extract(body,'$.caseId') AS c,COALESCE(json_extract(body,'$.horizonIntervals'),5) AS h FROM signal_log WHERE owner=? AND kind='discovery_outcome'").bind(owner),
  db.prepare("SELECT json_extract(body,'$.caseId') AS c,COALESCE(json_extract(body,'$.horizonIntervals'),5) AS h FROM signal_log WHERE owner=? AND kind='outcome_attempt' AND created_at>?").bind(owner,cooldown)]);
 const oldRows=old.reduce((s,r)=>s+(r.meta.rows_read??0),0);
 const nu=await db.prepare(DUE_SQL).bind(cut(5),cut(20),cut(60),cut(120),owner,cut(5),owner,owner,cooldown,8).all();
 // Alternative for comparison: every complete case, every outcome and every attempt read once, filtered in code (no cap).
 const alt=await db.batch([
  db.prepare("SELECT id,created_at FROM signal_log INDEXED BY discovery_case_lookup WHERE owner=? AND kind='discovery_case' AND created_at<=? AND json_extract(body,'$.status')='complete'").bind(owner,cut(5)),
  db.prepare("SELECT json_extract(body,'$.caseId') AS c,COALESCE(json_extract(body,'$.horizonIntervals'),5) AS h FROM signal_log INDEXED BY outcome_case_lookup WHERE owner=? AND kind='discovery_outcome'").bind(owner),
  db.prepare("SELECT json_extract(body,'$.caseId') AS c,COALESCE(json_extract(body,'$.horizonIntervals'),5) AS h,MAX(created_at) AS last FROM signal_log INDEXED BY outcome_attempt_lookup WHERE owner=? AND kind='outcome_attempt' GROUP BY 1,2").bind(owner)]);
 console.log(`  alternative (all cases, outcomes and attempts read once, filtered in code): ${alt.reduce((s,r)=>s+(r.meta.rows_read??0),0).toLocaleString()} rows read`);
 const plan=(await db.prepare('EXPLAIN QUERY PLAN '+DUE_SQL).bind(cut(5),cut(20),cut(60),cut(120),owner,cut(5),owner,owner,cooldown,8).all()).results.map(p=>p.detail);
 console.log(`\n=== ${days} days constructed · ${total.toLocaleString()} signal_log rows · ${cases.toLocaleString()} complete cases · ${outcomes} outcomes · ${attempts} attempts`);
 console.log(`  before (400 oldest, filtered in memory): ${oldRows.toLocaleString()} rows read [cases ${old[0].meta.rows_read}, outcomes ${old[1].meta.rows_read}, attempts ${old[2].meta.rows_read}]`);
 console.log(`  after  (due pairs filtered in SQL):      ${(nu.meta.rows_read??0).toLocaleString()} rows read · first pairs: ${nu.results.slice(0,3).map(r=>r.id+'|'+r.horizon).join(', ')}`);
 console.log('  plan: '+plan.join(' / '));
 await mf.dispose();
}
