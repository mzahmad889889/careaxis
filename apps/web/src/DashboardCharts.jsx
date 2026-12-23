import React,{useEffect,useRef,useState} from 'react';
import {api,money,todayISO} from './ui.jsx';
import {ErrorState,Skeleton} from './states.jsx';
import {t} from './i18n.js';

// Overview charts, drawn as plain SVG. Marks use the series colours (validated for colour-blind
// separation on both themes); every value is also in a table for screen readers and on hover/focus.
// Charts are drawn at their real width, so text keeps its size in narrow cards.
function useWidth(){const ref=useRef(null),[w,setW]=useState(600);useEffect(()=>{const el=ref.current;if(!el)return;const ro=new ResizeObserver(([e])=>setW(Math.max(260,Math.round(e.contentRect.width))));ro.observe(el);return()=>ro.disconnect();},[]);return [ref,w];}
/** Which date labels fit: always the last, then every step-th going back. */
const showDate=(i,n,W)=>{const step=Math.max(1,Math.ceil(n*58/W));return (n-1-i)%step===0;};
const PAD={l:48,r:16,t:14,b:26};
const short=d=>{const x=new Date(d+'T00:00:00Z');return x.toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});};
const compact=n=>n>=1e6?(n/1e6).toFixed(n>=1e7?0:1).replace(/\.0$/,'')+'M':n>=1e4?Math.round(n/1e3)+'K':n>=1e3?(n/1e3).toFixed(1).replace(/\.0$/,'')+'K':String(Math.round(n));
/** Clean axis ticks from 0 to a round maximum. */
function ticks(max,whole=false){if(!(max>0))return [0,1];const step=Math.pow(10,Math.floor(Math.log10(max/4))),nice=[1,2,2.5,5,10].map(m=>m*step).filter(s=>!whole||Number.isInteger(s)&&s>=1).find(s=>max/s<=4)||Math.max(1,step*10);const top=Math.ceil(max/nice)*nice;return Array.from({length:Math.round(top/nice)+1},(_,i)=>i*nice);}
const roundTop=(x,y,w,h,r=4)=>h<=0?'':`M${x},${y+h}V${y+Math.min(r,h)}Q${x},${y} ${x+Math.min(r,w/2)},${y}H${x+w-Math.min(r,w/2)}Q${x+w},${y} ${x+w},${y+Math.min(r,h)}V${y+h}Z`;
const roundRight=(x,y,w,h,r=4)=>w<=0?'':`M${x},${y}H${x+w-Math.min(r,w)}Q${x+w},${y} ${x+w},${y+Math.min(r,h/2)}V${y+h-Math.min(r,h/2)}Q${x+w},${y+h} ${x+w-Math.min(r,w)},${y+h}H${x}Z`;

function Table({caption,head,rows}){
 return <table className="sr-only"><caption>{caption}</caption><thead><tr>{head.map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j}>{c}</td>)}</tr>)}</tbody></table>;
}
function Tip({x,W,children}){return <div className="viz-tip" style={{left:`${Math.min(Math.max(x/W*100,12),88)}%`}} role="status">{children}</div>;}

