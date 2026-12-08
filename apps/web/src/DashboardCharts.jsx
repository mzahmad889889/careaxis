import React,{useEffect,useRef,useState} from 'react';
import {api,money} from './ui.jsx';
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
function MoneyLines({data}){
 const [at,setAt]=useState(null),ref=useRef(null),H=220,[box,W]=useWidth();
 const series=[['billed',t('Billed'),'var(--series-1)'],['received',t('Received'),'var(--series-2)']];
 const max=Math.max(...data.flatMap(d=>[d.billed,d.received])),ys=ticks(max),top=ys[ys.length-1];
 const x=i=>PAD.l+i*(W-PAD.l-PAD.r-64)/(data.length-1),y=v=>PAD.t+(H-PAD.t-PAD.b)*(1-v/top);
 const move=e=>{const r=ref.current.getBoundingClientRect(),px=(e.clientX-r.left)/r.width*W;setAt(Math.max(0,Math.min(data.length-1,Math.round((px-PAD.l)/((W-PAD.l-PAD.r-64)/(data.length-1))))));};
 const key=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();setAt(a=>Math.max(0,Math.min(data.length-1,(a??data.length-1)+(e.key==='ArrowRight'?1:-1))));}};
 const last=data[data.length-1],ends=series.map(([k])=>({k,v:last[k],y:y(last[k])})).sort((a,b)=>a.y-b.y);
 if(ends.length===2&&ends[1].y-ends[0].y<14){const mid=(ends[0].y+ends[1].y)/2;ends[0].y=mid-7;ends[1].y=mid+7;}
 return <div className="viz" ref={box}>
  <div className="viz-legend">{series.map(([k,l,c])=><span key={k}><i className="key-line" style={{background:c}}/>{l}</span>)}</div>
  <div className="viz-plot" onPointerLeave={()=>setAt(null)}>
   <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('Billed and received, last 14 days')} tabIndex={0} onKeyDown={key} onFocus={()=>setAt(data.length-1)} onBlur={()=>setAt(null)} onPointerMove={move}>
    {ys.map(v=><g key={v}><line x1={PAD.l} x2={W-PAD.r} y1={y(v)} y2={y(v)} className={v?'viz-grid':'viz-base'}/><text x={PAD.l-8} y={y(v)+4} className="viz-tick" textAnchor="end">{compact(v)}</text></g>)}
    {data.map((d,i)=>showDate(i,data.length,W)&&<text key={d.day} x={x(i)} y={H-6} className="viz-tick" textAnchor="middle">{short(d.day)}</text>)}
    {series.map(([k,,c])=><g key={k}>
     <path d={'M'+data.map((d,i)=>`${x(i)},${y(d[k])}`).join('L')} fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
     <circle cx={x(data.length-1)} cy={y(last[k])} r="4" fill={c} className="viz-ring"/>
    </g>)}
    {ends.map(e=><text key={e.k} x={x(data.length-1)+8} y={e.y+4} className="viz-label">{compact(e.v)}</text>)}
    {at!==null&&<g><line x1={x(at)} x2={x(at)} y1={PAD.t} y2={H-PAD.b} className="viz-cross"/>{series.map(([k,,c])=><circle key={k} cx={x(at)} cy={y(data[at][k])} r="4" fill={c} className="viz-ring"/>)}</g>}
   </svg>
   {at!==null&&<Tip W={W} x={x(at)}><small>{short(data[at].day)}</small>{series.map(([k,l,c])=><div key={k}><i className="key-line" style={{background:c}}/><strong>{money(data[at][k])}</strong> <span>{l}</span></div>)}</Tip>}
  </div>
  <Table caption={t('Billed and received, last 14 days')} head={[t('Date'),t('Billed'),t('Received')]} rows={data.map(d=>[short(d.day),money(d.billed),money(d.received)])}/>
 </div>;
}

