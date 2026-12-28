import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const esbuild=require(require.resolve('esbuild',{paths:[require.resolve('wrangler/package.json')]}));
const load=async entry=>{const b=await esbuild.build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'node',format:'esm'});return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));};
const M=await load(`export * from './lib/sentinel/financial';export {dataChecks} from './lib/sentinel/data-checks';export {buildEvidencePack} from './lib/sentinel/evidence-pack';export {selectionComparison} from './lib/sentinel/selection-comparison';`);
const {derive,FIGURE_SELECTION_V1:V1,FIGURE_SELECTION_V2:V2,FIGURE_SELECTION_RULES,caseFigureSelection,figuresLabel,TAG_LIST_V1,TAG_LIST_V5}=M;
const BANNED=/\b(undervalued|overvalued|cheap|expensive|upside|target|buy|sell|should)\b/i;

// Shaped on the Phase 1 reference filings (values as in the SEC files read 2026-12-28); entity ids are fixtures.
const fact=(entity,metric,tag,value,{start='2025-01-01',end='2025-12-31',form='10-K',filed='2026-03-17',accn='0000000001-26-000010'}={})=>{const unit=metric==='eps_diluted'?'USD/shares':'USD';
 return {id:[entity,tag,unit,start,end,accn].join(':'),entity_id:entity,metric,source_tag:tag,value,unit,period_start:start,period_end:end,fiscal_year:Number(end.slice(0,4)),fiscal_period:form.startsWith('10-Q')?'Q1':'FY',form,known_from:filed+'T23:59:59.999Z',filed,accession:accn,raw_event_id:'raw',recorded_at:filed+'T23:59:59.999Z'};};
// MUX: the 10-K (filed 2026-03-17) reports +34,434,000; the Q1 10-Q (filed 2026-05-06) carries -1,259,000 with full-year 2025 dates.
const MUX=[fact('m','net_income','NetIncomeLoss',34434000),fact('m','eps_diluted','EarningsPerShareDiluted',0.64),fact('m','revenue','Revenues',150e6),fact('m','cfo','NetCashProvidedByUsedInOperatingActivities',6.865e6),
 fact('m','net_income','NetIncomeLoss',-1259000,{form:'10-Q',filed:'2026-05-06',accn:'0000000001-26-000020'})];
// MCY: in one 10-K the first tag in order (IncludingAssessedTax, $29.6M) is a sliver of total Revenues ($5,992,468,000).
const MCY=[fact('c','revenue','RevenueFromContractWithCustomerIncludingAssessedTax',29.6e6,{filed:'2026-02-17',accn:'0000000002-26-000010'}),fact('c','revenue','Revenues',5992468000,{filed:'2026-02-17',accn:'0000000002-26-000010'}),
 fact('c','net_income','NetIncomeLoss',467e6,{filed:'2026-02-17',accn:'0000000002-26-000010'})];
const NOW='2026-12-28T00:00:00.000Z';
const get=(figs,metric,end='2025-12-31')=>figs.find(f=>f.metric===metric&&f.period_end===end);

test('MUX shape: v1 takes the 10-Q full-year net loss; v2 takes the 10-K profit and keeps the conflict visible in the evidence note',()=>{
 const a=derive(MUX,NOW),b=derive(MUX,NOW,undefined,TAG_LIST_V1,V2);
 assert.equal(get(a,'net_income').value,-1259000);assert.equal(get(a,'net_income').inputs[0].form,'10-Q');assert.equal(get(a,'net_income').selectionNote,undefined,'v1 figures carry no v2 fields');
 const ni=get(b,'net_income');assert.equal(ni.value,34434000);assert.equal(ni.inputs[0].form,'10-K');assert.equal(ni.figureSelection,V2);
 assert.equal(ni.selectionNote,"A quarterly report (10-Q filed 2026-05-06) gives -1.3M for this full year; the annual filing's value (10-K filed 2026-03-17) is used.");
 assert.deepEqual(ni.conflicts.map(f=>f.value),[-1259000]);
 const pack=M.buildEvidencePack({caseId:'x',kase:{identity:{cik:'0000000001'}},figures:b,quarterlyFigures:[],asOf:NOW,recordedBy:NOW});
 assert.match(pack.items.find(i=>i.id.startsWith('A:net_income:2025-12-31')).note,/quarterly report \(10-Q filed 2026-05-06\)/);
 assert.equal(M.buildEvidencePack({caseId:'x',kase:{identity:{cik:'0000000001'}},figures:a,quarterlyFigures:[],asOf:NOW,recordedBy:NOW}).items.find(i=>i.id.startsWith('A:net_income:2025-12-31')).note,null,'v1 evidence notes unchanged');
 assert.deepEqual(M.dataChecks(a,'1040').checks.filter(c=>c.state==='flagged').map(c=>c.id),['C1','C3']);
 assert.deepEqual(M.dataChecks(b,'1040').checks.filter(c=>c.state==='flagged').map(c=>c.id),[],'v2: data checks no longer flag C1/C3');
});