/** Two money series over days: line chart with a crosshair, end labels and a legend. */
function MoneyLines({data,caption}){
 const [at,setAt]=useState(null),ref=useRef(null),H=220,[box,W]=useWidth();
 const series=[['billed',t('Billed'),'var(--series-1)'],['received',t('Received'),'var(--series-2)']];
 const max=Math.max(...data.flatMap(d=>[d.billed,d.received])),ys=ticks(max),top=ys[ys.length-1];
 const span=W-PAD.l-PAD.r-64,gap=span/Math.max(1,data.length-1),x=i=>data.length===1?PAD.l+span/2:PAD.l+i*gap,y=v=>PAD.t+(H-PAD.t-PAD.b)*(1-v/top);
 const move=e=>{const r=ref.current.getBoundingClientRect(),px=(e.clientX-r.left)/r.width*W;setAt(Math.max(0,Math.min(data.length-1,Math.round((px-PAD.l)/gap))));};
 const key=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();setAt(a=>Math.max(0,Math.min(data.length-1,(a??data.length-1)+(e.key==='ArrowRight'?1:-1))));}};
 const last=data[data.length-1],ends=series.map(([k])=>({k,v:last[k],y:y(last[k])})).sort((a,b)=>a.y-b.y);
 if(ends.length===2&&ends[1].y-ends[0].y<14){const mid=(ends[0].y+ends[1].y)/2;ends[0].y=mid-7;ends[1].y=mid+7;}
 return <div className="viz" ref={box}>
  <div className="viz-legend">{series.map(([k,l,c])=><span key={k}><i className="key-line" style={{background:c}}/>{l}</span>)}</div>
  <div className="viz-plot" onPointerLeave={()=>setAt(null)}>
   <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={caption} tabIndex={0} onKeyDown={key} onFocus={()=>setAt(data.length-1)} onBlur={()=>setAt(null)} onPointerMove={move}>
    {ys.map(v=><g key={v}><line x1={PAD.l} x2={W-PAD.r} y1={y(v)} y2={y(v)} className={v?'viz-grid':'viz-base'}/><text x={PAD.l-8} y={y(v)+4} className="viz-tick" textAnchor="end">{compact(v)}</text></g>)}
    {data.map((d,i)=>showDate(i,data.length,W)&&<text key={d.key} x={x(i)} y={H-6} className="viz-tick" textAnchor="middle">{d.tick||d.label}</text>)}
    {series.map(([k,,c])=><g key={k}>
     <path d={'M'+data.map((d,i)=>`${x(i)},${y(d[k])}`).join('L')} fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
     <circle cx={x(data.length-1)} cy={y(last[k])} r="4" fill={c} className="viz-ring"/>
    </g>)}
    {ends.map(e=><text key={e.k} x={x(data.length-1)+8} y={e.y+4} className="viz-label">{compact(e.v)}</text>)}
    {at!==null&&<g><line x1={x(at)} x2={x(at)} y1={PAD.t} y2={H-PAD.b} className="viz-cross"/>{series.map(([k,,c])=><circle key={k} cx={x(at)} cy={y(data[at][k])} r="4" fill={c} className="viz-ring"/>)}</g>}
   </svg>
   {at!==null&&<Tip W={W} x={x(at)}><small>{data[at].label}</small>{series.map(([k,l,c])=><div key={k}><i className="key-line" style={{background:c}}/><strong>{money(data[at][k])}</strong> <span>{l}</span></div>)}</Tip>}
  </div>
  <Table caption={caption} head={[t('Date'),t('Billed'),t('Received')]} rows={data.map(d=>[d.label,money(d.billed),money(d.received)])}/>
 </div>;
}

/** One count per day: columns with a hover tooltip; the busiest day is labelled. */
function DayColumns({data,label,unit,format}){
 const [at,setAt]=useState(null),[box,W]=useWidth(),H=180,max=Math.max(...data.map(d=>d.count)),ys=format?ticks(max):ticks(Math.max(max,4),true),top=ys[ys.length-1],f=format||(v=>v),tick=format?compact:(v=>v);
 const slot=(W-PAD.l-PAD.r)/data.length,bw=Math.min(24,slot-6),y=v=>PAD.t+(H-PAD.t-PAD.b)*(1-v/top);
 const peak=data.reduce((b,d,i)=>d.count>data[b].count?i:b,0);
 return <div className="viz" ref={box}>
  <div className="viz-plot" onPointerLeave={()=>setAt(null)}>
   <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
    {ys.map(v=><g key={v}><line x1={PAD.l} x2={W-PAD.r} y1={y(v)} y2={y(v)} className={v?'viz-grid':'viz-base'}/><text x={PAD.l-8} y={y(v)+4} className="viz-tick" textAnchor="end">{tick(v)}</text></g>)}
    {data.map((d,i)=>{const cx=PAD.l+slot*i+slot/2;return <g key={d.key} className={'viz-hit'+(at===i?' on':'')} tabIndex={0} onPointerEnter={()=>setAt(i)} onFocus={()=>setAt(i)} onBlur={()=>setAt(null)} aria-label={`${d.label}: ${f(d.count)} ${unit}`}>
     <rect x={cx-slot/2} y={PAD.t} width={slot} height={H-PAD.t-PAD.b} fill="transparent"/>
     <path d={roundTop(cx-bw/2,y(d.count),bw,y(0)-y(d.count))} fill="var(--series-1)"/>
     {i===peak&&d.count>0&&<text x={cx} y={y(d.count)-6} className="viz-label" textAnchor="middle">{format?compact(d.count):d.count}</text>}
     {showDate(i,data.length,W)&&<text x={cx} y={H-6} className="viz-tick" textAnchor="middle">{d.tick||d.label}</text>}
    </g>;})}
   </svg>
   {at!==null&&<Tip W={W} x={PAD.l+slot*at+slot/2}><small>{data[at].label}</small><div><strong>{f(data[at].count)}</strong> <span>{unit}</span></div></Tip>}
  </div>
  <Table caption={label} head={[t('Date'),unit]} rows={data.map(d=>[d.label,f(d.count)])}/>
 </div>;
}

