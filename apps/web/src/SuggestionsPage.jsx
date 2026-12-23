import React,{useState} from 'react';
import {api,Empty,PageHeader} from './ui.jsx';
import {t} from './i18n.js';
import {useLoad} from './resources.js';
import {LoadGate} from './states.jsx';
import {SuggestionCard} from './PatientProfile.jsx';

// Worklist of doctor suggestions: tests for the laboratory, medicines for the pharmacy, or all of a
// doctor's own suggestions when type is empty.
export default function SuggestionsPage({type,title,description,onOrder,onDispense,onOpenPatient,refreshKey,notify}){
 const [status,setStatus]=useState('Pending'),[error,setError]=useState('');
 const load=useLoad(()=>api('suggestions'+(type?`?type=${type}`:'')),[type],refreshKey),items=load.data;
 const cancel=async s=>{try{await api(`suggestions/${s.id}/cancel`,{});setError('');load.retry();notify(t('Suggestion cancelled.'));}catch(e){setError(e.message);}};
 const count=st=>(items||[]).filter(s=>st==='All'||s.status===st).length;
 const shown=(items||[]).filter(s=>status==='All'||s.status===status);
 return <>
  <PageHeader title={title} description={description}/>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar"><div className="segmented scroll" role="group" aria-label={t('Filter by status')}>{['Pending','Done','Cancelled','All'].map(s=><button key={s} aria-pressed={status===s} className={status===s?'active':''} onClick={()=>setStatus(s)}>{t(s)}{items&&<span className="count">{count(s)}</span>}</button>)}</div></div>
   <LoadGate load={load} card={false} title={t('Suggestions could not be loaded')} rows={4}>{()=>!shown.length?<Empty icon="report" title={status==='Pending'?t('Nothing waiting'):t('No suggestions here')} detail={items.length?t('Suggestions with another status are not shown.'):t('Suggestions written by doctors appear here.')} action={items.length&&status!=='All'?t('Show all suggestions'):undefined} onAction={()=>setStatus('All')}/>
   :<div className="history-list pad">{shown.map(s=><SuggestionCard key={s.id} s={s} showPatient onOpenPatient={onOpenPatient} onOrder={x=>onOrder(x,load.retry)} onDispense={onDispense} onCancel={cancel}/>)}</div>}</LoadGate>
  </section>
 </>;
}
