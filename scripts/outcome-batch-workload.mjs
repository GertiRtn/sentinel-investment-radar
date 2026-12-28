// Rows read by ONE whole outcome run (the real observeOutcomes: selection, Alpaca pause checks, writes), on CONSTRUCTED
// data shaped like production, in local Miniflare D1. Alpaca is answered by a local mock (nothing leaves the machine).
// Run it in two checkouts (e.g. main and a branch) to compare. Added 2026-12-28 for outcome-batch-v2.
//   node scripts/outcome-batch-workload.mjs [days=30]
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(process.cwd()+'/package.json');
const {Miniflare,createFetchMock}=require(require.resolve('miniflare',{paths:[require.resolve('wrangler/package.json')]}));
const esbuild=require(require.resolve('esbuild',{paths:[require.resolve('wrangler/package.json')]}));
const days=Number(process.argv[2]||30),H=3600000,D=24*H,owner='owner',HORIZONS=[5,20,60,120],wait=i=>Math.ceil(i*7/5)+1,iso=ms=>new Date(ms).toISOString();
const worker=`import {env} from 'cloudflare:workers';import * as oc from './lib/sentinel/outcome-collector';
let rows=0,patched=false;function patch(){if(patched)return;patched=true;const P=Object.getPrototypeOf(env.DB.prepare('SELECT 1')),B=Object.getPrototypeOf(env.DB);
 const all=P.all,run=P.run,batch=B.batch;P.all=async function(){const r=await all.call(this);rows+=r.meta?.rows_read??0;return r};P.run=async function(){const r=await run.call(this);rows+=r.meta?.rows_read??0;return r};
 P.first=async function(c){const r=await this.all();const x=r.results[0];return x==null?null:c?x[c]:x};B.batch=async function(s){const r=await batch.call(this,s);for(const x of r)rows+=x.meta?.rows_read??0;return r}}
export default {async fetch(){patch();rows=0;const r=await oc.observeOutcomes('owner');return Response.json({rows,attempted:r.attempted,counts:r.counts,bars:r.requests?.bars,elapsedMs:r.elapsedMs,version:oc.OUTCOME_BATCH?.version??'outcome-batch-v1 (8 pairs; no version in this checkout)'})}};`;
const built=await esbuild.build({stdin:{contents:worker,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'neutral',format:'esm',target:'es2022',external:['cloudflare:workers']});
const mock=createFetchMock();mock.disableNetConnect();
const now=Date.now(),barDays=Array.from({length:Math.min(900,days+200)},(_,i)=>iso(now-(days+200-i)*D).slice(0,10));
mock.get('https://data.alpaca.markets').intercept({path:/^\/v2\/stocks\/[^/]+\/bars\?/}).reply(200,JSON.stringify({bars:barDays.map((d,i)=>({t:d+'T04:00:00Z',c:100+i%7})),next_page_token:null})).persist();
const mf=new Miniflare({modules:true,compatibilityDate:'2026-05-15',cf:false,d1Databases:['DB'],r2Buckets:['ARCHIVE'],fetchMock:mock,script:built.outputFiles[0].text,bindings:{ALPACA_DATA_KEY_ID:'fixture-key',ALPACA_DATA_SECRET:'fixture-secret'}});
const db=await mf.getD1Database('DB');
for(const f of readdirSync('drizzle').filter(s=>s.endsWith('.sql')).sort())for(const sql of readFileSync('drizzle/'+f,'utf8').split('--> statement-breakpoint').filter(s=>s.trim()))await db.prepare(sql).run();
// Same shape as scripts/outcome-workload.mjs: per hour 125 candidates, 6 cases (4 complete, distinct symbols), one stage
// record; the 400 oldest complete cases have their outcomes; seven pairs fail every six hours.
const start=now-days*D,ids=[];let batch=[],sym=0;
const flush=async()=>{if(batch.length){await db.batch(batch);batch=[]}},ins=async(id,at,kind,body)=>{batch.push(db.prepare('INSERT INTO signal_log(id,owner,created_at,kind,entity,body) VALUES(?,?,?,?,NULL,?)').bind(id,owner,at,kind,JSON.stringify(body)));if(batch.length>=1000)await flush();};
for(let h=0;h<days*24;h++){const at=iso(start+h*H);
 for(let i=0;i<125;i++)await ins(`cand-${h}-${i}`,at,'discovery_candidate',{headline:'x',symbols:['S'+i],priority:i%3?'unclassified':'topic match'});
 for(let i=0;i<6;i++){const id=`case-${h}-${i}`;await ins(id,at,'discovery_case',{candidateId:`cand-${h}-${i}`,symbol:'S'+(sym++).toString(36).toUpperCase(),status:i<4?'complete':'unresolved'});if(i<4)ids.push([id,start+h*H]);}
 await ins('stage-'+h,at,'pipeline_stage',{stage:'outcomes',status:'complete'});}
for(const [id,t] of ids.slice(0,400))for(const n of HORIZONS)if(t<=now-wait(n)*D)await ins('out-'+id+'-'+n,iso(now-D),'discovery_outcome',{caseId:id,horizonIntervals:n});
for(const [id] of ids.slice(400,407))for(let k=0;k<Math.min(days,30)*4;k++)await ins(`att-${id}-${k}`,iso(now-k*6*H-7*H),'outcome_attempt',{caseId:id,horizonIntervals:5});
await flush();
// The shared Alpaca pause row exists in production once any 429 has happened (cleared, not deleted), so each pause check reads it.
await db.prepare("INSERT INTO source_state(source,failures,checked_at,retry_at,error) VALUES('alpaca:rate-limit',0,?,NULL,NULL)").bind(iso(now-D)).run();
const total=(await db.prepare('SELECT COUNT(*) n FROM signal_log').first()).n;
const r=await (await mf.dispatchFetch('http://localhost/')).json();
console.log(`${days} days constructed · ${total.toLocaleString()} signal_log rows · ${ids.length.toLocaleString()} complete cases`);
console.log(`${r.version}: one outcome run read ${r.rows.toLocaleString()} rows · ${r.attempted} pairs ${JSON.stringify(r.counts)} · ${r.bars} bar requests · ${r.elapsedMs ?? '?'} ms`);
await mf.dispose();
