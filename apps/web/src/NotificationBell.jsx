import React,{useCallback,useEffect,useRef,useState} from 'react';
import {api,Icon,date} from './ui.jsx';
import {t,plural} from './i18n.js';

const POLL_MS=60_000;

// Notifications are stored as a type and parameters, so the text follows the chosen language.
export function notificationText(n){
 const p=n.params||{};
 switch(n.type){
  case 'patient.assigned':return t('{patientName} ({mrn}) was assigned to you.',p);
  case 'results.review':return t('Results for {patientName} ({orderNumber}) are ready for your review.',p);
  case 'results.verified':return t('Results for {patientName} ({orderNumber}) were verified.',p);
  case 'suggestion.tests':return plural(p.count,'{doctorName} suggested {n} test for {patientName}.','{doctorName} suggested {n} tests for {patientName}.',p);
  case 'suggestion.medicines':return plural(p.count,'{doctorName} suggested {n} medicine for {patientName}.','{doctorName} suggested {n} medicines for {patientName}.',p);
  case 'stock.low':return t('{medicine} is at its reorder level: {stock} left.',p);
  default:return t('New notification');
 }
}

export default function NotificationBell({onOpen}){
 const [data,setData]=useState({unread:0,items:[]}),[open,setOpen]=useState(false),[error,setError]=useState('');
 const ref=useRef(null);
 const load=useCallback(()=>api('notifications').then(d=>{setData(d);setError('');}).catch(e=>setError(e.message)),[]);
 useEffect(()=>{
  load();
  const timer=setInterval(()=>{if(document.visibilityState==='visible')load();},POLL_MS);
  const visible=()=>{if(document.visibilityState==='visible')load();};
  document.addEventListener('visibilitychange',visible);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
 },[load]);
 useEffect(()=>{
  if(!open)return;
  const outside=e=>{if(ref.current&&!ref.current.contains(e.target))setOpen(false);};
  const esc=e=>{if(e.key==='Escape')setOpen(false);};
  document.addEventListener('mousedown',outside);document.addEventListener('keydown',esc);
  return()=>{document.removeEventListener('mousedown',outside);document.removeEventListener('keydown',esc);};
 },[open]);
 const markRead=async ids=>{
  setData(d=>({unread:ids?Math.max(0,d.unread-d.items.filter(n=>ids.includes(n.id)&&!n.read).length):0,items:d.items.map(n=>!ids||ids.includes(n.id)?{...n,read:true}:n)}));
  try{await api('notifications/read',ids?{ids}:{});}catch{load();}
 };
 const choose=n=>{setOpen(false);if(!n.read)markRead([n.id]);onOpen(n);};
 return <div className="bell" ref={ref}>
  <button className="ghost icon" aria-label={data.unread?plural(data.unread,'{n} unread notification','{n} unread notifications'):t('Notifications')} aria-expanded={open} aria-haspopup="true" onClick={()=>{setOpen(!open);if(!open)load();}}>
   <Icon name="bell" size={18}/>{data.unread>0&&<span className="bell-count" aria-hidden="true">{data.unread>99?'99+':data.unread}</span>}
  </button>
  {open&&<div className="bell-panel" role="dialog" aria-label={t('Notifications')}>
   <div className="bell-head"><strong>{t('Notifications')}</strong>{data.unread>0&&<button className="link small-link" onClick={()=>markRead(null)}>{t('Mark all as read')}</button>}</div>
   {error&&<p className="error">{error}</p>}
   {!data.items.length?<p className="muted bell-empty">{t('No notifications yet.')}</p>
   :<ul>{data.items.map(n=><li key={n.id}><button className={'bell-item'+(n.read?'':' unread')} onClick={()=>choose(n)}><span>{notificationText(n)}</span><small>{date(n.createdAt)}</small></button></li>)}</ul>}
  </div>}
 </div>;
}
