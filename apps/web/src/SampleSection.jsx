import React,{useEffect,useRef,useState} from 'react';
import {api,Icon,date,useCan} from './ui.jsx';
import {renderBarcode} from './barcode.js';
import {t} from './i18n.js';

export function Barcode({value,className}){
 const ref=useRef(null),[failed,setFailed]=useState(false);
 useEffect(()=>{try{renderBarcode(ref.current,value);setFailed(false);}catch{setFailed(true);}},[value]);
 return failed?<span className="error">{t('Barcode could not be drawn for {value}.',{value})}</span>:<svg ref={ref} className={className} role="img" aria-label={t('Code 128 barcode for {value}',{value})}/>;
}

// Handheld scanners type the code followed by Enter, so a plain form works for both scanning and typing.
export function SampleLookup({onFound}){
 const [value,setValue]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{
  e.preventDefault();const id=value.trim();if(!id)return;
  setBusy(true);setError('');
  try{await onFound(await api('samples/'+encodeURIComponent(id)));setValue('');}
  catch(err){setError(err.status===404?t('No sample {id} in this workspace.',{id:id.toUpperCase()}):err.message);}
  finally{setBusy(false);}
 };
 return <form className="panel sample-lookup" onSubmit={submit} role="search" aria-label={t('Find a sample by ID')}>
  <label htmlFor="sample-lookup-input"><Icon name="search" size={17}/>{t('Scan or enter a sample ID')}</label>
  <div><input id="sample-lookup-input" value={value} onChange={e=>{setValue(e.target.value);setError('');}} placeholder={t('SMP-…')} autoComplete="off" spellCheck={false} maxLength={40}/><button className="secondary" disabled={busy||!value.trim()}>{busy?t('Finding…'):t('Find sample')}</button></div>
  {error&&<div className="error" role="alert">{error}</div>}
 </form>;
}

// Prints only the labels: the print stylesheet switches on body[data-print="labels"].
function printLabels(){
 document.body.dataset.print='labels';
 const reset=()=>{delete document.body.dataset.print;window.removeEventListener('afterprint',reset);};
 window.addEventListener('afterprint',reset);
 window.print();
}

// Operational categories only, matching the server list; they describe the specimen, not the patient.
const REJECTION_CATEGORIES=['Insufficient volume','Wrong container','Labelling error','Damaged or leaking','Delayed transport','Other'];
const canRejectAt=status=>['Ordered','Collected','Processing'].includes(status);

function RejectForm({sample,order,busy,onCancel,onSubmit}){
 const [category,setCategory]=useState(''),[reason,setReason]=useState('');
 const clearsResults=order.status==='Processing'&&order.results?.length>0;
 return <form className="sample-confirm reject-form" onSubmit={e=>{e.preventDefault();if(category&&reason.trim())onSubmit(category,reason);}}>
  <small>{t('The rejected record is kept. A replacement sample with a new ID and label is issued, and the order returns to awaiting collection.')}{clearsResults?' '+t('Results kept from the last correction round are cleared and stay in the activity history.'):''}</small>
  <label>{t('Category')}<select required value={category} onChange={e=>setCategory(e.target.value)} aria-label={t('Rejection category for {id}',{id:sample.id})}><option value="" disabled>{t('Choose a category')}</option>{REJECTION_CATEGORIES.map(c=><option key={c} value={c}>{t(c)}</option>)}</select></label>
  <label>{t('Reason')}<input required maxLength={300} value={reason} onChange={e=>setReason(e.target.value)} placeholder={t('What is wrong with this sample?')} aria-label={t('Rejection reason for {id}',{id:sample.id})}/></label>
  <div><button type="button" className="secondary" disabled={busy} onClick={onCancel}>{t('Cancel')}</button><button className="danger" disabled={busy||!category||!reason.trim()}>{busy?t('Rejecting…'):t('Reject and request recollection')}</button></div>
 </form>;
}

