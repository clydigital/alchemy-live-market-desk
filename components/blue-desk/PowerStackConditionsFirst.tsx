import "server-only";

type Obj = Record<string,unknown>;
const obj=(v:unknown):Obj=>v&&typeof v==="object"&&!Array.isArray(v)?v as Obj:{};
const arr=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const str=(v:unknown,fallback="Unavailable")=>typeof v==="string"&&v.trim()?v:fallback;
const num=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:null;
const fmt=(v:unknown,d=2)=>{const n=num(v);return n===null?"—":n.toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d})};
const px=(v:unknown,c:unknown)=>{const n=num(v);return n===null?"—":`${str(c,"")} ${fmt(n,Math.abs(n)<10?3:2)}`};
const signed=(v:unknown,suffix="%")=>{const n=num(v);return n===null?"—":`${n>0?"+":""}${fmt(n)}${suffix}`};
const link=(v:unknown)=>typeof v==="string"&&/^https:\/\//i.test(v)?v:undefined;
const tone=(v:unknown)=>{const n=num(v);return n===null?"#64748b":n>0?"#16704a":n<0?"#b33a39":"#475569"};
const cellStyle={padding:"8px 10px",borderBottom:"1px solid #e5e7eb",textAlign:"left" as const,whiteSpace:"nowrap" as const,fontVariantNumeric:"tabular-nums"};
const scroll={overflowX:"auto" as const};
const tableStyle={borderCollapse:"collapse" as const,width:"100%",fontSize:"0.86rem"};
const detailStyle={border:"1px solid #e5e7eb",borderRadius:12,background:"#fff",padding:14,margin:"10px 0"};
const softStyle={background:"#f8fafc",borderRadius:8,padding:12,marginTop:10};
const validTicker=(v:string)=>/^[A-Z0-9][A-Z0-9.\-]{0,17}$/.test(v);

