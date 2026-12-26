import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';const require=createRequire(import.meta.url),esbuild=require(require.resolve('esbuild',{paths:[require.resolve('wrangler/package.json')]}));const b=await esbuild.build({entryPoints:['lib/sentinel/outcome-observation.ts'],bundle:true,write:false,platform:'node',format:'esm'});const {compareForwardBars,OUTCOME_HORIZONS,horizonWaitDays,NO_BARS_MESSAGE,NO_SPY_BARS_MESSAGE,OUTCOME_UNAVAILABLE_RULE,outcomeUnavailable,isDataFailure,outcomeDueMs}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const bars=values=>({bars:values.map(([date,c])=>({t:date+'T04:00:00Z',c}))});const a=bars([['2026-01-01',1],['2026-01-02',10],['2026-01-05',11],['2026-01-06',12],['2026-01-07',13],['2026-01-08',14],['2026-01-09',15],['2026-01-12',100]]);const bmk=bars([['2026-01-02',20],['2026-01-05',20],['2026-01-06',20],['2026-01-07',20],['2026-01-08',20],['2026-01-09',22],['2026-01-12',99]]);
test('uses completed matched dates strictly after the case with five close-to-close intervals',()=>{const r=compareForwardBars(a,bmk,'2026-01-01T16:00:00Z','2026-01-12T13:00:00Z');assert.equal(r.entryDate,'2026-01-02');assert.equal(r.exitDate,'2026-01-09');assert.ok(Math.abs(r.stockReturn-.5)<1e-9);assert.ok(Math.abs(r.excessReturn-.4)<1e-9)});
test('insufficient matching bars wait and duplicates fail closed',()=>{assert.equal(compareForwardBars(a,bars([['2026-01-02',1]]),'2026-01-01T16:00:00Z','2026-01-12T13:00:00Z'),null);assert.throws(()=>compareForwardBars(bars([['2026-01-02',1],['2026-01-02',2]]),bmk,'2026-01-01T16:00:00Z','2026-01-12T13:00:00Z'))});
test('longer horizons use intervals+1 matched closes and stay separate from the 5-interval result',()=>{
 const days=Array.from({length:30},(_,i)=>new Date(Date.UTC(2026,0,2)+i*86400000).toISOString().slice(0,10));
 const stock={bars:days.map((d,i)=>({t:d+'T04:00:00Z',c:100+i}))},spy={bars:days.map(d=>({t:d+'T04:00:00Z',c:50}))};
 const five=compareForwardBars(stock,spy,'2026-01-01T16:00:00Z','2026-03-01T00:00:00Z');
 const twenty=compareForwardBars(stock,spy,'2026-01-01T16:00:00Z','2026-03-01T00:00:00Z',20);
 assert.equal(five.horizonIntervals,5);assert.equal(five.matchedDates.length,6);assert.ok(Math.abs(five.stockReturn-.05)<1e-9);
 assert.equal(twenty.horizonIntervals,20);assert.equal(twenty.matchedDates.length,21);assert.equal(twenty.exitDate,days[20]);assert.ok(Math.abs(twenty.stockReturn-.2)<1e-9);assert.equal(twenty.benchmarkReturn,0);
 assert.equal(compareForwardBars(stock,spy,'2026-01-01T16:00:00Z','2026-03-01T00:00:00Z',60),null,'not enough closes yet: wait, never guess');
 for(const bad of [0,-5,2.5])assert.throws(()=>compareForwardBars(stock,spy,'2026-01-01T16:00:00Z','2026-03-01T00:00:00Z',bad));
});
test('horizons and their waiting periods',()=>{
 assert.deepEqual([...OUTCOME_HORIZONS],[5,20,60,120]);
 assert.deepEqual(OUTCOME_HORIZONS.map(horizonWaitDays),[8,29,85,169],'5 keeps its original 8-day wait');
});
test('a late computation equals the on-time one: same case date and horizon, extra later bars change nothing',()=>{
 const days=Array.from({length:120},(_,i)=>new Date(Date.UTC(2026,0,2)+i*86400000).toISOString().slice(0,10));
 const stock=bars(days.map((d,i)=>[d,30+i*0.7])),spy=bars(days.map((d,i)=>[d,400+i*0.2])),caseAt='2026-01-01T15:00:00Z';
 for(const h of [5,20,60]){
  const onTimeAsOf=days[h+1]+'T13:00:00Z',lateAsOf=days[119]+'T13:00:00Z';
  const cut=b=>({bars:b.bars.filter(x=>x.t.slice(0,10)<onTimeAsOf.slice(0,10))});
  assert.deepEqual(compareForwardBars(stock,spy,caseAt,lateAsOf,h),compareForwardBars(cut(stock),cut(spy),caseAt,onTimeAsOf,h),'horizon '+h);
 }
});

