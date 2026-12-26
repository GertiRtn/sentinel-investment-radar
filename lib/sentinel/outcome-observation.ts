/** Forward horizons in matched trading-day intervals. 5 is the original v1 horizon; the others are separate records. */
export const OUTCOME_HORIZONS=[5,20,60,120] as const;
/** Calendar days to wait before a horizon can possibly be complete (5 → 8, as before). */
export const horizonWaitDays=(intervals:number)=>Math.ceil(intervals*7/5)+1;
/** Compares intervals+1 matched completed daily closes (default 5 intervals = six closes), beginning after the case date. */
/** Failure messages. "No IEX bars" replaces "Invalid historical bars." (2026-12-26) when the stock's response has no bars at all. */
export const NO_BARS_MESSAGE='No IEX bars returned for this stock in the date range.';
export const NO_SPY_BARS_MESSAGE='No IEX bars returned for SPY in the date range.';
export const notEnoughBarsMessage=(intervals:number)=>`Fewer than ${intervals+1} matching completed IEX daily bars are available.`;

/**
 * Final state for an outcome that cannot be observed (outcome-unavailable-v1, 2026-12-26). Changing a value means a new
 * version, never an edit. A (case, horizon) pair becomes unavailable when it has at least minAttempts failed attempts,
 * the latest one at least minDaysAfterDue calendar days after the horizon was due, and that latest failure is about the
 * stock's data (not the provider, the network or the configuration). Unavailable is never a gain, a loss or a pass.
 */
export const OUTCOME_UNAVAILABLE_RULE=Object.freeze({version:'outcome-unavailable-v1',minAttempts:8,minDaysAfterDue:14,
 dataFailures:Object.freeze([NO_BARS_MESSAGE,'Invalid historical bars.','Fewer than ','Duplicate daily bar.','Unusable symbol.'])});
/** Whether an attempt message describes the stock's data (as opposed to the provider, network or configuration). */
export const isDataFailure=(message:unknown)=>typeof message==='string'&&OUTCOME_UNAVAILABLE_RULE.dataFailures.some(m=>message.startsWith(m));
/** Due time of a horizon for a case (the horizon calendar: horizonWaitDays after the case). */
export const outcomeDueMs=(caseAt:string,intervals:number)=>Date.parse(caseAt)+horizonWaitDays(intervals)*86400000;
/** The rule, applied to a pair's attempts: count, time of the latest attempt and its message. */
export function outcomeUnavailable(a:{attempts:number;lastAttemptAt:string|number|null;lastMessage:unknown},dueMs:number){
 const last=typeof a.lastAttemptAt==='number'?a.lastAttemptAt:Date.parse(String(a.lastAttemptAt??''));
 return a.attempts>=OUTCOME_UNAVAILABLE_RULE.minAttempts&&Number.isFinite(last)&&last>=dueMs+OUTCOME_UNAVAILABLE_RULE.minDaysAfterDue*86400000&&isDataFailure(a.lastMessage);
}

export function compareForwardBars(stock:any,benchmark:any,caseAt:string,asOf:string,intervals=5){
 const caseDay=caseAt.slice(0,10),today=asOf.slice(0,10);if(!Number.isFinite(Date.parse(caseAt))||!Number.isFinite(Date.parse(asOf)))throw new Error('Invalid historical bars.');
 // A response with no bars (Alpaca sends none, or an empty list, when IEX has no trades for the stock in the range) is missing data, not invalid data.
 if(!Array.isArray(stock?.bars)||stock.bars.length===0)throw new Error(NO_BARS_MESSAGE);
 if(!Array.isArray(benchmark?.bars)||benchmark.bars.length===0)throw new Error(NO_SPY_BARS_MESSAGE);
 const valid=(rows:any[])=>{const map=new Map<string,number>();for(const b of rows){if(typeof b.t!=='string'||!Number.isFinite(Date.parse(b.t))||typeof b.c!=='number'||!Number.isFinite(b.c)||b.c<=0)continue;const day=b.t.slice(0,10);if(day<=caseDay||day>=today)continue;if(map.has(day))throw new Error('Duplicate daily bar.');map.set(day,b.c);}return map;};
 const a=valid(stock.bars),b=valid(benchmark.bars),days=[...a.keys()].filter(day=>b.has(day)).sort();if(!Number.isInteger(intervals)||intervals<1)throw new Error('Invalid horizon.');if(days.length<intervals+1)return null;
 const entry=days[0],exit=days[intervals],stockReturn=a.get(exit)!/a.get(entry)!-1,benchmarkReturn=b.get(exit)!/b.get(entry)!-1;
 return {entryDate:entry,exitDate:exit,stockEntry:a.get(entry)!,stockExit:a.get(exit)!,benchmarkEntry:b.get(entry)!,benchmarkExit:b.get(exit)!,stockReturn,benchmarkReturn,excessReturn:stockReturn-benchmarkReturn,matchedDates:days.slice(0,intervals+1),horizonIntervals:intervals};
}