test('MCY shape: v1 takes the small revenue tag; v2 takes total Revenues with the fixed note, and only under the C5 condition',()=>{
 assert.equal(get(derive(MCY,NOW),'revenue').value,29.6e6);
 const r=get(derive(MCY,NOW,undefined,TAG_LIST_V1,V2),'revenue');assert.equal(r.value,5992468000);assert.equal(r.inputs[0].source_tag,'Revenues');
 assert.equal(r.selectionNote,'Revenue taken from the total Revenues tag; another revenue tag was far smaller.');assert.equal(r.selectionNote,FIGURE_SELECTION_RULES.revenueNote);
 assert.deepEqual(r.alsoReported.map(f=>f.source_tag),['RevenueFromContractWithCustomerIncludingAssessedTax'],'the smaller tag stays visible');
 const close=MCY.map(f=>f.source_tag==='Revenues'?{...f,value:50e6}:f);assert.equal(get(derive(close,NOW,undefined,TAG_LIST_V1,V2),'revenue').value,29.6e6,'29.6M is not below half of 50M: tag order kept');
 const other=MCY.map(f=>f.source_tag==='Revenues'?{...f,accession:'0000000002-26-000099',id:f.id+'x'}:f);assert.equal(get(derive(other,NOW,undefined,TAG_LIST_V1,V2),'revenue').value,29.6e6,'a Revenues tag from another filing is not used');
 assert.deepEqual(M.dataChecks(derive(MCY,NOW,undefined,TAG_LIST_V1,V2),'6331').checks.filter(c=>c.state==='flagged').map(c=>c.id),[]);
});

test('annual beats quarterly; a quarterly value is used when no annual filing reports the period; known_from is respected',()=>{
 const Q={form:'10-Q',filed:'2026-05-06',accn:'0000000001-26-000020'};
 const onlyQ=[fact('q','cfo','NetCashProvidedByUsedInOperatingActivities',-5,Q)];
 assert.equal(get(derive(onlyQ,NOW,undefined,TAG_LIST_V1,V2),'cfo').value,-5,'no annual filing: the quarterly value is used');
 assert.equal(get(derive(onlyQ,NOW,undefined,TAG_LIST_V1,V2),'cfo').selectionNote,undefined);
 // A 10-Q filed before the 10-K: before the 10-K's filing date only the 10-Q value is usable; after it, the 10-K's.
 const early=[fact('k','net_income','NetIncomeLoss',10,{form:'10-Q',filed:'2026-01-20',accn:'0000000001-26-000005'}),fact('k','net_income','NetIncomeLoss',12,{filed:'2026-03-17'})];
 assert.equal(get(derive(early,'2026-02-01T00:00:00.000Z',undefined,TAG_LIST_V1,V2),'net_income').value,10,'the 10-K is not usable before its filing date');
 assert.equal(get(derive(early,'2026-04-01T00:00:00.000Z',undefined,TAG_LIST_V1,V2),'net_income').value,12);
 assert.equal(get(derive(MUX,'2026-04-01T00:00:00.000Z',undefined,TAG_LIST_V1,V1),'net_income').value,34434000,'v1 before the 10-Q was filed');
 // Two annual filings: the later one (a restatement in a 10-K/A or the next 10-K) still wins, as in v1.
 const restated=[fact('r','revenue','Revenues',100),fact('r','revenue','Revenues',101,{form:'10-K/A',filed:'2026-06-01',accn:'0000000001-26-000030'})];
 assert.equal(get(derive(restated,NOW,undefined,TAG_LIST_V1,V2),'revenue').value,101);
 for(const form of ['20-F','40-F'])assert.equal(get(derive([fact('f','revenue','Revenues',7,{form}),fact('f','revenue','Revenues',9,Q)],NOW,undefined,TAG_LIST_V1,V2),'revenue').value,7,form);
});

