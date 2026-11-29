import type {PublicMarketObservation} from "./blue-desk-public-markets.ts";
import type {LedgerSeries} from "./treasury-ledger-reader-core.ts";
import {expectedHomeEtfSession} from "./bluebelly-home-etf-history.ts";
import {sourceDateFresh} from "./bluebelly-breadth-dated.ts";
import {SECONDARY_QUOTE_SPECS,parseSecondary} from "./bluebelly-secondary-quote-core.ts";

export type ConditionKind="ai"|"energy"|"bonds"|"breadth";
const ids:Record<ConditionKind,readonly string[]>={ai:["smh","soxx"],energy:["brent-futures","brent","wti"],bonds:["us10y-fred","us10y"],breadth:["breadth:S5FI"]};
const types={ai:"AI / Semis",energy:"Energy",bonds:"Rates",breadth:"Breadth"} as const;

export function conditionHasLevel(row:PublicMarketObservation|null,now:Date):boolean{
 if(!row||row.frequency!=="daily"||typeof row.last!=="number"||!Number.isFinite(row.last)||!row.asOf)return false;
 const stamp=Date.parse(row.asOf);
 return Number.isFinite(stamp)&&stamp<=+now;
}
export function conditionIsCurrent(row:PublicMarketObservation|null,kind:ConditionKind,now:Date):boolean{
 if(!conditionHasLevel(row,now)||!row||row.dataStatus==="UNAVAILABLE_OR_STALE")return false;
 if(kind==="energy"&&row.id==="brent-futures")return brentQuoteWithinWindow(row.asOf!,now);
 const day=row.asOf!.slice(0,10);
 if(kind==="ai"){const expected=expectedHomeEtfSession(now);return expected!==null&&day===expected;}
 return sourceDateFresh(day,now);
}
/** Consume existing shared rows only. Never substitute an unrelated asset or
 * promote a dated but stale reading into a current directional signal. */
export function selectConditionRow(rows:readonly PublicMarketObservation[],kind:ConditionKind,now:Date):PublicMarketObservation|null{
 const eligible=rows.filter(r=>r.type===types[kind]&&ids[kind].includes(r.id)&&conditionHasLevel(r,now));
 return eligible.sort((a,b)=>{
  const current=Number(conditionIsCurrent(b,kind,now))-Number(conditionIsCurrent(a,kind,now));
  const date=b.asOf!.localeCompare(a.asOf!);
  const delta=Number(Number.isFinite(b.change))-Number(Number.isFinite(a.change));
  const official=kind==="bonds"?Number(b.sourceName==="U.S. Department of the Treasury")-Number(a.sourceName==="U.S. Department of the Treasury"):0;
  const futures=kind==="energy"&&conditionIsCurrent(a,kind,now)&&conditionIsCurrent(b,kind,now)?Number(b.id==="brent-futures")-Number(a.id==="brent-futures"):0;
  return current||futures||date||delta||official||ids[kind].indexOf(a.id)-ids[kind].indexOf(b.id);
 })[0]??null;
}
/** Reuse the exact existing official ledger. One-day differences of percent
 * levels are basis points, as in publicMarketObservations. No new provider. */
export function conditionTreasuryRow(series:readonly LedgerSeries[]):PublicMarketObservation|null{
 const item=series.find(s=>s.id==="us10y-fred");
 if(!item||item.points.length<2)return null;
 const last=item.points.at(-1)!,prior=item.points.at(-2)!;
 if(!Number.isFinite(last.close)||!Number.isFinite(prior.close)||!Number.isFinite(last.time)||last.time<=prior.time)return null;
 return {id:item.id,label:"US 10Y Yield · Treasury",symbol:"US10Y",type:"Rates",last:last.close,
  change:(last.close-prior.close)*100,change3d:null,change5d:null,changeUnit:"bp",frequency:"daily",
  asOf:new Date(last.time*1000).toISOString().slice(0,10),sourceName:"U.S. Department of the Treasury",sourceUrl:item.sourceUrl};
}

/** This is a timestamped, delayed quote, not a settlement or live entitlement.
 * Allow a bounded weekend carry of Friday's quote; do not use an equity calendar
 * to assert the futures venue is open/closed. The UI always labels last quote. */
export function brentQuoteWithinWindow(asOf:string,now:Date):boolean{
 const stamp=Date.parse(asOf),age=+now-stamp;
 if(!Number.isFinite(stamp)||age<0)return false;
 if(age<=30*3600000)return true;
 const day=now.getUTCDay(),quotedDay=new Date(stamp).getUTCDay();
 return (day===0||day===6)&&quotedDay===5&&age<=72*3600000;
}
/** Fixed public symbol only; never copy owner records or mutate physical spot.
 * Compare against the provider's prior close for its one-day intraday chart.
 * Missing or conflicting prior-close values leave direction unknown. */
export function conditionBrentFuturesRow(payload:unknown,now:Date):PublicMarketObservation|null{
 const spec=SECONDARY_QUOTE_SPECS.find(s=>s.symbol==="BZ=F")!;
 const q=parseSecondary(spec,payload,now);
 if(q.price===null||!q.asOf)return null;
 const meta=(payload as {chart:{result:{meta:Record<string,unknown>}[]}}).chart.result[0].meta;
 const valid=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>0;
 const p=meta.previousClose,chart=meta.chartPreviousClose;
 const prior=valid(p)&&valid(chart)&&Math.abs(p-chart)>0.000001?null:valid(p)?p:valid(chart)?chart:null;
 const change=prior===null?null:(q.price/prior-1)*100;
 return {id:"brent-futures",label:"Brent front-month futures · BZ=F",symbol:"BZ=F",type:"Energy",
  last:q.price,change:change!==null&&Number.isFinite(change)?change:null,change3d:null,change5d:null,
  changeUnit:"%",frequency:"daily",asOf:q.asOf,sourceName:"Yahoo Finance · delayed quote",
  sourceUrl:"https://finance.yahoo.com/quote/BZ%3DF/",currency:"USD"};
}
