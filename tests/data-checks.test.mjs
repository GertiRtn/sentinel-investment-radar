import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const esbuild=require(require.resolve('esbuild',{paths:[require.resolve('wrangler/package.json')]}));
const load=async entry=>{const b=await esbuild.build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'node',format:'esm'});return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));};
const M=await load(`export * from './lib/sentinel/data-checks';export {dataCheckDryRun} from './lib/sentinel/data-check-dry-run';export {derive,TAG_LIST_V1,TAG_LIST_V5} from './lib/sentinel/financial';export {buildCompanyPage} from './lib/sentinel/company-page';export {buildEvidencePack} from './lib/sentinel/evidence-pack';export {whatChanged} from './lib/sentinel/case-context';export {cashflowScenarios} from './lib/sentinel/cashflow-scenarios';export {freeCashFlow} from './lib/sentinel/free-cash-flow';export {priceAssessment} from './lib/sentinel/price-assessment';`);
const {dataChecks,dataCheckView,dataCheckDryRun,derive,DATA_CHECK_RULES}=M;
const BANNED=/\b(undervalued|overvalued|cheap|expensive|upside|target|buy|sell|should|wrong)\b/i;

// Shaped on the Phase 1 reference cases (values from their SEC filings as read on 2026-12-26); entities and ids are fixtures.
const fact=(entity,metric,tag,value,{start='2025-01-01',end='2025-12-31',form='10-K',filed='2026-02-20',accn='0000000001-26-000010',unit=metric==='eps_diluted'?'USD/shares':'USD',raw='raw-1'}={})=>
 ({id:[entity,tag,unit,start,end,accn].join(':'),entity_id:entity,metric,source_tag:tag,value,unit,period_start:start,period_end:end,fiscal_year:Number(end.slice(0,4)),fiscal_period:'FY',form,known_from:filed+'T23:59:59.999Z',filed,accession:accn,raw_event_id:raw,recorded_at:filed+'T23:59:59.999Z'});
const prior={start:'2024-01-01',end:'2024-12-31',filed:'2025-02-20',accn:'0000000001-25-000010'};
// MUX-shaped: the 10-K reports a profit (+34,434,000) and positive EPS; a later 10-Q carries a full-year 2025 net loss (-1,259,000) that wins on filing date.
const MUX=[fact('sec:mux','revenue','Revenues',150e6),fact('sec:mux','net_income','NetIncomeLoss',34434000),fact('sec:mux','eps_diluted','EarningsPerShareDiluted',0.66),
 fact('sec:mux','net_income','NetIncomeLoss',-1259000,{form:'10-Q',filed:'2026-05-06',accn:'0000000001-26-000020'}),
 fact('sec:mux','revenue','Revenues',140e6,prior),fact('sec:mux','net_income','NetIncomeLoss',20e6,prior),fact('sec:mux','eps_diluted','EarningsPerShareDiluted',0.4,prior)];
// MCY-shaped: the chosen tag (RevenueFromContractWithCustomerIncludingAssessedTax, $29.6M) is a sliver of total Revenues ($5.99B) in the same 10-K.
const MCY=[fact('sec:mcy','revenue','RevenueFromContractWithCustomerIncludingAssessedTax',29.6e6,{accn:'0000000002-26-000010'}),fact('sec:mcy','revenue','Revenues',5.99e9,{accn:'0000000002-26-000010'}),
 fact('sec:mcy','net_income','NetIncomeLoss',467e6,{accn:'0000000002-26-000010'}),fact('sec:mcy','eps_diluted','EarningsPerShareDiluted',8.43,{accn:'0000000002-26-000010'})];
const AS_OF='2026-06-01T00:00:00.000Z',state=(r,id)=>r.checks.find(c=>c.id===id).state;
const run=(rows,sic='3711',list)=>dataChecks(derive(rows,AS_OF,undefined,list),sic);

test('C1 (EPS vs net income sign) and C3 (full-year figure from a 10-Q) flag the MUX shape; the 10-K alone is clear',()=>{
 const r=run(MUX);assert.equal(r.version,'data-checks-v1');assert.equal(r.period,'2025-12-31');
 assert.equal(state(r,'C1'),'flagged');assert.equal(state(r,'C3'),'flagged');
 const c1=r.checks.find(c=>c.id==='C1'),c3=r.checks.find(c=>c.id==='C3');
 assert.equal(c1.text,'Data check: reported earnings per share is positive but reported net income is a loss for the year to 2025-12-31. Check the filing.');
 assert.match(c3.text,/full-year net income for the year to 2025-12-31 comes from a quarterly report \(10-Q filed 2026-05-06\), not the annual filing/);
 assert.deepEqual(c3.sources.map(s=>s.accession),['0000000001-26-000020']);
 const clean=run(MUX.filter(f=>f.form==='10-K'));for(const id of ['C1','C2','C3','C4'])assert.equal(state(clean,id),'clear',id);
 assert.equal(state(clean,'C5'),'clear','the figure used is the total Revenues tag');
 // Negative EPS with a profit is the other direction; a zero is not a conflict; a missing EPS is not checked (never clear).
 assert.match(run([fact('e','net_income','NetIncomeLoss',5),fact('e','eps_diluted','EarningsPerShareDiluted',-1)]).checks[0].text,/negative but reported net income is a profit/);
 assert.equal(state(run([fact('e','net_income','NetIncomeLoss',0),fact('e','eps_diluted','EarningsPerShareDiluted',-1)]),'C1'),'clear');
 assert.equal(state(run([fact('e','net_income','NetIncomeLoss',5)]),'C1'),'not_checked');
});