/** One count per day: columns with a hover tooltip; the busiest day is labelled. */
function DayColumns({data,label,unit}){
 const [at,setAt]=useState(null),[box,W]=useWidth(),H=180,max=Math.max(...data.map(d=>d.count)),ys=ticks(Math.max(max,4),true),top=ys[ys.length-1];
 const slot=(W-PAD.l-PAD.r)/data.length,bw=Math.min(24,slot-6),y=v=>PAD.t+(H-PAD.t-PAD.b)*(1-v/top);
 const peak=data.reduce((b,d,i)=>d.count>data[b].count?i:b,0);
 return <div className="viz" ref={box}>
  <div className="viz-plot" onPointerLeave={()=>setAt(null)}>
   <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
    {ys.map(v=><g key={v}><line x1={PAD.l} x2={W-PAD.r} y1={y(v)} y2={y(v)} className={v?'viz-grid':'viz-base'}/><text x={PAD.l-8} y={y(v)+4} className="viz-tick" textAnchor="end">{v}</text></g>)}
    {data.map((d,i)=>{const cx=PAD.l+slot*i+slot/2;return <g key={d.day} className={'viz-hit'+(at===i?' on':'')} tabIndex={0} onPointerEnter={()=>setAt(i)} onFocus={()=>setAt(i)} onBlur={()=>setAt(null)} aria-label={`${short(d.day)}: ${d.count} ${unit}`}>
     <rect x={cx-slot/2} y={PAD.t} width={slot} height={H-PAD.t-PAD.b} fill="transparent"/>
     <path d={roundTop(cx-bw/2,y(d.count),bw,y(0)-y(d.count))} fill="var(--series-1)"/>
     {i===peak&&d.count>0&&<text x={cx} y={y(d.count)-6} className="viz-label" textAnchor="middle">{d.count}</text>}
     {showDate(i,data.length,W)&&<text x={cx} y={H-6} className="viz-tick" textAnchor="middle">{short(d.day)}</text>}
    </g>;})}
   </svg>
   {at!==null&&<Tip W={W} x={PAD.l+slot*at+slot/2}><small>{short(data[at].day)}</small><div><strong>{data[at].count}</strong> <span>{unit}</span></div></Tip>}
  </div>
  <Table caption={label} head={[t('Date'),unit]} rows={data.map(d=>[short(d.day),d.count])}/>
 </div>;
}

/** Horizontal bars, one series, value at each bar's tip. */
function Bars({rows,label,format=v=>v,sorted=true}){
 const [box,W]=useWidth();
 const list=sorted?[...rows].sort((a,b)=>b.value-a.value):rows,max=Math.max(...list.map(r=>r.value),1),[at,setAt]=useState(null);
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

const STAGE={Ordered:'Awaiting collection',Collected:'Sample collected',Processing:'Processing',Review:'Awaiting review',Verified:'Verified'};

export default function DashboardCharts({refreshKey}){
 const [d,setD]=useState(null),[error,setError]=useState('');
 useEffect(()=>{let alive=true;api(`dashboard?tzOffset=${new Date().getTimezoneOffset()}`).then(x=>{if(alive){setD(x);setError('');}}).catch(e=>{if(alive)setError(e.message);});return()=>{alive=false;};},[refreshKey]);
 if(error)return <div className="error" role="alert">{error}</div>;
 if(!d)return null;
 const cards=[];
 if(d.money)cards.push(<section key="money" className="card pad viz-card wide"><h2 className="card-title">{t('Billed and received')}</h2><p className="muted">{t('Last 14 days, after discounts')}</p><MoneyLines data={d.money}/></section>);
 if(d.incomeBySource)cards.push(<section key="src" className="card pad viz-card"><h2 className="card-title">{t('Income by source')}</h2><p className="muted">{t('This month')}</p>{d.incomeBySource.some(r=>r.amount>0)?<Bars label={t('Income by source, this month')} rows={d.incomeBySource.map(r=>({label:t(r.source),value:r.amount}))} format={money}/>:<p className="table-empty">{t('No income yet this month.')}</p>}</section>);
 if(d.registrations)cards.push(<section key="reg" className="card pad viz-card"><h2 className="card-title">{t('Patients registered')}</h2><p className="muted">{t('Last 14 days')}</p><DayColumns data={d.registrations} label={t('Patients registered, last 14 days')} unit={t('patients')}/></section>);
 if(d.orderStages)cards.push(<section key="stage" className="card pad viz-card"><h2 className="card-title">{t('Lab orders by stage')}</h2><p className="muted">{t('All open and finished orders')}</p>{d.orderStages.some(r=>r.count>0)?<Bars sorted={false} label={t('Lab orders by stage')} rows={d.orderStages.map(r=>({label:t(STAGE[r.stage]),value:r.count}))}/>:<p className="table-empty">{t('No lab orders yet.')}</p>}</section>);
 if(d.topMedicines)cards.push(<section key="med" className="card pad viz-card"><h2 className="card-title">{t('Top medicines sold')}</h2><p className="muted">{t('This month, by units')}</p>{d.topMedicines.length?<Bars label={t('Top medicines sold this month')} rows={d.topMedicines.map(r=>({label:r.name,value:r.quantity,sub:money(r.amount)}))} format={v=>t('{n} units',{n:v})}/>:<p className="table-empty">{t('No medicines sold yet this month.')}</p>}</section>);
 return cards.length?<div className="viz-grid-cards">{cards}</div>:null;
}
