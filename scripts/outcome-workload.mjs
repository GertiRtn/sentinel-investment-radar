// Rows read by the outcome step's selection (dueOutcomePairs), on CONSTRUCTED data shaped like production. Local and
// read-only towards production: it builds a throwaway D1 in Miniflare and writes nothing anywhere else.
// Compares the old selection (400 oldest complete cases, filtered afterwards) with outcome-selection-v2 (every case,
// outcome and attempt read once, filtered in code). The v2 queries are read from lib/sentinel/outcome-collector.ts.
// Usage: node scripts/outcome-workload.mjs [days=30,60]
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {Miniflare}=require(require.resolve('miniflare',{paths:[require.resolve('wrangler/package.json')]}));
const H=3600000,D=24*H,owner='owner',HORIZONS=[5,20,60,120],wait=i=>Math.ceil(i*7/5)+1,iso=ms=>new Date(ms).toISOString();
const src=readFileSync('lib/sentinel/outcome-collector.ts','utf8'),q=k=>{const m=src.match(new RegExp(' '+k+':"([^"]+)"'));if(!m)throw new Error('query '+k+' not found');return m[1];};
const NEW={cases:q('cases'),done:q('done'),attempts:q('attempts')};
for(const days of (process.argv[2]||'30,60').split(',').map(Number)){
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',d1Databases:['DB'],compatibilityDate:'2026-05-15'}),db=await mf.getD1Database('DB');
 for(const f of readdirSync('drizzle').filter(s=>s.endsWith('.sql')).sort())for(const sql of readFileSync('drizzle/'+f,'utf8').split('--> statement-breakpoint').filter(s=>s.trim()))await db.prepare(sql).run();
 const now=Date.parse('2026-12-26T12:00:00Z'),start=now-days*D,ids=[];let batch=[],outcomes=0,attempts=0;
 const flush=async()=>{if(batch.length){await db.batch(batch);batch=[]}},ins=async(id,at,kind,body)=>{batch.push(db.prepare('INSERT INTO signal_log(id,owner,created_at,kind,entity,body) VALUES(?,?,?,?,NULL,?)').bind(id,owner,at,kind,JSON.stringify(body)));if(batch.length>=1000)await flush();};
 // Per hour: 125 candidates, 6 cases (4 complete), one stage record.
 for(let h=0;h<days*24;h++){const at=iso(start+h*H);
  for(let i=0;i<125;i++)await ins(`cand-${h}-${i}`,at,'discovery_candidate',{headline:'x',symbols:['S'+i],priority:i%3?'unclassified':'topic match'});
  for(let i=0;i<6;i++){const id=`case-${h}-${i}`;await ins(id,at,'discovery_case',{candidateId:`cand-${h}-${i}`,symbol:'S'+i,status:i<4?'complete':'unresolved'});if(i<4)ids.push([id,start+h*H]);}
  await ins('stage-'+h,at,'pipeline_stage',{stage:'outcomes',status:'complete'});}
 // The stuck state seen live: only the 400 oldest complete cases have outcomes; seven pairs fail every six hours for 30 days.
 for(const [id,t] of ids.slice(0,400))for(const n of HORIZONS)if(t<=now-wait(n)*D){outcomes++;await ins('out-'+id+'-'+n,iso(now-D),'discovery_outcome',{caseId:id,horizonIntervals:n});}
 for(const [id] of ids.slice(400,407))for(let k=0;k<Math.min(days,30)*4;k++){attempts++;await ins(`att-${id}-${k}`,iso(now-k*6*H-60000),'outcome_attempt',{caseId:id,horizonIntervals:5});}
 await flush();
 const total=(await db.prepare('SELECT COUNT(*) n FROM signal_log').first()).n,cut5=iso(now-wait(5)*D),cooldown=iso(now-6*H),rows=r=>r.reduce((s,x)=>s+(x.meta.rows_read??0),0);
 const old=await db.batch([
  db.prepare("SELECT id,created_at,json_extract(body,'$.symbol') AS symbol,json_extract(body,'$.identity.cik') AS cik FROM signal_log WHERE owner=? AND kind='discovery_case' AND created_at<=? AND json_extract(body,'$.status')='complete' ORDER BY created_at ASC,id ASC LIMIT ?").bind(owner,cut5,400),
  db.prepare("SELECT json_extract(body,'$.caseId') AS c,COALESCE(json_extract(body,'$.horizonIntervals'),5) AS h FROM signal_log WHERE owner=? AND kind='discovery_outcome'").bind(owner),
  db.prepare("SELECT json_extract(body,'$.caseId') AS c,COALESCE(json_extract(body,'$.horizonIntervals'),5) AS h FROM signal_log WHERE owner=? AND kind='outcome_attempt' AND created_at>?").bind(owner,cooldown)]);
 const nu=await db.batch([db.prepare(NEW.cases).bind(owner,cut5),db.prepare(NEW.done).bind(owner),db.prepare(NEW.attempts).bind(owner)]);
 console.log(`${days} days constructed · ${total.toLocaleString()} signal_log rows · ${ids.length.toLocaleString()} complete cases · ${outcomes} outcomes · ${attempts} attempts`);
 console.log(`  before (400 oldest, filtered afterwards): ${rows(old).toLocaleString()} rows read`);
 console.log(`  after  (outcome-selection-v2, read once): ${rows(nu).toLocaleString()} rows read`);
 await mf.dispose();
}
