import React, {useEffect, useRef, useState} from 'react';

const paths={
 dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-3.87',
 lab:'M9 3h6 M10 3v7L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-9V3 M8 15h8',
 book:'M4 3h14a2 2 0 0 1 2 2v16H6a3 3 0 0 1 0-6h14 M4 3v15 M8 7h8 M8 11h5',
 report:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 12h8 M8 16h6',
 search:'M21 21l-5-5 M18 10a8 8 0 1 0-16 0 8 8 0 0 0 16 0',
 plus:'M12 5v14 M5 12h14',arrow:'M5 12h14 M13 6l6 6-6 6',check:'M5 12l4 4L19 6',
 clock:'M12 8v4l3 2 M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0',
 close:'M6 6l12 12 M18 6L6 18',logout:'M9 5H4v14h5 M10 12h11 M17 8l4 4-4 4',
 refresh:'M20 7v5h-5 M4 17v-5h5 M6 6a8 8 0 0 1 14 6 M18 18a8 8 0 0 1-14-6',
 print:'M6 9V3h12v6 M6 18H3V9h18v9h-3 M6 14h12v7H6z',
 shield:'M12 3l9 4v6c0 5-9 9-9 9s-9-4-9-9V7z M8 12l3 3 5-6',
 alert:'M12 3L2 21h20z M12 9v5 M12 17v1',
 menu:'M4 6h16 M4 12h16 M4 18h16',
 chevron:'M9 5l7 7-7 7',
 pill:'M10.5 20.5l10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7z M8.5 8.5l7 7',
 doctor:'M6 3v5a4 4 0 0 0 8 0V3 M10 12v3a5 5 0 0 0 10 0v-2 M20 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
 wallet:'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 7V6a2 2 0 0 1 2-2h11 M16 13.5h2',
 upload:'M12 15V3 M7 8l5-5 5 5 M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
 edit:'M4 20h4L18 10l-4-4L4 16z M13 7l4 4',
 user:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21a8 8 0 0 1 16 0',
 cart:'M3 4h2l2.4 11h11l2-8H6.2 M9 20.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2 M18 20.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2', money:'M3 5h18v14H3z M16 12h2 M6 12h1 M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0'
};
export function Icon({name,size=20,...props}){return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name]||paths.lab}/></svg>;}
// Whole rupees show without decimals; amounts with paisa always show two decimals (Rs. 4.50).
export const money=n=>{const v=Number(n||0),d=Number.isInteger(v)?0:2;return (v<0?'−':'')+'Rs. '+Math.abs(v).toLocaleString('en-PK',{minimumFractionDigits:d,maximumFractionDigits:d});};
export const todayISO=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
export function Tabs({tabs,value,onChange,label}){return <div className="tabs" role="tablist" aria-label={label}>{tabs.map(t=>{const [key,text,count]=Array.isArray(t)?t:[t,t];return <button key={key} type="button" role="tab" aria-selected={value===key} className={value===key?'active':''} onClick={()=>onChange(key)}>{text}{count!==undefined&&<span className="count">{count}</span>}</button>;})}</div>;}
export function PageHeader({title,description,children}){return <div className="page-header"><div><h1>{title}</h1>{description&&<p>{description}</p>}</div>{children&&<div className="page-actions">{children}</div>}</div>;}
export const date=value=>value?new Date(value).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'—';
export const stages=['Ordered','Collected','Processing','Review','Verified'];
export const stageLabel={Ordered:'Awaiting collection',Collected:'Sample collected',Processing:'Processing',Review:'Awaiting review',Verified:'Verified'};
export function Badge({status}){return <span className={'status-badge '+status}><span/>{stageLabel[status]||status}</span>;}
export function Empty({title,detail,action,onAction,icon='lab'}){return <div className="empty-state"><div><Icon name={icon} size={27}/></div><h3>{title}</h3><p>{detail}</p>{action&&<button className="secondary" onClick={onAction}>{action}<Icon name="arrow" size={16}/></button>}</div>;}
export function Dialog({title,description,children,onClose,dirty=false,busy=false,wide=false}){
 const ref=useRef(null),[confirm,setConfirm]=useState(false);
 // showModal() focuses the first button (Close). For dialogs whose content is a form, start in the
 // form's first editable field instead so staff can type straight away.
 useEffect(()=>{
  const el=ref.current;el.showModal();
  el.querySelector(':scope > :is(form,.form) :is(input:not([type=hidden]):not([readonly]):not([disabled]),select:not([disabled]),textarea:not([disabled]))')?.focus();
  return()=>el.close();
 },[]);
 const close=()=>{if(busy)return;if(dirty)setConfirm(true);else onClose();};
 return <dialog ref={ref} aria-labelledby="dialog-title" className={'cx-dialog '+(wide?'wide':'')} onCancel={e=>{e.preventDefault();close();}}>
  <div className="dialog-head"><div><h2 id="dialog-title">{title}</h2>{description&&<p>{description}</p>}</div><button className="icon-button" aria-label="Close dialog" disabled={busy} onClick={close}><Icon name="close"/></button></div>
  {confirm?<div className="discard-confirm"><Icon name="alert"/><h3>Discard your unsaved changes?</h3><p>Your entries have not been saved.</p><div className="actions"><button className="secondary" onClick={()=>setConfirm(false)}>Keep editing</button><button className="danger" onClick={onClose}>Discard changes</button></div></div>:children}
 </dialog>;
}

export async function api(path,body,method='POST'){
 // GET when there is no body unless a method is given (DELETE has no body).
 const r=await fetch('/api/'+path,{credentials:'same-origin',...(body!==undefined?{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:method!=='POST'?{method}:{})});
 const contentType=r.headers.get('content-type')||'';let data=null;
 if(contentType.includes('application/json')){try{data=await r.json();}catch{data=null;}}
 else {const text=(await r.text()).trim();if(text&&!text.startsWith('<'))data={message:text.slice(0,240)};}
 if(!r.ok){
  if(r.status===401&&path!=='login'&&path!=='me'&&typeof window!=='undefined')window.dispatchEvent(new Event('careaxis:session-expired'));
  const message=data?.error||data?.message||(contentType.includes('application/json')?'Request failed. Please retry.':`The server returned an unexpected response (HTTP ${r.status}). Please try again.`);
  const err=new Error(message);err.status=r.status;throw err;
 }
 if(data===null)throw new Error('The server returned an unexpected response. Please retry.');
 return data;
}

const plural=(n,word)=>`${n} ${word}${n===1?'':'s'}`;
/** Readable age from the registration fields; older records only have `age` in years. */
export function ageText(p){
 if(!p)return '';
 const y=p.ageYears??p.age??0,m=p.ageMonths||0,d=p.ageDays||0;
 if(y>=2)return plural(y,'year');
 if(y===1)return plural(1,'year')+(m?` ${plural(m,'month')}`:'');
 if(m)return plural(m,'month')+(d&&m<3?` ${plural(d,'day')}`:'');
 return plural(d,'day');
}

// Permission check for the signed-in user, provided by App. The server enforces the same rules;
// screens use this only to hide actions the user cannot take.
export const CanContext=React.createContext(()=>true);
export const useCan=()=>React.useContext(CanContext);