/** Horizontal bars, one series, value at each bar's tip. */
function Bars({rows,label,format=v=>v}){
 const [box,W]=useWidth();
 const list=[...rows].sort((a,b)=>b.value-a.value),max=Math.max(...list.map(r=>r.value),1),[at,setAt]=useState(null);
 const L=Math.min(150,Math.round(W*0.34)),R=86,bh=18,gap=12,H=list.length*(bh+gap)+4,w=v=>(W-L-R)*v/max;
 return <div className="viz" ref={box}>
  <div className="viz-plot" onPointerLeave={()=>setAt(null)}>
   <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
    <line x1={L} x2={L} y1={0} y2={H} className="viz-base"/>
    {list.map((r,i)=>{const yy=2+i*(bh+gap);return <g key={r.label} className={'viz-hit'+(at===i?' on':'')} tabIndex={0} onPointerEnter={()=>setAt(i)} onFocus={()=>setAt(i)} onBlur={()=>setAt(null)} aria-label={`${r.label}: ${format(r.value)}`}>
     <rect x={0} y={yy-gap/2} width={W} height={bh+gap} fill="transparent"/>
     <text x={L-10} y={yy+bh/2+4} className="viz-cat" textAnchor="end">{r.label.length>Math.floor(L/7)?r.label.slice(0,Math.floor(L/7)-1)+'…':r.label}</text>
     <path d={roundRight(L,yy,Math.max(w(r.value),r.value>0?2:0),bh)} fill="var(--series-1)"/>
     <text x={L+w(r.value)+8} y={yy+bh/2+4} className="viz-label">{format(r.value)}</text>
    </g>;})}
   </svg>
   {at!==null&&<Tip W={W} x={L+w(list[at].value)}><small>{list[at].label}</small><div><strong>{format(list[at].value)}</strong>{list[at].sub&&<span> {list[at].sub}</span>}</div></Tip>}
  </div>
  <Table caption={label} head={[t('Name'),t('Value')]} rows={list.map(r=>[r.label,format(r.value)])}/>
 </div>;
}