export default function SampleSection({order,patient,demo,onOrderChanged}){
 const can=useCan(),mayCollect=can('samples.collect'),mayReject=can('samples.reject');
 const canReject=status=>mayReject&&canRejectAt(status);
 const [samples,setSamples]=useState(null),[error,setError]=useState(''),[confirming,setConfirming]=useState(''),[rejecting,setRejecting]=useState(''),[busy,setBusy]=useState('');
 // keepError: refresh the list after a failed action without hiding its message.
 const load=async(keepError=false)=>{if(!keepError)setError('');try{setSamples(await api('orders/'+order.id+'/samples'));}catch(e){setError(e.message);}};
 useEffect(()=>{if(order.sampleTracking)load();},[order.id,order.status]);

 if(!order.sampleTracking)return <div className="notice" role="note"><strong>{t('Created before sample tracking')}</strong><p>{t('This order has no individual sample records or barcode labels. Collection is recorded for the order as a whole.')}</p></div>;

 const collect=async sample=>{
  setBusy(sample.id);setError('');
  try{
   const res=await api('samples/'+sample.id+'/collect',{});
   setSamples(list=>list.map(s=>s.id===res.sample.id?res.sample:s));setConfirming('');
   onOrderChanged(res.order,res.order.status==='Collected'?t('All samples collected. Order ready to process.'):t('{test} sample collected.',{test:sample.testName}));
  }catch(e){setError(e.message);if(e.status===409)load(true);}
  finally{setBusy('');}
 };
 const reject=async(sample,category,reason)=>{
  setBusy(sample.id);setError('');
  try{
   const res=await api('samples/'+sample.id+'/reject',{category,reason});
   setRejecting('');await load();
   onOrderChanged(res.order,t('Sample rejected. Replacement {id} is ready to label and collect.',{id:res.replacement.id}));
  }catch(e){setError(e.message);if(e.status===409)load(true);}
  finally{setBusy('');}
 };
 // Repair path for a rejection whose replacement was not written. Safe to retry.
 const restore=async sample=>{
  setBusy(sample.id);setError('');
  try{
   const res=await api('samples/'+sample.id+'/replacement',{});
   await load();
   onOrderChanged(res.order,res.created?t('Replacement {id} issued. Label and collect it.',{id:res.replacement.id}):t('Replacement {id} already exists.',{id:res.replacement.id}));
  }catch(e){setError(e.message);load(true);}
  finally{setBusy('');}
 };
 // Samples being rejected are neither printable nor counted as current.
 const active=samples?.filter(s=>s.status!=='Rejected'&&s.status!=='Rejecting')??[];
 const pending=active.filter(s=>s.status!=='Collected').length;
 const rejectedCount=(samples?.length??0)-active.length;

 return <section className="sample-section" aria-labelledby="samples-heading">
  <div className="sample-head">
   <div><h3 id="samples-heading">{t('Samples')}</h3><p>{samples?t('{done} of {total} collected · one sample per investigation',{done:active.length-pending,total:active.length})+(rejectedCount?' · '+t('{n} rejected',{n:rejectedCount}):''):error?'':t('Loading samples…')}</p></div>
   <button type="button" className="secondary" disabled={!active.length} onClick={printLabels}><Icon name="print" size={16}/>{t('Print labels')}</button>
  </div>
  {error&&<div className="error" role="alert">{error}<button type="button" className="textbutton" onClick={()=>load()}>{t('Reload samples')}</button></div>}
  {order.status==='Ordered'&&pending>0&&<p className="sample-hint">{t('Label each container, then confirm collection for each sample. The order moves to Collected when every sample is collected.')}</p>}
  {samples&&<ul className="sample-list">{samples.map(s=><li key={s.id} className={s.status==='Collected'?'collected':s.status==='Rejected'||s.status==='Rejecting'?'rejected':''}>
   <div className="sample-id">{s.status==='Rejected'||s.status==='Rejecting'?<span className="rejected-id">{t('Label withdrawn')}</span>:<Barcode value={s.id} className="sample-barcode"/>}<span className="mono">{s.id}</span></div>
   <div className="sample-info"><strong>{s.testName}</strong><span>{s.sampleType}</span>{s.replaces&&<span>{t('Recollection · attempt {n} · replaces {id}',{n:s.attempt,id:s.replaces})}</span>}</div>
   <div className="sample-state">
    {s.status==='Rejecting'&&mayReject
     ?<><span className="status-badge Rejected"><span/>{t('Rejection in progress')}</span><small>{s.rejectionCategory}: {s.rejectionReason}</small><small>{date(s.rejectedAt)} · {s.rejectedBy}</small>
       <div className="replacement-missing" role="status"><small>{t('If this does not finish (for example after a connection or server error), complete it here. It can be completed one minute after it started.')}</small>
        <button type="button" className="secondary" disabled={!!busy} onClick={()=>restore(s)}>{busy===s.id?t('Completing…'):t('Complete rejection')}</button></div></>
     :s.status==='Rejected'||s.status==='Rejecting'
     ?<><span className="status-badge Rejected"><span/>{t('Rejected')}</span><small>{s.rejectionCategory}: {s.rejectionReason}</small><small>{date(s.rejectedAt)} · {s.rejectedBy}</small>
       {s.replacedBy&&(samples.some(x=>x.id===s.replacedBy)
        ?<><small>{t('Replaced by')} <span className="mono">{s.replacedBy}</span></small>
          {mayReject&&(order.status==='Collected'||order.status==='Processing')&&samples.find(x=>x.id===s.replacedBy)?.status==='Pending'&&
           <div className="replacement-missing" role="alert"><small>{t('The replacement has not been collected, but the order is {status}.',{status:t(order.status==='Collected'?'collected':'processing')})}</small><button type="button" className="secondary" disabled={!!busy} onClick={()=>restore(s)}>{busy===s.id?t('Updating…'):t('Return order to collection')}</button></div>}</>
        :<div className="replacement-missing" role="alert"><small>{t('Replacement {id} was not created.',{id:s.replacedBy})}</small>
          {canReject(order.status)
           ?<button type="button" className="secondary" disabled={!!busy} onClick={()=>restore(s)}>{busy===s.id?t('Issuing…'):t('Issue missing replacement')}</button>
           :<small>{t('This order is locked at {status}; the replacement cannot be issued.',{status:t(order.status)})}</small>}</div>)}</>
     :s.status==='Collected'
      ?rejecting===s.id
       ?<RejectForm sample={s} order={order} busy={busy===s.id} onCancel={()=>setRejecting('')} onSubmit={(category,reason)=>reject(s,category,reason)}/>
       :<><span className="status-badge Verified"><span/>{t('Collected')}</span><small>{date(s.collectedAt)} · {s.collectedBy}</small>{canReject(order.status)&&<button type="button" className="textbutton" disabled={!!busy} onClick={()=>{setRejecting(s.id);setConfirming('');setError('');}} aria-label={t('Reject {test} sample {id}',{test:s.testName,id:s.id})}>{t('Reject sample')}</button>}</>
      :order.status!=='Ordered'||!mayCollect?<span className="status-badge"><span/>{t('Not collected')}</span>
      :confirming===s.id
       ?<div className="sample-confirm"><small>{t('Confirm the container is labelled {id} and collected?',{id:s.id})}</small><div><button type="button" className="secondary" disabled={!!busy} onClick={()=>setConfirming('')}>{t('Cancel')}</button><button type="button" className="primary" disabled={!!busy} onClick={()=>collect(s)}>{busy===s.id?t('Saving…'):t('Confirm collection')}</button></div></div>
       :<button type="button" className="primary" disabled={!!busy} onClick={()=>{setConfirming(s.id);setRejecting('');}} aria-label={t('Mark {test} sample {id} collected',{test:s.testName,id:s.id})}><Icon name="check" size={15}/>{t('Mark collected')}</button>}
   </div>
  </li>)}</ul>}
  {samples&&<div id="print-labels" aria-hidden="true">{active.map(s=><div className="sample-label" key={s.id}>
   {demo&&<div className="label-demo">{t('DEMO · FICTIONAL · NOT FOR CLINICAL USE')}</div>}
   <div className="label-patient"><strong>{order.patientName}</strong><span>{patient?.mrn||''}</span></div>
   <Barcode value={s.id} className="label-barcode"/>
   <div className="label-id">{s.id}</div>
   <div className="label-meta"><span>{s.testName}{s.replaces?` · RECOLLECTION ${s.attempt}`:''}</span><span>{s.sampleType}</span><span>{order.number} · {date(order.createdAt)}</span></div>
  </div>)}</div>}
 </section>;
}