test('C5 (revenue tag under half of total Revenues in the same filing) flags the MCY shape; another filing or a close value does not',()=>{
 // MCY is an insurer (SIC 6331): C2 is skipped, so C5 is what catches the mislabelled revenue. As a non-financial company C2 would fire too.
 const r=run(MCY,'6331');assert.equal(state(r,'C5'),'flagged');for(const id of ['C1','C3'])assert.equal(state(r,id),'clear',id);assert.equal(state(r,'C2'),'not_applicable');assert.equal(state(run(MCY,'3711'),'C2'),'flagged');
 assert.match(r.checks.find(c=>c.id==='C5').text,/RevenueFromContractWithCustomerIncludingAssessedTax, \$29\.6M\) is less than half of total revenues reported in the same filing \(\$5\.99B\)/);
 const close=MCY.map(f=>f.source_tag==='Revenues'?{...f,value:50e6}:f);assert.equal(state(run(close),'C5'),'clear','29.6M is more than half of 50M');
 const other=MCY.map(f=>f.source_tag==='Revenues'?{...f,accession:'0000000002-26-000099',id:f.id+'x'}:f);assert.equal(state(run(other),'C5'),'not_checked','a Revenues tag from another filing is not compared');
 assert.equal(state(run(MCY.filter(f=>f.source_tag!=='Revenues')),'C5'),'not_checked');
});

test('C2 (revenue below net income) and C4 (revenue changes over 10x): flagged, clear, skipped for financial companies, not checked without an industry code',()=>{
 const small=[fact('e','revenue','Revenues',10e6),fact('e','net_income','NetIncomeLoss',40e6),fact('e','eps_diluted','EarningsPerShareDiluted',1)];
 assert.equal(state(run(small),'C2'),'flagged');assert.match(run(small).checks[1].text,/reported revenue \(\$10\.0M\) is below reported net income \(\$40\.0M\)/);
 assert.equal(state(run(small,'6022'),'C2'),'not_applicable','a bank');assert.equal(state(run(small,'6331'),'C2'),'not_applicable','an insurer');assert.equal(state(run(small,'6211'),'C2'),'not_applicable','a broker');
 assert.equal(state(run(small,'6798'),'C2'),'flagged','REITs are not treated as financial companies (investment-case isFinancial)');
 assert.equal(state(run(small,null),'C2'),'not_checked');assert.equal(state(run(small,''),'C2'),'not_checked');
 for(const id of ['C1','C3','C5'])assert.notEqual(state(run(small,'6022'),id),'not_applicable','the other checks still apply to financial companies');
 const jump=[fact('e','revenue','Revenues',2e9),fact('e','revenue','Revenues',150e6,prior)];assert.equal(state(run(jump),'C4'),'flagged');
 const drop=[fact('e','revenue','Revenues',10e6),fact('e','revenue','Revenues',150e6,prior)];assert.equal(state(run(drop),'C4'),'flagged');
 assert.equal(state(run(MUX.filter(f=>f.form==='10-K')),'C4'),'clear');
 assert.equal(state(run([fact('e','revenue','Revenues',2e9)]),'C4'),'not_checked','no prior year');
 assert.equal(state(run([fact('e','revenue','Revenues',2e9),fact('e','revenue','Revenues',-5,prior)]),'C4'),'not_checked');
});

test('display: only C1, C3 and C5 reach the view, with the version line and the filing link; wording has no banned or "wrong" words',()=>{
 assert.deepEqual([...DATA_CHECK_RULES.displayed],['C1','C3','C5']);assert.ok(Object.isFrozen(DATA_CHECK_RULES));
 const both=[...MUX,fact('sec:mux','revenue','Revenues',10e6,{start:'2025-01-01',end:'2025-12-31',form:'10-K',filed:'2026-02-20',accn:'0000000001-26-000010'})];
 const v=dataCheckView(derive(MUX,AS_OF),'3711','0000000001');
 assert.deepEqual(v.flags.map(f=>f.id),['C1','C3']);assert.equal(v.checkedWith,'checked with data-checks-v1');
 assert.equal(v.flags[1].sources[0].url,'https://www.sec.gov/Archives/edgar/data/1/000000000126000020/');
 const small=[fact('e','revenue','Revenues',10e6),fact('e','net_income','NetIncomeLoss',40e6),fact('e','eps_diluted','EarningsPerShareDiluted',1),fact('e','revenue','Revenues',150e6,prior)];
 const r=dataChecks(derive(small,AS_OF),'3711');assert.equal(state(r,'C2'),'flagged');assert.equal(state(r,'C4'),'flagged');
 assert.deepEqual(dataCheckView(derive(small,AS_OF),'3711',null).flags,[],'C2 and C4 are counted, not displayed');
 assert.equal(dataCheckView([],null,null).period,null);
 const texts=[...[MUX,MCY,small,both].flatMap(x=>dataChecks(derive(x,AS_OF),'3711').checks.flatMap(c=>[c.text,c.reason])),v.note].filter(Boolean);
 assert.ok(texts.length>10);for(const t of texts)assert.doesNotMatch(t,BANNED,t);
});

const deepFreeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);for(const v of Object.values(o))deepFreeze(v);}return o;};
test('no output change: every figure, P/E, free cash flow, scenario, case context and company page is identical with and without the checks',()=>{
 for(const [rows,sic] of [[MUX,'3711'],[MCY,'6331'],[[],null]]){
  const figures=deepFreeze(derive(rows,AS_OF,undefined,M.TAG_LIST_V5)),kase=deepFreeze({id:'c1',symbol:'FIX',createdAt:AS_OF,identity:{cik:'0000000001',name:'Fixture Inc.'},event:{headline:'Fixture Inc. wins contract',publishedAt:AS_OF},conclusion:'INVESTIGATE',decision:{version:'research-screen-v2'}});
  const security={status:'candidate_common',symbol:'FIX',rawEventId:'sec-1'},quote={symbol:'FIX',bid:19.99,ask:20.01,sourceTime:'2026-05-31T23:58:00.000Z',rawEventId:'q-1',stale:false,wideSpread:false};
  const outputs=()=>JSON.stringify({
   page:M.buildCompanyPage({symbol:'FIX',entity:{name:'Fixture Inc.',cik:'0000000001',sic},followed:false,cases:[kase],latestIdea:null,verifications:{},figures,quarterly:[],figuresAsOf:AS_OF,bars:{stock:null,spy:null,fetchedAt:null,error:'Market data is not connected.'},positions:{manualCents:null,inExperiment:null}}),
   context:M.whatChanged(M.buildEvidencePack({caseId:'c1',kase,figures,quarterlyFigures:[],asOf:AS_OF,recordedBy:AS_OF}),kase),
   pe:M.priceAssessment({figures,quote,security,asOf:AS_OF,filingsStale:false}),fcf:M.freeCashFlow(figures),scenarios:M.cashflowScenarios(figures,AS_OF),figures});
  const before=outputs();
  const checks=dataChecks(figures,sic),view=dataCheckView(figures,sic,'0000000001');   // frozen input: any write would throw
  assert.equal(outputs(),before,'identical after the checks ran');
  if(rows===MUX)assert.ok(view.flags.length===2&&checks.checks.length===5);
 }
});

test('dry run (pure): counts per check, examples capped at five ids, figures as the case saw them (filed, recorded and read by the case time)',()=>{
 const reads=[{rawEventId:'raw-1',knownFrom:'2026-02-21T00:00:00.000Z'}];
 const entities=new Map([['sec:mux',{sic:'3711',facts:MUX,successfulReads:reads}],['sec:mcy',{sic:'6331',facts:MCY,successfulReads:reads}]]);
 const cases=[...Array.from({length:7},(_,i)=>({id:'mux-'+i,asOf:'2026-06-0'+(i+1)+'T00:00:00.000Z',entityId:'sec:mux'})),
  {id:'mux-early',asOf:'2026-03-01T00:00:00.000Z',entityId:'sec:mux'},{id:'mcy-1',asOf:AS_OF,entityId:'sec:mcy'},{id:'none',asOf:AS_OF,entityId:null},{id:'gone',asOf:AS_OF,entityId:'sec:zzz'}];
 const r=dataCheckDryRun(cases,entities,AS_OF);
 assert.equal(r.version,'data-check-dry-run-v1');assert.equal(r.checksVersion,'data-checks-v1');
 assert.deepEqual(r.cases,{read:11,examined:9,noSecCompany:1,companyNotRead:1,byFigureSelection:{'figure-selection-v1':9}});
 assert.equal(r.checks.C1.flagged,7,'mux-early was assessed before the 10-Q was filed');assert.equal(r.checks.C1.checked,9);
 assert.deepEqual(r.checks.C1.examples,['mux-0','mux-1','mux-2','mux-3','mux-4']);assert.equal(r.checks.C3.flagged,7);
 assert.equal(r.checks.C5.flagged,1);assert.deepEqual(r.checks.C5.examples,['mcy-1']);assert.equal(r.checks.C2.notApplicable,1);
 assert.equal(r.checks.C2.displayed,false);assert.equal(r.checks.C4.displayed,false);assert.equal(r.checks.C5.displayed,true);
 const s=JSON.stringify(r);for(const x of ['34434000','1259000','5990000000','NetIncomeLoss','Revenues"','FIX'])assert.ok(!s.includes(x),x);
 const unread=dataCheckDryRun([{id:'u',asOf:AS_OF,entityId:'sec:mux'}],new Map([['sec:mux',{sic:'3711',facts:MUX,successfulReads:[]}]]),AS_OF);
 assert.equal(unread.checks.C1.notChecked,1,'facts from no successful SEC read by the case time are not used');
});