/** Parts of a whole as a ring, with the total in the middle and every part named, counted and in percent beside it. */
function Pie({rows,label,total,format=v=>v,empty}){
 const [at,setAt]=useState(null),sum=rows.reduce((n,r)=>n+r.value,0),R=92,r=58,C=95;
 const point=(rad,a)=>`${C+rad*Math.sin(a)},${C-rad*Math.cos(a)}`;
 let from=0;
 const parts=rows.map((x,i)=>{const a=from,b=from+(sum?x.value/sum:0)*2*Math.PI;from=b;return {...x,i,a,b,color:`var(--series-${i+1})`,share:sum?x.value/sum*100:0};});
 const arc=({a,b})=>{if(b-a>=2*Math.PI-1e-6){const m=a+Math.PI;return `M${point(R,a)}A${R},${R} 0 1 1 ${point(R,m)}A${R},${R} 0 1 1 ${point(R,a)}ZM${point(r,a)}A${r},${r} 0 1 0 ${point(r,m)}A${r},${r} 0 1 0 ${point(r,a)}Z`;}
  const big=b-a>Math.PI?1:0;return `M${point(R,a)}A${R},${R} 0 ${big} 1 ${point(R,b)}L${point(r,b)}A${r},${r} 0 ${big} 0 ${point(r,a)}Z`;};
 const percent=x=>x.value>0&&x.share<1?'<1%':x.share>99&&x.value<sum?'>99%':Math.round(x.share)+'%';
 return <div className="viz viz-pie">
  <div className="viz-plot" onPointerLeave={()=>setAt(null)}>
   <svg viewBox="0 0 190 190" role="group" aria-label={label}>
    {!sum&&<circle cx={C} cy={C} r={(R+r)/2} fill="none" stroke="var(--border)" strokeWidth={R-r}/>}
    {parts.filter(x=>x.value>0).map(x=><g key={x.label} className={'viz-hit'+(at===x.i?' on':'')} role="img" tabIndex={0} aria-label={`${x.label}: ${format(x.value)}, ${percent(x)}`} onPointerEnter={()=>setAt(x.i)} onFocus={()=>setAt(x.i)} onBlur={()=>setAt(null)}><path d={arc(x)} fill={x.color}/></g>)}
    <text x={C} y={C-2} className="viz-hole" textAnchor="middle">{total(at===null?sum:parts[at].value)}</text><text x={C} y={C+16} className="viz-tick" textAnchor="middle">{at===null?t('Total'):percent(parts[at])}</text>
   </svg>
  </div>
  {sum?<ul>{parts.map(x=><li key={x.label} className={at===x.i?'on':''} onPointerEnter={()=>setAt(x.value>0?x.i:null)} onPointerLeave={()=>setAt(null)}><i style={{background:x.color}}/><span>{x.label}</span><strong>{format(x.value)}</strong><small>{percent(x)}</small></li>)}</ul>:<p className="table-empty">{empty}</p>}
 </div>;
}

