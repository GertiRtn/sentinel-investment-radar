// Rows read by the real code (not a replayed SQL list) for one assessment's company file, the case view and the company
// page, in local Miniflare D1, loaded with REAL SEC companyfacts and submissions files. Read-only towards production:
// nothing is fetched from the network (SEC files are read from disk; market data is not connected, so no price call).
//   node scripts/figure-selection-workload.mjs <dir with CIK##########.json and SUB##########.json> [CIK ...]
// Run it in two checkouts (e.g. main and a branch) to compare. Added 2026-12-28 for figure-selection-v2.
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(process.cwd()+'/package.json');
const {Miniflare}=require(require.resolve('miniflare',{paths:[require.resolve('wrangler/package.json')]}));
const esbuild=require(require.resolve('esbuild',{paths:[require.resolve('wrangler/package.json')]}));
const [dir,...ciks]=process.argv.slice(2);if(!dir)throw new Error('usage: figure-selection-workload.mjs <dir> [CIK ...]');
const list=ciks.length?ciks:['0000314203','0000064996','0000320193'];
// D1 rows read are counted by wrapping the statement methods inside the worker (first() is read through all()).
const worker=`import {env} from 'cloudflare:workers';import * as fin from './lib/sentinel/financial';import {companyFile} from './lib/sentinel/edgar';import * as page from './app/api/company-page/route';import * as ctx from './app/api/case-context/route';
let rows=0,patched=false;function patch(){if(patched)return;patched=true;const P=Object.getPrototypeOf(env.DB.prepare('SELECT 1')),D=Object.getPrototypeOf(env.DB);
 const all=P.all,run=P.run,batch=D.batch;P.all=async function(){const r=await all.call(this);rows+=r.meta?.rows_read??0;return r};P.run=async function(){const r=await run.call(this);rows+=r.meta?.rows_read??0;return r};
 P.first=async function(c){const r=await this.all();const x=r.results[0];return x==null?null:c?x[c]:x};D.batch=async function(s){const r=await batch.call(this,s);for(const x of r)rows+=x.meta?.rows_read??0;return r}}
export default {async fetch(request){patch();globalThis.testUser='owner';const u=new URL(request.url),q=u.searchParams;rows=0;let status=200;
 if(u.pathname==='/assessment-file'){await companyFile(q.get('entity'),new Date().toISOString(),'recorded','owner',fin.TAG_LIST_V1,fin.FIGURE_SELECTION_CURRENT)}
 else{const r=await (u.pathname==='/company-page'?page:ctx).GET(request);status=r.status;await r.text()}
 return Response.json({rows,status,selection:fin.FIGURE_SELECTION_CURRENT??'figure-selection-v1 (no selection versions in this checkout)'})}};`;
const built=await esbuild.build({stdin:{contents:worker,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'neutral',format:'esm',target:'es2022',external:['cloudflare:workers'],
 plugins:[{name:'identity',setup(b){b.onResolve({filter:/chatgpt-auth$/},()=>({path:'identity',namespace:'identity'}));b.onLoad({filter:/.*/,namespace:'identity'},()=>({contents:'export async function getChatGPTUser(){return {userId:"owner",email:"research@example.test"}}',loader:'js'}))}}]});
const mf=new Miniflare({modules:true,compatibilityDate:'2026-05-15',cf:false,d1Databases:['DB'],r2Buckets:['ARCHIVE'],script:built.outputFiles[0].text});const db=await mf.getD1Database('DB');
for(const f of readdirSync('drizzle').filter(s=>s.endsWith('.sql')).sort())for(const sql of readFileSync('drizzle/'+f,'utf8').split('--> statement-breakpoint').filter(s=>s.trim()))await db.prepare(sql).run();
const fin=await import('data:text/javascript;base64,'+Buffer.from((await esbuild.build({stdin:{contents:"export {parseFacts} from './lib/sentinel/financial';",resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].text).toString('base64'));
const now=new Date().toISOString(),day=86400000;
for(const cik of list){
 const e='sec:'+cik,raw='raw-'+cik,sub=JSON.parse(readFileSync(`${dir}/SUB${cik}.json`,'utf8')),facts=fin.parseFacts(JSON.parse(readFileSync(`${dir}/CIK${cik}.json`,'utf8')),e,raw,now);
 const t=sub.tickers?.[0]??cik;
 await db.prepare('INSERT INTO raw_event(id,source,fetched_at,published_at,known_from,content_hash,payload,http_status) VALUES(?,?,?,NULL,?,?,?,200)').bind(raw,'fixture',now,now,raw,'{}').run();
 await db.prepare('INSERT INTO entity(id,cik,name,tickers,exchanges,sic,created_at,raw_event_id) VALUES(?,?,?,?,?,?,?,?)').bind(e,cik,sub.name,JSON.stringify(sub.tickers??[]),JSON.stringify(sub.exchanges??[]),sub.sic??null,now,raw).run();
 await db.prepare("INSERT INTO sec_run(id,entity_id,known_from,status,message,raw_event_id) VALUES(?,?,?,'success','fixture',?)").bind('run-'+cik,e,now,raw).run();
 const ins=db.prepare('INSERT OR IGNORE INTO financial_fact(id,entity_id,metric,source_tag,value,unit,period_start,period_end,fiscal_year,fiscal_period,form,known_from,filed,accession,raw_event_id,recorded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
 for(let i=0;i<facts.length;i+=500)await db.batch(facts.slice(i,i+500).map(f=>ins.bind(f.id,f.entity_id,f.metric,f.source_tag,f.value,f.unit,f.period_start,f.period_end,f.fiscal_year,f.fiscal_period,f.form,f.known_from,f.filed,f.accession,f.raw_event_id,f.recorded_at)));
 const r=sub.filings?.recent??{},fil=db.prepare('INSERT OR IGNORE INTO filing(id,entity_id,accession,form,filed_at,known_from,period_end,items,primary_document,raw_event_id,recorded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
 const n=(r.accessionNumber??[]).length;for(let i=0;i<n;i+=500)await db.batch(r.accessionNumber.slice(i,i+500).map((a,j)=>{const k=i+j;return fil.bind(e+':'+a,e,a,r.form[k],r.filingDate[k],r.filingDate[k]+'T23:59:59.999Z',r.reportDate[k]||null,r.items?.[k]||null,r.primaryDocument?.[k]||null,raw,now)}));
 const kase={version:'discovery-case-v2',candidateId:'c-'+cik,symbol:t,createdAt:now,status:'complete',conclusion:'MONITOR',decision:{version:'research-screen-v2'},identity:{cik,name:sub.name},event:{headline:sub.name+' signs contract',publishedAt:new Date(Date.parse(now)-day).toISOString(),source:'Fixture'}};
 await db.prepare("INSERT INTO signal_log(id,owner,created_at,kind,entity,body) VALUES(?,?,?,'discovery_case',?,?)").bind('case-'+cik,'owner',now,e,JSON.stringify(kase)).run();
 const get=async p=>(await (await mf.dispatchFetch('http://localhost'+p)).json());
 const a=await get('/assessment-file?entity='+e),c=await get('/case-context?case=case-'+cik),p=await get('/company-page?symbol='+t);
 console.log(`${t.padEnd(5)} facts ${String(facts.length).padStart(5)} filings ${String(n).padStart(5)} · assessment company file ${a.rows} · case view ${c.rows} (HTTP ${c.status}) · company page ${p.rows} (HTTP ${p.status}) · ${a.selection}`);
}
await mf.dispose();