test('v2 touches only full-year revenue, net income, EPS, operating cash flow and capital spending; v1 is the default and unchanged',()=>{
 assert.deepEqual([...FIGURE_SELECTION_RULES.annualFirstMetrics],['revenue','net_income','eps_diluted','cfo','capex']);assert.ok(Object.isFrozen(FIGURE_SELECTION_RULES));
 const Q={form:'10-Q',filed:'2026-05-06',accn:'0000000001-26-000020'};
 const rows=[fact('o','operating_income','OperatingIncomeLoss',5),fact('o','operating_income','OperatingIncomeLoss',6,Q),fact('o','capex','PaymentsToAcquirePropertyPlantAndEquipment',3),fact('o','capex','PaymentsToAcquirePropertyPlantAndEquipment',4,Q)];
 const b=derive(rows,NOW,undefined,TAG_LIST_V5,V2);assert.equal(get(b,'operating_income').value,6,'operating income: v1 rule (latest filing)');assert.equal(get(b,'capex').value,3,'capital spending: annual first');
 for(const x of [MUX,MCY,rows])assert.deepEqual(derive(x,NOW),derive(x,NOW,undefined,TAG_LIST_V1,V1),'default = v1');
 assert.throws(()=>derive(MUX,NOW,undefined,TAG_LIST_V1,'figure-selection-v9'),/Unknown figure selection/);
 assert.equal(caseFigureSelection({}),V1,'a stored case without the field is v1');assert.equal(caseFigureSelection({figureSelection:V2}),V2);assert.equal(caseFigureSelection({figureSelection:'other'}),V1);
 assert.equal(figuresLabel(V1),'figures: v1');assert.equal(figuresLabel(V2),'figures: v2');assert.equal(figuresLabel(undefined),'figures: v1');
 for(const t of [FIGURE_SELECTION_RULES.revenueNote,get(derive(MUX,NOW,undefined,TAG_LIST_V1,V2),'net_income').selectionNote])assert.doesNotMatch(t,BANNED);
});

test('selection comparison shows old and new figure versions apart (counts only)',()=>{
 const k=(id,fs,dir='good')=>({id,symbol:id.toUpperCase(),createdAt:'2026-11-01T15:00:00.000Z',status:'complete',conclusion:'INVESTIGATE',screenVersion:'research-screen-v2',matchLevel:'named_in_headline',direction:dir,label:{version:'news-direction-v2',source:'stored',storedVersion:'news-direction-v2'},...(fs?{figureSelection:fs}:{})});
 const r=M.selectionComparison({cases:[k('a'),k('b',V2),k('c',V2,'neutral')],outcomes:[],horizon:5,now:'2026-12-28T00:00:00.000Z'});
 assert.deepEqual(r.figureVersions,{'figure-selection-v1':1,'figure-selection-v2':2});
 const all={...r.groups.selected.byFigureSelection.cases};for(const [v,n] of Object.entries(r.groups.notSelected.byFigureSelection.cases))all[v]=(all[v]??0)+n;
 assert.deepEqual(all,{'figure-selection-v1':1,'figure-selection-v2':2});assert.ok(r.missing.some(m=>/more than one figure-selection version/.test(m)));
 assert.ok(r.cases.every(c=>c.figureSelection));
});