/** Private source-dated review, not canonical market tape or order eligibility. */
export default function PowerStackConditionsFirst({edition,error}:{edition:unknown;error:boolean}){
 const ed=obj(edition),p=obj(ed.payload),review=obj(p.watchlistReview),monitor=obj(review.monitoringInstructions),observations=obj(monitor.rows),research=obj(review.rows),plans=obj(obj(review.mondayPlan).rows);
 const rows=Object.entries(observations).filter(([t])=>validTicker(t)).slice(0,250).map(([ticker,v])=>({ticker,obs:obj(v),r:obj(research[ticker]),plan:obj(plans[ticker])})).sort((a,b)=>(num(a.plan.rank)??999)-(num(b.plan.rank)??999)||a.ticker.localeCompare(b.ticker));
 if(error||!rows.length)return <section aria-label="Private conditions-first review" style={detailStyle}><h2>Conditions-first research</h2><p>{error?"Private dated research could not be read.":"No dated conditions-first research edition is available."} Live market observations remain separate below.</p></section>;
 const markets=Object.entries(obj(monitor.benchmarks)).filter(([t])=>validTicker(t));
 const divergences=arr(monitor.divergences).map(obj),analysts=arr(monitor.analysts).map(obj);
 const reportDate=str(monitor.baselineSession,str(review.asOf));
 return <section data-power-stack-conditions="private-dated-review" aria-label="Conditions-first research" style={{...detailStyle,padding:18,color:"#1e293b"}}>
  <header><p style={{fontSize:"0.75rem",fontWeight:700,letterSpacing:1,color:"#64748b"}}>OWNER RESEARCH · SOURCE-DATED SNAPSHOT</p><h2 style={{margin:"4px 0"}}>Market conditions before conclusions</h2><p>Observed session: <strong>{reportDate}</strong> · Edition: {str(ed.edition_as_of)} · {rows.length} reviewed names. Not a live quote. The live Bluebelly feed remains separate. No mandatory EMA or framework pass; opinions and valuation references do not hide any stock.</p></header>
  <h3>Market reference levels</h3>
  <div style={scroll}><table style={tableStyle}><thead><tr>{["Instrument","Dated close","1D","3D","5D","Lower / reference levels","Upper / next reference"].map(x=><th key={x} style={cellStyle}>{x}</th>)}</tr></thead><tbody>{markets.map(([ticker,v])=>{const b=obj(v),r=obj(b.returns);return <tr key={ticker}><th style={cellStyle}>{ticker}</th><td style={cellStyle}>{fmt(b.price)}</td>{["d1","d3","d5"].map(k=><td key={k} style={{...cellStyle,color:tone(r[k])}}>{signed(r[k])}</td>)}<td style={cellStyle}>{arr(b.support).map(n=>fmt(n)).join(" / ")||"—"}</td><td style={cellStyle}>{arr(b.confirm).map(n=>fmt(n)).join(" / ")||"—"}</td></tr>})}</tbody></table></div>
  <h3>Relative performance · percentage points</h3>
  <p>Matched price-return differences, not capital flows. Positive means the first instrument outperformed the second.</p>
  <div style={scroll}><table style={tableStyle}><thead><tr>{["Pair","1D","3D","5D"].map(x=><th key={x} style={cellStyle}>{x}</th>)}</tr></thead><tbody>{divergences.map((v,i)=><tr key={i}><th style={cellStyle}>{str(v.pair)}</th>{[0,1,2].map(k=><td key={k} style={{...cellStyle,color:tone(arr(v.spreadPP)[k])}}>{signed(arr(v.spreadPP)[k]," pp")}</td>)}</tr>)}</tbody></table></div>
  <h3>Stock conditions · all reviewed names</h3>
  <p>Each row retains price, return, relative performance, EMA boundaries and valuation; expand any name. Ranking is only the earlier analyst preference, not an eligibility filter.</p>
  {rows.map(({ticker,obs,r,plan})=>{const raw=obj(r.raw),m=obj(r.model),rets=obj(obs.returns),bands=arr(obs.observedLevels??obs.levels).map(obj),rel=obj(obs.relativeSpreadPP),currency=obs.currency;return <details key={ticker} style={detailStyle} open={(num(plan.rank)??999)<=3?true:undefined}>
   <summary style={{cursor:"pointer",fontWeight:600}}>{ticker} · {px(obs.price,currency)} · 1D <span style={{color:tone(rets.d1)}}>{signed(rets.d1)}</span> / 5D <span style={{color:tone(rets.d5)}}>{signed(rets.d5)}</span></summary>
   <p style={{fontSize:"0.8rem",color:"#64748b"}}>Price session {str(obs.asOf)} · {str(raw.techStatus,"Technical coverage unavailable")} · {link(raw.priceSource)?<a href={link(raw.priceSource)} target="_blank" rel="noreferrer">Price source</a>:null}</p>
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(115px,1fr))",gap:8}}>{["d1","d3","d5"].map(k=><div key={k} style={softStyle}><small>{k.slice(1)}D change</small><br/><strong style={{color:tone(rets[k])}}>{signed(rets[k])}</strong></div>)}</div>
   <h4>EMA / SD observations</h4>{bands.length?<div style={scroll}><table style={tableStyle}><thead><tr>{["Band","As of","Period close","Lower","EMA","Upper","State","Previous","Last exit"].map(x=><th key={x} style={cellStyle}>{x}</th>)}</tr></thead><tbody>{bands.map((b,i)=>{const e=obj(b.lastExit);return <tr key={i}><th style={cellStyle}>{str(b.frame)}{num(b.period)??""}</th><td style={cellStyle}>{str(b.asOf)}</td><td style={cellStyle}>{fmt(b.close)}</td><td style={cellStyle}>{fmt(b.lower)}</td><td style={cellStyle}>{fmt(b.ema)}</td><td style={cellStyle}>{fmt(b.upper)}</td><td style={cellStyle}>{str(b.state)}</td><td style={cellStyle}>{str(b.priorState,"—")}</td><td style={cellStyle}>{str(e.direction,"—")}{typeof e.asOf==="string"?` · ${e.asOf}`:""}</td></tr>})}</tbody></table></div>:<p>{raw.techStatus==="VALUATION_ONLY_REAL_ESTATE"?"Property research is valuation-only.":"Verified EMA history unavailable; no inferred signal."}</p>}
   {Object.keys(rel).length?<><h4>Relative returns vs benchmark</h4><div style={scroll}><table style={tableStyle}><thead><tr>{["Benchmark","1D","3D","5D"].map(x=><th key={x} style={cellStyle}>{x}</th>)}</tr></thead><tbody>{Object.entries(rel).map(([k,v])=><tr key={k}><th style={cellStyle}>{k}</th>{[0,1,2].map(i=><td key={i} style={{...cellStyle,color:tone(arr(v)[i])}}>{signed(arr(v)[i]," pp")}</td>)}</tr>)}</tbody></table></div></>:null}
   <h4>Valuation observations and subjective scenarios</h4><p>Trailing P/E {num(raw.ttm)===null?"—":fmt(raw.ttm)+"x"} · Forward P/E {num(raw.fwd)===null?"—":fmt(raw.fwd)+"x"}{num(raw.pffo)===null?"":` · P/FFO ${fmt(raw.pffo)}x`} {link(raw.ratioSource)?<a href={link(raw.ratioSource)} target="_blank" rel="noreferrer">Ratio source</a>:null}</p>
   {num(m.base)!==null?<><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(115px,1fr))",gap:8}}>{[["Bear","bear","bearReturn"],["Base","base","baseReturn"],["Bull","bull","bullReturn"]].map(([label,k,rr])=><div key={k} style={softStyle}><small>{label}</small><br/><strong>{px(m[k],currency)}</strong><br/><span style={{color:tone(m[rr])}}>{signed(m[rr])}</span></div>)}</div><p>{str(m.basis)} Research reference: {px(obs.valuationCeiling,currency)}. These are subjective future values, not mandatory entry prices or verified consensus targets.</p></>:<p>Subjective valuation model unavailable; research gap retained.</p>}
   <aside style={softStyle}><strong>Analyst interpretation · optional</strong><p>{str(obs.analystInterpretation,"No interpretation recorded.")}</p><small>{str(obs.stance,"Research only")} · Not a trade order or compulsory test.</small></aside>
  </details>})}
  <h3>Other analyst levels and views</h3>
  <p>Attributed observations and source dates; price levels without an exact source are unavailable, not inferred.</p>
  {analysts.map((a,i)=><div key={i} style={detailStyle}><strong>{str(a.source)} · {str(a.asset)}</strong><p>{str(a.date)}{typeof a.timecode==="string"?` · ${a.timecode}`:""} · {str(a.status)}</p>{a.level!=null?<p>Level: {Array.isArray(a.level)?a.level.map(n=>fmt(n)).join(" / "):fmt(a.level)}</p>:<p>Numeric level not recovered.</p>}<p>{str(a.view)}</p>{link(a.video)?<a href={link(a.video)} target="_blank" rel="noreferrer">Original video</a>:null}</div>)}
  <small>Completed D/W/M candles retain their own dates. Missing observations stay missing. No investment decisions require alignment between these measurements.</small>
 </section>
}
