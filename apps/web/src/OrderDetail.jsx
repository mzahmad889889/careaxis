import React,{useState} from 'react';
import {Icon,Dialog,Badge,date,money,stages,stageLabel,api,ageText,useCan} from './ui.jsx';
import SampleSection from './SampleSection.jsx';

// No units, reference limits or other clinical values are ever prefilled.
const blankRow=testId=>({testId,parameter:'',type:'numeric',value:'',unit:'',low:'',high:''});
const text=v=>v===null||v===undefined?'':String(v);
// A returned order keeps its submitted results so they can be corrected rather than re-typed.
const rowsFrom=order=>order.status==='Processing'&&order.results?.length
 ?order.results.map(r=>({testId:r.testId,parameter:r.parameter,type:r.type||'numeric',value:text(r.value),unit:text(r.unit),low:text(r.low),high:text(r.high)}))
 :order.tests.map(t=>blankRow(t.id));
const limitOf=v=>v.trim()===''?null:Number(v);
const toPayload=r=>{
 const base={testId:r.testId,parameter:r.parameter,type:r.type,unit:r.unit.trim()||null};
 return r.type==='text'?{...base,value:r.value}:{...base,value:Number(r.value),low:limitOf(r.low),high:limitOf(r.high)};
};
const hasLimit=v=>v!==null&&v!==undefined;
const referenceText=r=>hasLimit(r.low)&&hasLimit(r.high)?`${r.low} – ${r.high}`:hasLimit(r.low)?`≥ ${r.low}`:hasLimit(r.high)?`≤ ${r.high}`:'No reference limit provided';
const isAbnormal=r=>r.flag==='Low'||r.flag==='High';

