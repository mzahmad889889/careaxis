import React,{useEffect,useRef,useState} from 'react';
import {api,Icon,date} from './ui.jsx';
import {renderBarcode} from './barcode.js';

export function Barcode({value,className}){
 const ref=useRef(null),[failed,setFailed]=useState(false);
 useEffect(()=>{try{renderBarcode(ref.current,value);setFailed(false);}catch{setFailed(true);}},[value]);
 return failed?<span className="error">Barcode could not be drawn for {value}.</span>:<svg ref={ref} className={className} role="img" aria-label={`Code 128 barcode for ${value}`}/>;
}

// Handheld scanners type the code followed by Enter, so a plain form works for both scanning and typing.
export function SampleLookup({onFound}){
 const [value,setValue]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{
  e.preventDefault();const id=value.trim();if(!id)return;
  setBusy(true);setError('');
  try{await onFound(await api('samples/'+encodeURIComponent(id)));setValue('');}
  catch(err){setError(err.status===404?`No sample ${id.toUpperCase()} in this workspace.`:err.message);}
  finally{setBusy(false);}
 };
 return <form className="panel sample-lookup" onSubmit={submit} role="search" aria-label="Find a sample by ID">
  <label htmlFor="sample-lookup-input"><Icon name="search" size={17}/>Scan or enter a sample ID</label>
  <div><input id="sample-lookup-input" value={value} onChange={e=>{setValue(e.target.value);setError('');}} placeholder="SMP-…" autoComplete="off" spellCheck={false} maxLength={40}/><button className="secondary" disabled={busy||!value.trim()}>{busy?'Finding…':'Find sample'}</button></div>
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

export default function SampleSection({order,patient,demo,onOrderChanged}){
 const [samples,setSamples]=useState(null),[error,setError]=useState(''),[confirming,setConfirming]=useState(''),[busy,setBusy]=useState('');
 const load=async()=>{setError('');try{setSamples(await api('orders/'+order.id+'/samples'));}catch(e){setError(e.message);}};
 useEffect(()=>{if(order.sampleTracking)load();},[order.id,order.status]);

 if(!order.sampleTracking)return <div className="notice" role="note"><strong>Created before sample tracking</strong><p>This order has no individual sample records or barcode labels. Collection is recorded for the order as a whole.</p></div>;

 const collect=async sample=>{
  setBusy(sample.id);setError('');
  try{
   const res=await api('samples/'+sample.id+'/collect',{});
   setSamples(list=>list.map(s=>s.id===res.sample.id?res.sample:s));setConfirming('');
   onOrderChanged(res.order,res.order.status==='Collected'?'All samples collected. Order ready to process.':`${sample.testName} sample collected.`);
  }catch(e){setError(e.message);if(e.status===409)load();}
  finally{setBusy('');}
 };
 const pending=samples?.filter(s=>s.status!=='Collected').length??0;

 return <section className="sample-section" aria-labelledby="samples-heading">
  <div className="sample-head">
   <div><h3 id="samples-heading">Samples</h3><p>{samples?`${samples.length-pending} of ${samples.length} collected · one sample per investigation`:'Loading samples…'}</p></div>
   <button type="button" className="secondary" disabled={!samples?.length} onClick={printLabels}><Icon name="print" size={16}/>Print labels</button>
  </div>
  {error&&<div className="error" role="alert">{error}<button type="button" className="textbutton" onClick={load}>Reload samples</button></div>}
  {order.status==='Ordered'&&pending>0&&<p className="sample-hint">Label each container, then confirm collection for each sample. The order moves to Collected when every sample is collected.</p>}
  {samples&&<ul className="sample-list">{samples.map(s=><li key={s.id} className={s.status==='Collected'?'collected':''}>
   <div className="sample-id"><Barcode value={s.id} className="sample-barcode"/><span className="mono">{s.id}</span></div>
   <div className="sample-info"><strong>{s.testName}</strong><span>{s.sampleType}</span></div>
   <div className="sample-state">
    {s.status==='Collected'
     ?<><span className="status-badge Verified"><span/>Collected</span><small>{date(s.collectedAt)} · {s.collectedBy}</small></>
     :order.status!=='Ordered'?<span className="status-badge"><span/>Not collected</span>
     :confirming===s.id
      ?<div className="sample-confirm"><small>Confirm the container is labelled {s.id} and collected?</small><div><button type="button" className="secondary" disabled={!!busy} onClick={()=>setConfirming('')}>Cancel</button><button type="button" className="primary" disabled={!!busy} onClick={()=>collect(s)}>{busy===s.id?'Saving…':'Confirm collection'}</button></div></div>
      :<button type="button" className="primary" disabled={!!busy} onClick={()=>setConfirming(s.id)} aria-label={`Mark ${s.testName} sample ${s.id} collected`}><Icon name="check" size={15}/>Mark collected</button>}
   </div>
  </li>)}</ul>}
  {samples&&<div id="print-labels" aria-hidden="true">{samples.map(s=><div className="sample-label" key={s.id}>
   {demo&&<div className="label-demo">DEMO · FICTIONAL · NOT FOR CLINICAL USE</div>}
   <div className="label-patient"><strong>{order.patientName}</strong><span>{patient?.mrn||''}</span></div>
   <Barcode value={s.id} className="label-barcode"/>
   <div className="label-id">{s.id}</div>
   <div className="label-meta"><span>{s.testName}</span><span>{s.sampleType}</span><span>{order.number} · {date(order.createdAt)}</span></div>
  </div>)}</div>}
 </section>;
}