test('no bars for the stock is reported as missing data, not as invalid bars; too few bars still waits',()=>{
 const spy=bars([['2026-01-02',1],['2026-01-05',1]]);
 assert.throws(()=>compareForwardBars({bars:null},spy,'2026-01-01T16:00:00Z','2026-01-12T13:00:00Z'),{message:'No IEX bars returned for this stock in the date range.'});
 assert.throws(()=>compareForwardBars({bars:[]},spy,'2026-01-01T16:00:00Z','2026-01-12T13:00:00Z'),{message:NO_BARS_MESSAGE});
 assert.throws(()=>compareForwardBars(spy,{bars:null},'2026-01-01T16:00:00Z','2026-01-12T13:00:00Z'),{message:NO_SPY_BARS_MESSAGE});
 assert.equal(compareForwardBars(bars([['2026-01-02',1]]),spy,'2026-01-01T16:00:00Z','2026-01-12T13:00:00Z'),null,'a short history is still "not enough matching bars"');
 assert.throws(()=>compareForwardBars(spy,spy,'not a date','2026-01-12T13:00:00Z'),{message:'Invalid historical bars.'});
});

test('final-state rule: one versioned constant; 8 attempts AND 14 days after due AND a data failure; never for provider failures',()=>{
 assert.equal(OUTCOME_UNAVAILABLE_RULE.version,'outcome-unavailable-v1');assert.equal(OUTCOME_UNAVAILABLE_RULE.minAttempts,8);assert.equal(OUTCOME_UNAVAILABLE_RULE.minDaysAfterDue,14);
 assert.ok(Object.isFrozen(OUTCOME_UNAVAILABLE_RULE)&&Object.isFrozen(OUTCOME_UNAVAILABLE_RULE.dataFailures),'changing a value means a new version');
 const due=outcomeDueMs('2026-11-01T15:00:00Z',5),D=86400000;assert.equal(due,Date.parse('2026-11-09T15:00:00Z'));
 const after=new Date(due+14*D).toISOString(),before=new Date(due+14*D-1).toISOString();
 assert.equal(outcomeUnavailable({attempts:8,lastAttemptAt:after,lastMessage:NO_BARS_MESSAGE},due),true);
 assert.equal(outcomeUnavailable({attempts:7,lastAttemptAt:after,lastMessage:NO_BARS_MESSAGE},due),false,'seven attempts are not enough');
 assert.equal(outcomeUnavailable({attempts:20,lastAttemptAt:before,lastMessage:NO_BARS_MESSAGE},due),false,'not yet 14 days after due');
 for(const m of ['Historical bar source unavailable (HTTP 503).','Historical data is not connected.','The operation was aborted due to timeout'])assert.equal(outcomeUnavailable({attempts:30,lastAttemptAt:after,lastMessage:m},due),false,m);
 for(const m of [NO_BARS_MESSAGE,'Invalid historical bars.','Fewer than 6 matching completed IEX daily bars are available.','Duplicate daily bar.','Unusable symbol.'])assert.equal(isDataFailure(m),true,m);
});
