import React,{useEffect,useState} from 'react';
import {api,Empty,PageHeader} from './ui.jsx';
import {t} from './i18n.js';
import {SuggestionCard} from './PatientProfile.jsx';

// Worklist of doctor suggestions: tests for the laboratory, medicines for the pharmacy, or all of a
// doctor's own suggestions when type is empty.
export default function SuggestionsPage({type,title,description,onOrder,onDispense,onOpenPatient,refreshKey,notify}){
 const [status,setStatus]=useState('Pending'),[items,setItems]=useState(null),[error,setError]=useState(''),[key,setKey]=useState(0);
 useEffect(()=>{let alive=true;setItems(null);setError('');api('suggestions'+(type?`?type=${type}`:'')).then(r=>{if(alive)setItems(r);}).catch(e=>{if(alive)setError(e.message);});return()=>{alive=false;};},[type,refreshKey,key]);
 const cancel=async s=>{try{await api(`suggestions/${s.id}/cancel`,{});setKey(k=>k+1);notify(t('Suggestion cancelled.'));}catch(e){setError(e.message);}};
 const count=st=>(items||[]).filter(s=>st==='All'||s.status===st).length;
 const shown=(items||[]).filter(s=>status==='All'||s.status===status);
 return <>
  <PageHeader title={title} description={description}/>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar"><div className="segmented" role="group" aria-label={t('Filter by status')}>{['Pending','Done','Cancelled','All'].map(s=><button key={s} aria-pressed={status===s} className={status===s?'active':''} onClick={()=>setStatus(s)}>{t(s)}<span className="count">{count(s)}</span></button>)}</div></div>
   {!items?<p className="muted pad" role="status">{t('Loading…')}</p>:!shown.length?<Empty icon="report" title={status==='Pending'?t('Nothing waiting'):t('No suggestions here')} detail={t('Suggestions written by doctors appear here.')}/>
   :<div className="history-list pad">{shown.map(s=><SuggestionCard key={s.id} s={s} showPatient onOpenPatient={onOpenPatient} onOrder={x=>onOrder(x,()=>setKey(k=>k+1))} onDispense={onDispense} onCancel={cancel}/>)}</div>}
  </section>
 </>;
}