/** Bucket labels: a day (8 Dec), a week (1 Dec–7 Dec) or a month (Dec 2026). */
const labelOf=(b,unit)=>unit==='day'?short(b.from):unit==='week'?(b.from===b.to?short(b.from):`${short(b.from)}–${short(b.to)}`):new Date(b.from+'T00:00:00Z').toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'UTC'});
const shift=(iso,days)=>new Date(Date.parse(iso+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
/** Buckets for a range, matching GET /api/dashboard. */
export function bucketsFor(from,to){
 const DAY=86400000,a=Date.parse(from+'T00:00:00Z'),b=Date.parse(to+'T00:00:00Z'),span=(b-a)/DAY+1,unit=span<=31?'day':span<=186?'week':'month',out=[];
 for(let start=a;start<=b;){const s0=new Date(start),end=unit==='day'?start:unit==='week'?start+6*DAY:Date.UTC(s0.getUTCFullYear(),s0.getUTCMonth()+1,1)-DAY,last=Math.min(end,b);
  out.push({key:new Date(start).toISOString().slice(0,10),from:new Date(start).toISOString().slice(0,10),to:new Date(last).toISOString().slice(0,10)});start=last+DAY;}
 return {unit,buckets:out};
}
export const rangeText=(from,to)=>from===to?short(from)+' '+to.slice(0,4):`${short(from)}${from.slice(0,4)===to.slice(0,4)?'':' '+from.slice(0,4)} – ${short(to)} ${to.slice(0,4)}`;

/** Accounting summary charts for its own date range: money over time, income by source, payments and expenses. */
export function AccountingCharts({data}){
 const {unit,buckets}=bucketsFor(data.from,data.to);
 const sum=buckets.map(()=>({billed:0,received:0,expenses:0}));
 for(const d of data.daily){const i=buckets.findIndex(b=>d.date>=b.from&&d.date<=b.to);if(i>=0){sum[i].billed+=d.income;sum[i].received+=d.received;sum[i].expenses+=d.expenses;}}
 const rows=buckets.map((b,i)=>({key:b.key,label:labelOf(b,unit),tick:unit==='week'?short(b.from):unit==='month'?labelOf(b,unit).slice(0,3):short(b.from),billed:Math.round(sum[i].billed*100)/100,received:Math.round(sum[i].received*100)/100,count:Math.round(sum[i].expenses*100)/100}));
 const span=rangeText(data.from,data.to),per=unit==='day'?t('by day'):unit==='week'?t('by week'):t('by month');
 const sources=[['Lab',data.income.lab],['Pharmacy',data.income.pharmacy],['Doctor fees',data.income.doctor||0],['Dental',data.income.dental||0],['Other charges',data.income.services||0]].map(([l,v])=>({label:t(l),value:v}));
 const methods=Object.entries(data.received.byMethod).map(([k,v])=>({label:t(k),value:v})),cats=Object.entries(data.expenses.byCategory).map(([k,v])=>({label:t(k),value:v}));
 return <div className="viz-grid-cards">
  <section className="card pad viz-card wide" aria-labelledby="acct-money"><h2 id="acct-money" className="card-title">{t('Billed and received')}</h2><p className="muted">{span} · {per} · {t('after discounts')}</p><MoneyLines data={rows} caption={t('Billed and received')+', '+span}/></section>
  <section className="card pad viz-card" aria-labelledby="acct-src"><h2 id="acct-src" className="card-title">{t('Income by source')}</h2><p className="muted">{span}</p>{sources.some(x=>x.value>0)?<Bars rows={sources} label={t('Income by source')+', '+span} format={money}/>:<p className="table-empty">{t('No income in this range.')}</p>}</section>
  <section className="card pad viz-card" aria-labelledby="acct-exp"><h2 id="acct-exp" className="card-title">{t('Expenses')}</h2><p className="muted">{span} · {per}</p>{data.expenses.total>0?<DayColumns data={rows} label={t('Expenses')+', '+span} unit={t('Expenses')} format={money}/>:<p className="table-empty">{t('No expenses in this range.')}</p>}</section>
  <section className="card pad viz-card" aria-labelledby="acct-method"><h2 id="acct-method" className="card-title">{t('Received by method')}</h2><p className="muted">{span}</p>{methods.length?<Bars rows={methods} label={t('Received by method')+', '+span} format={money}/>:<p className="table-empty">{t('No payments in this range.')}</p>}</section>
  <section className="card pad viz-card" aria-labelledby="acct-cat"><h2 id="acct-cat" className="card-title">{t('Expenses by category')}</h2><p className="muted">{span}</p>{cats.length?<Bars rows={cats} label={t('Expenses by category')+', '+span} format={money}/>:<p className="table-empty">{t('No expenses in this range.')}</p>}</section>
 </div>;
}
const PRESETS=[['7','Last 7 days'],['14','Last 14 days'],['30','Last 30 days'],['90','Last 90 days'],['month','This month'],['custom','Custom']];
const rangeOf=(preset,custom)=>{const today=todayISO();if(preset==='month')return {from:today.slice(0,8)+'01',to:today};if(preset==='custom')return custom;return {from:shift(today,1-Number(preset)),to:today};};
const PREF='careaxis:overview-range';
const STAGE={Ordered:'Awaiting collection',Collected:'Sample collected',Processing:'Processing',Review:'Awaiting review',Verified:'Verified'};

export default function DashboardCharts({refreshKey}){
 // The chosen range is remembered in this browser only.
 const [preset,setPreset]=useState(()=>{try{const v=localStorage.getItem(PREF);return PRESETS.some(([k])=>k===v)&&v!=='custom'?v:'14';}catch{return '14';}});
 const [custom,setCustom]=useState(()=>rangeOf('14'));
 const [d,setD]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[tries,setTries]=useState(0);
 const {from,to}=rangeOf(preset,custom),valid=!!from&&!!to&&from<=to&&(Date.parse(to)-Date.parse(from))/86400000<366;
 const choose=p=>{if(p==='custom')setCustom(rangeOf(preset,custom));setPreset(p);try{localStorage.setItem(PREF,p);}catch{/* not saved */}};
 useEffect(()=>{if(!valid)return;let alive=true;setLoading(true);api(`dashboard?tzOffset=${new Date().getTimezoneOffset()}&from=${from}&to=${to}`).then(x=>{if(alive){setD(x);setError('');}}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[refreshKey,from,to,valid,tries]);
 const filter=<div className="toolbar card range-bar viz-filter"><div className="segmented scroll" role="group" aria-label={t('Chart date range')}>{PRESETS.map(([k,l])=><button key={k} type="button" aria-pressed={preset===k} className={preset===k?'active':''} onClick={()=>choose(k)}>{t(l)}</button>)}</div>
  {preset==='custom'&&<div className="range-inputs"><label>{t('From')}<input type="date" value={custom.from} max={custom.to||todayISO()} onChange={e=>setCustom(c=>({...c,from:e.target.value}))}/></label><label>{t('To')}<input type="date" value={custom.to} min={custom.from} max={todayISO()} onChange={e=>setCustom(c=>({...c,to:e.target.value}))}/></label></div>}
  {!valid&&<span className="field-error" role="alert">{t('Choose a range of up to one year, with the start before the end.')}</span>}</div>;
 if(error)return <>{filter}<section className="card"><ErrorState title={t('The charts could not be loaded')} error={error} busy={loading} onRetry={()=>setTries(n=>n+1)}/></section></>;
 if(!d)return <>{filter}<Skeleton kind="cards"/></>;
 const unit=d.range.unit,labels=d.buckets.map(b=>labelOf(b,unit)),withLabels=rows=>rows.map((r,i)=>({...r,label:labels[i],tick:unit==='week'?short(d.buckets[i].from):unit==='month'?labels[i].slice(0,3):labels[i]}));
 const span=d.range.from===d.range.to?short(d.range.from):`${short(d.range.from)}${d.range.from.slice(0,4)===d.range.to.slice(0,4)?'':' '+d.range.from.slice(0,4)} – ${short(d.range.to)} ${d.range.to.slice(0,4)}`;
 const per=unit==='day'?t('by day'):unit==='week'?t('by week'):t('by month');
 const cards=[];
 if(d.money)cards.push(<section key="money" className="card pad viz-card wide"><h2 className="card-title">{t('Billed and received')}</h2><p className="muted">{span} · {per} · {t('after discounts')}</p><MoneyLines data={withLabels(d.money)} caption={t('Billed and received')+', '+span}/></section>);
 if(d.incomeBySource)cards.push(<section key="src" className="card pad viz-card"><h2 className="card-title">{t('Income by source')}</h2><p className="muted">{span}</p><Pie label={t('Income by source')+', '+span} rows={d.incomeBySource.map(r=>({label:t(r.source),value:r.amount}))} format={money} total={compact} empty={t('No income in this range.')}/></section>);
 if(d.registrations)cards.push(<section key="reg" className="card pad viz-card"><h2 className="card-title">{t('Patients registered')}</h2><p className="muted">{span} · {per}</p><DayColumns data={withLabels(d.registrations)} label={t('Patients registered')+', '+span} unit={t('patients')}/></section>);
 if(d.orderStages)cards.push(<section key="stage" className="card pad viz-card"><h2 className="card-title">{t('Lab orders by stage')}</h2><p className="muted">{t('Orders created')} {span}</p><Pie label={t('Lab orders by stage')} rows={d.orderStages.map(r=>({label:t(STAGE[r.stage]),value:r.count}))} total={compact} empty={t('No lab orders in this range.')}/></section>);
 if(d.topMedicines)cards.push(<section key="med" className="card pad viz-card"><h2 className="card-title">{t('Top medicines sold')}</h2><p className="muted">{span} · {t('by units')}</p>{d.topMedicines.length?<Bars label={t('Top medicines sold')+', '+span} rows={d.topMedicines.map(r=>({label:r.name,value:r.quantity,sub:money(r.amount)}))} format={v=>t('{n} units',{n:v})}/>:<p className="table-empty">{t('No medicines sold in this range.')}</p>}</section>);
 return cards.length?<>{filter}<div className={'viz-grid-cards'+(loading||!valid?' viz-loading':'')}>{cards}</div></>:null;
}