export default function OrderDetail({order,patient,demo,organizationName,initialTab,onClose,onChanged}){
 const [tab,setTab]=useState(()=>initialTab||(order.sampleTracking&&order.status==='Ordered'?'Samples':'Results')),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dirty,setDirty]=useState(false),[confirm,setConfirm]=useState(false);
 const can=useCan();
 const [reviewed,setReviewed]=useState(false),[returning,setReturning]=useState(false),[reason,setReason]=useState('');
 const [rows,setRows]=useState(()=>rowsFrom(order));
 const mutate=async(fn,message,after)=>{setBusy(true);setError('');try{const updated=await fn();setDirty(false);setConfirm(false);setReviewed(false);setReturning(false);setReason('');after?.(updated);onChanged(updated,message);}catch(e){setError(e.message);}finally{setBusy(false);}};
 const update=(index,changes)=>{setDirty(true);setConfirm(false);setRows(rows.map((r,i)=>i===index?{...r,...changes}:r));};
 const stageIndex=stages.indexOf(order.status),canEdit=order.status==='Processing',showReport=!!order.results?.length&&['Review','Verified'].includes(order.status);
 const requestSubmit=e=>{
  e.preventDefault();
  const bad=rows.findIndex(r=>r.type==='numeric'&&limitOf(r.low)!==null&&limitOf(r.high)!==null&&limitOf(r.low)>limitOf(r.high));
  if(bad>=0){setError(`Parameter ${bad+1}: the lower limit cannot be above the upper limit.`);return;}
  setError('');setConfirm(true);
 };
 return <Dialog title={order.number} description="Order details · samples · results · activity" onClose={onClose} dirty={dirty} busy={busy} wide>
  <div className="order-detail">
   <section className="patient-strip"><div className="patient-avatar">{order.patientName.slice(0,2).toUpperCase()}</div><div><h3>{order.patientName}</h3><p>{patient?.mrn||'Patient record'} · {patient?`${ageText(patient)} / ${patient.sex}`:'—'}</p></div><Badge status={order.status}/></section>
   <ol className="stage-line">{stages.map((s,i)=><li key={s} className={i<=stageIndex?'reached':''}><span>{i<stageIndex?<Icon name="check" size={13}/>:i+1}</span>{s}</li>)}</ol>
   <div className="detail-meta"><div><span>Registered</span><strong>{date(order.createdAt)}</strong></div><div><span>Investigations</span><strong>{order.tests.length} test{order.tests.length!==1?'s':''}</strong></div><div><span>Order value</span><strong>{money(order.total)}</strong></div></div>
   <div className="detail-tabs" role="tablist" aria-label="Order details">{['Samples','Results','Activity'].map(t=><button type="button" role="tab" aria-selected={tab===t} key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}><Icon name={t==='Samples'?'lab':t==='Results'?'report':'clock'} size={16}/> {t}</button>)}</div>
   {error&&<div className="error" role="alert">{error}</div>}
   {tab==='Samples'?<SampleSection order={order} patient={patient} demo={demo} onOrderChanged={onChanged}/>:tab==='Activity'?<ol className="activity-list">{order.history.map((event,i)=><li key={i}><span className="event-dot"/><div><strong>{event.action||stageLabel[event.status]||event.status}</strong>{event.reason&&<p>Reason: {event.reason}</p>}{event.sampleId&&<p>Sample <span className="mono">{event.sampleId}</span>. Rejection details are on the Samples tab.</p>}{event.clearedResults&&<p>{event.clearedResults.length} previously entered result value(s) cleared.</p>}<p>{event.actor||'Workspace administrator'}</p><small>{date(event.at)}</small></div></li>)}</ol>:<>
    {order.sampleTracking&&order.status==='Ordered'&&<div className="order-next"><div className="next-icon"><Icon name="lab" size={30}/></div><h3>Awaiting sample collection</h3><p>Each investigation has its own labelled sample. Results can be entered once every sample is collected and processing has started.</p><button className="primary" onClick={()=>setTab('Samples')}><Icon name="lab" size={17}/>Open samples</button></div>}
    {(order.status==='Collected'||(order.status==='Ordered'&&!order.sampleTracking))&&<div className="order-next"><div className="next-icon"><Icon name="lab" size={30}/></div><h3>{order.status==='Ordered'?'Ready for sample collection':'Sample collected. Ready to process.'}</h3><p>{order.tests.map(t=>`${t.name} (${t.sample})`).join(' · ')}</p>{can('orders.process')?<button className="primary" disabled={busy} onClick={()=>mutate(()=>api('orders/'+order.id,{status:order.status==='Ordered'?'Collected':'Processing'},'PATCH'),'Order moved to the next stage.')}><Icon name="check" size={17}/>{busy?'Updating…':order.status==='Ordered'?'Mark sample collected':'Start processing'}</button>:<p className="hint">The laboratory team moves this order to the next stage.</p>}</div>}
    {canEdit&&!can('results.enter')&&<p className="callout">Results are entered by the laboratory team.</p>}
    {canEdit&&can('results.enter')&&<form onSubmit={requestSubmit}>
     {order.lastReturn&&<div className="notice" role="status"><strong>Returned for correction</strong><p>Reason: {order.lastReturn.reason}</p><p>{order.lastReturn.actor} · {date(order.lastReturn.at)}. The previously submitted values are kept in the activity history.</p></div>}
     <div className="result-intro"><h3>{order.lastReturn?'Correct and resubmit results':'Enter laboratory results'}</h3><p>Record each parameter as a numeric or text (qualitative) result. Units and reference limits are optional: enter only limits your laboratory has defined, on one or both sides. Flags are calculated only from limits you enter. No clinical limits are prefilled.</p></div>
     {rows.map((r,i)=><fieldset className="result-entry" key={i}><legend>Parameter {i+1}</legend>
      <div className="result-fields">
       <label>Investigation<select aria-label={`Investigation ${i+1}`} value={r.testId} onChange={e=>update(i,{testId:e.target.value})}>{order.tests.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
       <label>Parameter name<input required maxLength={80} aria-label={`Parameter name ${i+1}`} value={r.parameter} onChange={e=>update(i,{parameter:e.target.value})} placeholder="Measured parameter"/></label>
       <label>Result type<select aria-label={`Result type ${i+1}`} value={r.type} onChange={e=>update(i,{type:e.target.value,value:'',low:'',high:''})}><option value="numeric">Numeric</option><option value="text">Text (qualitative)</option></select></label>
      </div>
      <div className="measurement-fields">
       <label>Result<input required aria-label={`Result ${i+1}`} type={r.type==='text'?'text':'number'} step="any" maxLength={r.type==='text'?200:undefined} value={r.value} onChange={e=>update(i,{value:e.target.value})}/></label>
       <label>Unit (optional)<input aria-label={`Unit ${i+1}`} type="text" maxLength={40} value={r.unit} onChange={e=>update(i,{unit:e.target.value})}/></label>
       {r.type==='numeric'?<>
        <label>Lower limit (optional)<input aria-label={`Lower limit ${i+1}`} type="number" step="any" value={r.low} onChange={e=>update(i,{low:e.target.value})}/></label>
        <label>Upper limit (optional)<input aria-label={`Upper limit ${i+1}`} type="number" step="any" value={r.high} onChange={e=>update(i,{high:e.target.value})}/></label>
       </>:<p className="muted" style={{gridColumn:'span 2',alignSelf:'end',fontSize:11}}>Text results are not flagged. Reference limits apply to numeric results only.</p>}
      </div>
      {rows.length>1&&<button type="button" className="remove-row" onClick={()=>{setRows(rows.filter((_,j)=>j!==i));setDirty(true);setConfirm(false);}}>Remove parameter</button>}
     </fieldset>)}
     <button type="button" className="secondary add-parameter" disabled={rows.length>=100||busy} onClick={()=>{setRows([...rows,blankRow(order.tests[0].id)]);setDirty(true);setConfirm(false);}}><Icon name="plus" size={16}/>Add parameter</button>
     {confirm?<div className="review-confirm"><h3>Submit these results for review?</h3><p>Check all values, units and any reference limits. After submission, results can only be changed if the reviewer returns them for correction.</p><div className="actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setConfirm(false)}>Keep editing</button><button type="button" className="primary" disabled={busy} onClick={()=>mutate(()=>api('orders/'+order.id+'/results',{results:rows.map(toPayload)},'PUT'),'Results submitted for review.')}>{busy?'Submitting…':'Confirm submission'}</button></div></div>:<div className="dialog-actions"><small>Include all parameters required by your laboratory.</small><button className="primary" disabled={busy}>Submit for review<Icon name="arrow" size={16}/></button></div>}
    </form>}
    {showReport&&<section className="report-area" id="print-report"><div className="print-heading"><h2>{organizationName}</h2><p>Laboratory results · {order.number}</p><h3>{order.patientName}</h3><p>{patient?.mrn} · {ageText(patient)} · {patient?.sex}</p></div>{demo&&<div className="demo-report">DEMONSTRATION REPORT · FICTIONAL DATA · NOT FOR CLINICAL USE</div>}<div className="result-summary"><h3>{order.status==='Verified'?'Verified results':'Results awaiting review'}</h3><span>{order.results.filter(isAbnormal).length} flagged</span></div><div className="tablewrap"><table className="results-table"><thead><tr><th>Parameter / investigation</th><th>Result</th><th>Unit</th><th>Reference</th><th>Flag</th></tr></thead><tbody>{order.results.map((r,i)=><tr key={i}><td><strong>{r.parameter}</strong><small>{order.tests.find(t=>t.id===r.testId)?.name}</small></td><td className={isAbnormal(r)?'abnormal-number':''}>{r.value}</td><td>{r.unit||'—'}</td><td className={hasLimit(r.low)||hasLimit(r.high)?'':'muted'}>{referenceText(r)}</td><td>{r.flag?<span className={'result-flag '+(isAbnormal(r)?'abnormal':'normal')}>{r.flag}</span>:<span className="muted">Not flagged</span>}</td></tr>)}</tbody></table></div><div className="report-signoff"><p>Entered by <strong>{order.submittedBy}</strong> · {date(order.submittedAt)}</p>{order.status==='Verified'&&<p>Verified by <strong>{order.verifiedBy}</strong> · {date(order.verifiedAt)}</p>}<p>Flags compare each result only with the reference limits entered with this order. No automated interpretation is provided.</p></div></section>}
    {order.status==='Review'&&!can('results.review')&&<p className="callout">Awaiting review by a doctor or administrator.</p>}
    {order.status==='Review'&&can('results.review')&&(returning
     ?<form className="review-confirm" onSubmit={e=>{e.preventDefault();if(reason.trim())mutate(()=>api('orders/'+order.id+'/return',{reason}),'Results returned for correction.',updated=>setRows(rowsFrom(updated)));}}><h3>Return results for correction</h3><p>The order goes back to processing so the results can be corrected and resubmitted. The submitted values and your reason are kept in the activity history.</p><label>Reason for correction (required)<input required autoFocus maxLength={500} value={reason} onChange={e=>{setReason(e.target.value);setDirty(true);}} placeholder="What needs to be corrected?"/></label><div className="actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{setReturning(false);setReason('');}}>Cancel</button><button className="primary" disabled={busy||!reason.trim()}>{busy?'Returning…':'Return to processing'}</button></div></form>
     :<div className="review-confirm"><h3>Review before verification</h3><p>Confirm patient identity, each result and any reference limits entered. Verification records the signed-in administrator and locks this report. If anything needs changing, return the results for correction instead. Separate pathologist permissions are not configured yet.</p><label className="check-label"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>I have reviewed the patient and all entered results.</label><div className="actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{setReturning(true);setReviewed(false);}}>Return for correction</button><button type="button" className="primary" disabled={!reviewed||busy} onClick={()=>mutate(()=>api('orders/'+order.id+'/verify',{}),'Report verified and locked.')}><Icon name="shield" size={17}/>{busy?'Verifying…':'Verify and lock report'}</button></div></div>)}
    {order.status==='Verified'&&<div className="dialog-actions"><span className="verified-note"><Icon name="shield" size={17}/>Verified · read-only</span><button className="primary" onClick={()=>window.print()}><Icon name="print" size={17}/>Print report</button></div>}
   </>}
  </div>
 </Dialog>;
}
