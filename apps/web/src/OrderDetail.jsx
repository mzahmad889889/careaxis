import React,{useState} from 'react';
import {Icon,Dialog,Badge,date,money,stages,stageLabel,api,ageText,useCan} from './ui.jsx';
import SampleSection from './SampleSection.jsx';
import {printSlip} from './receipt.js';
import {limitsFor,numberOf,printReportA4,printReportSlip} from './labReport.js';
import {t,plural} from './i18n.js';

// Rows come from the test's report template (the laboratory's own parameters, reference values and
// units, editable under Manage tests). A test without a template starts with one empty row.
const blankRow=testId=>({testId,parameter:'',type:'numeric',value:'',unit:'',low:'',high:''});
const text=v=>v===null||v===undefined?'':String(v);
const templateOf=(test,catalog)=>test.template||catalog.find(c=>c.id===test.id)?.template||null;
// A returned order keeps its submitted results so they can be corrected rather than re-typed.
const rowsFrom=(order,catalog)=>{
 const prev=order.status==='Processing'?order.results||[]:[],used=new Set();
 const templated=order.tests.flatMap(tx=>(templateOf(tx,catalog)?.sections||[]).flatMap(s=>s.rows.map(r=>{
  const old=prev.find(p=>!used.has(p)&&p.testId===tx.id&&(p.section||'')===s.name&&p.parameter===r.parameter);if(old)used.add(old);
  return {templated:true,testId:tx.id,section:s.name,parameter:r.parameter,reference:r.reference,unit:r.unit,value:old?text(old.value):''};
 })));
 const extra=prev.filter(p=>!used.has(p)).map(r=>({testId:r.testId,parameter:r.parameter,type:r.type||'numeric',value:text(r.value),unit:text(r.unit),low:text(r.low),high:text(r.high)}));
 const untemplated=order.tests.filter(tx=>!templateOf(tx,catalog)&&!extra.some(e=>e.testId===tx.id)).map(tx=>blankRow(tx.id));
 return [...templated,...extra,...untemplated];
};
const limitOf=v=>v.trim()===''?null:Number(v);
// A template row is numeric when a number is typed (flagged from its reference for the patient's sex), text otherwise.
const toPayload=(r,sex)=>{
 if(r.templated){
  const value=r.value.trim(),n=numberOf(value),base={testId:r.testId,section:r.section,parameter:r.parameter,reference:r.reference,unit:r.unit||null};
  return n!==null?{...base,type:'numeric',value:n,...limitsFor(r.reference,sex)}:{...base,type:'text',value};
 }
 const base={testId:r.testId,parameter:r.parameter,type:r.type,unit:r.unit.trim()||null};
 return r.type==='text'?{...base,value:r.value}:{...base,value:Number(r.value),low:limitOf(r.low),high:limitOf(r.high)};
};
/** The workspace logo as a data URL for the printed report, or null when there is none. */
const logoData=async()=>{try{const r=await fetch('/api/organization/logo',{credentials:'same-origin'});if(!r.ok)return null;const b=await r.blob();return await new Promise(ok=>{const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=()=>ok(null);f.readAsDataURL(b);});}catch{return null;}};
const hasLimit=v=>v!==null&&v!==undefined;
const referenceText=r=>hasLimit(r.low)&&hasLimit(r.high)?`${r.low} – ${r.high}`:hasLimit(r.low)?`≥ ${r.low}`:hasLimit(r.high)?`≤ ${r.high}`:t('No reference limit provided');
const isAbnormal=r=>r.flag==='Low'||r.flag==='High';

export default function OrderDetail({order,patient,doctors=[],catalog=[],demo,organizationName,initialTab,onClose,onChanged}){
 const [tab,setTab]=useState(()=>initialTab||(order.sampleTracking&&order.status==='Ordered'?'Samples':'Results')),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dirty,setDirty]=useState(false),[confirm,setConfirm]=useState(false);
 const can=useCan();
 const [reviewed,setReviewed]=useState(false),[returning,setReturning]=useState(false),[reason,setReason]=useState('');
 const [rows,setRows]=useState(()=>rowsFrom(order,catalog)),[notes,setNotes]=useState(order.reportNotes||''),[printing,setPrinting]=useState('');
 // Printed report: A4 page per test or package, or the 80 mm slip. Header and signatures come from Settings.
 const printReport=async kind=>{
  setPrinting(kind);setError('');
  try{
   const [settings,samples]=await Promise.all([api('report-settings'),order.sampleTracking?api(`orders/${order.id}/samples`).catch(()=>[]):Promise.resolve([])]);
   const collected=samples.filter(s=>s.status==='Collected'&&s.collectedAt);
   const collectedOn=ids=>collected.filter(s=>ids.includes(s.testId)).map(s=>s.collectedAt).sort().pop()||order.history.find(h=>h.status==='Collected')?.at;
   // Orders made before templates existed print with the template shown on screen (the catalog's).
   const data={order:{...order,tests:order.tests.map(x=>({...x,template:templateOf(x,catalog)}))},patient:patient?{mrn:patient.mrn,sex:patient.sex,ageText:ageText(patient)}:null,doctorName:doctors.find(d=>d.id===patient?.doctorId)?.name,organization:organizationName,demo};
   if(kind==='a4')printReportA4({...data,settings,collectedOn,logo:await logoData()});
   else printReportSlip({...data,sampleIds:collected.map(s=>s.id)});
  }catch(e){setError(e.message);}finally{setPrinting('');}
 };
 const testName=id=>{const tx=order.tests.find(x=>x.id===id);return templateOf(tx,catalog)?.title||tx?.name;};
 // 80 mm slip: packages with their tests, then single tests. Payments are shown to roles that can see them.
 const printLabSlip=async()=>{
  let paid;
  if(can('payments.view')){try{paid=Math.round((await api('payments')).filter(p=>p.status==='Recorded'&&p.sourceType==='order'&&p.sourceId===order.id).reduce((s,p)=>s+p.amount,0)*100)/100;}catch{paid=undefined;}}
  const lines=[...(order.packages||[]).map(p=>({name:p.name,amount:p.price,sub:order.tests.filter(x=>x.packageId===p.id).map(x=>x.name).join(', ')})),...order.tests.filter(x=>!x.packageId).map(x=>({name:x.name,amount:x.price})),...(order.discount>0?[{name:'Discount',amount:-order.discount}]:[])];
  printSlip({organization:organizationName,title:'Lab order slip',number:order.number,createdAt:order.createdAt,patient:{name:order.patientName,mrn:patient?.mrn,details:patient?`${ageText(patient)} / ${patient.sex}`:''},doctor:doctors.find(d=>d.id===patient?.doctorId)?.name,lines,total:order.total-(order.discount||0),paid,actor:order.history?.[0]?.actor});
 };
 const mutate=async(fn,message,after)=>{setBusy(true);setError('');try{const updated=await fn();setDirty(false);setConfirm(false);setReviewed(false);setReturning(false);setReason('');after?.(updated);onChanged(updated,message);}catch(e){setError(e.message);}finally{setBusy(false);}};
 const update=(index,changes)=>{setDirty(true);setConfirm(false);setRows(rows.map((r,i)=>i===index?{...r,...changes}:r));};
 const stageIndex=stages.indexOf(order.status),canEdit=order.status==='Processing',showReport=!!order.results?.length&&['Review','Verified'].includes(order.status);
 // Extra (non-template) rows are numbered among themselves, as their headings show.
 const extraNo=i=>rows.slice(0,i+1).filter(x=>!x.templated).length;
 const requestSubmit=e=>{
  e.preventDefault();
  const missing=order.tests.find(tx=>!rows.some(r=>r.testId===tx.id&&(!r.templated||r.value.trim())));
  if(missing){setError(t('Enter at least one result for {name}.',{name:testName(missing.id)}));return;}
  const bad=rows.findIndex(r=>r.type==='numeric'&&limitOf(r.low)!==null&&limitOf(r.high)!==null&&limitOf(r.low)>limitOf(r.high));
  if(bad>=0){setError(t('Parameter {n}: the lower limit cannot be above the upper limit.',{n:extraNo(bad)}));return;}
  setError('');setConfirm(true);
 };
 return <Dialog title={order.number} description={t('Order details · samples · results · activity')} onClose={onClose} dirty={dirty} busy={busy} wide>
  <div className="order-detail">
   <section className="patient-strip"><div className="patient-avatar">{order.patientName.slice(0,2).toUpperCase()}</div><div><h3>{order.patientName}</h3><p>{patient?.mrn||t('Patient record')} · {patient?`${ageText(patient)} / ${patient.sex}`:'—'}</p></div><Badge status={order.status}/></section>
   <ol className="stage-line">{stages.map((s,i)=><li key={s} className={i<=stageIndex?'reached':''}><span>{i<stageIndex?<Icon name="check" size={13}/>:i+1}</span>{s}</li>)}</ol>
   <div className="detail-meta"><div><span>{t('Registered')}</span><strong>{date(order.createdAt)}</strong></div><div><span>{t('Investigations')}</span><strong>{plural(order.tests.length,'{n} test','{n} tests')}</strong></div><div><span>{t('Order value')}</span><strong>{money(order.total)}</strong></div>{order.packages?.length>0&&<div><span>{t('Packages')}</span><strong>{order.packages.map(p=>p.name).join(', ')}</strong></div>}<div><button type="button" className="secondary small" onClick={printLabSlip}><Icon name="print" size={15}/>{t('Print slip')}</button></div></div>
   <div className="detail-tabs" role="tablist" aria-label={t('Order details')}>{['Samples','Results','Activity'].map(tx=><button type="button" role="tab" aria-selected={tab===tx} key={tx} className={tab===tx?'active':''} onClick={()=>setTab(tx)}><Icon name={tx==='Samples'?'lab':tx==='Results'?'report':'clock'} size={16}/> {t(tx)}</button>)}</div>
   {error&&<div className="error" role="alert">{error}</div>}
   {tab==='Samples'?<SampleSection order={order} patient={patient} demo={demo} onOrderChanged={onChanged}/>:tab==='Activity'?<ol className="activity-list">{order.history.map((event,i)=><li key={i}><span className="event-dot"/><div><strong>{event.action||stageLabel[event.status]||event.status}</strong>{event.reason&&<p>{t('Reason:')} {event.reason}</p>}{event.sampleId&&<p>{t('Sample {id}. Rejection details are on the Samples tab.',{id:event.sampleId})}</p>}{event.clearedResults&&<p>{t('{n} previously entered result value(s) cleared.',{n:event.clearedResults.length})}</p>}<p>{event.actor||t('Workspace administrator')}</p><small>{date(event.at)}</small></div></li>)}</ol>:<>
    {order.sampleTracking&&order.status==='Ordered'&&<div className="order-next"><div className="next-icon"><Icon name="lab" size={30}/></div><h3>{t('Awaiting sample collection')}</h3><p>{t('Each investigation has its own labelled sample. Results can be entered once every sample is collected and processing has started.')}</p><button className="primary" onClick={()=>setTab('Samples')}><Icon name="lab" size={17}/>{t('Open samples')}</button></div>}
    {(order.status==='Collected'||(order.status==='Ordered'&&!order.sampleTracking))&&<div className="order-next"><div className="next-icon"><Icon name="lab" size={30}/></div><h3>{order.status==='Ordered'?t('Ready for sample collection'):t('Sample collected. Ready to process.')}</h3><p>{order.tests.map(tx=>`${tx.name} (${tx.sample})`).join(' · ')}</p>{can('orders.process')?<button className="primary" disabled={busy} onClick={()=>mutate(()=>api('orders/'+order.id,{status:order.status==='Ordered'?'Collected':'Processing'},'PATCH'),t('Order moved to the next stage.'))}><Icon name="check" size={17}/>{busy?t('Updating…'):order.status==='Ordered'?t('Mark sample collected'):t('Start processing')}</button>:<p className="hint">{t('The laboratory team moves this order to the next stage.')}</p>}</div>}
    {canEdit&&!can('results.enter')&&<p className="callout">{t('Results are entered by the laboratory team.')}</p>}
    {canEdit&&can('results.enter')&&<form onSubmit={requestSubmit}>
     {order.lastReturn&&<div className="notice" role="status"><strong>{t('Returned for correction')}</strong><p>{t('Reason:')} {order.lastReturn.reason}</p><p>{order.lastReturn.actor} · {date(order.lastReturn.at)}. {t('The previously submitted values are kept in the activity history.')}</p></div>}
     <div className="result-intro"><h3>{order.lastReturn?t('Correct and resubmit results'):t('Enter laboratory results')}</h3><p>{rows.some(r=>r.templated)?t('Rows, units and reference values come from each test\'s report template (Manage tests). Type each result; rows left empty are not printed. A number is flagged against the reference value for the patient\'s sex; words such as Negative are printed as typed.'):t('Record each parameter as a numeric or text (qualitative) result. Units and reference limits are optional: enter only limits your laboratory has defined, on one or both sides. Flags are calculated only from limits you enter. No clinical limits are prefilled.')}</p></div>
     {order.tests.filter(tx=>rows.some(r=>r.templated&&r.testId===tx.id)).map(tx=><section key={tx.id} className="template-entry">
      <h4>{testName(tx.id)}</h4>
      <div className="tablewrap"><table className="table compact sale-lines"><thead><tr><th>{t('Investigation')}</th><th>{t('Result')}</th><th>{t('Unit')}</th><th>{t('Reference value')}</th></tr></thead>
       <tbody>{rows.map((r,i)=>r.templated&&r.testId===tx.id?<React.Fragment key={i}>
        {r.section&&!(rows[i-1]?.templated&&rows[i-1].testId===r.testId&&rows[i-1].section===r.section)&&<tr className="section-row"><th colSpan={4}>{r.section}</th></tr>}
        <tr><td>{r.parameter}</td><td><input aria-label={t('Result for {name}',{name:r.parameter})} maxLength={200} value={r.value} onChange={e=>update(i,{value:e.target.value})}/></td><td>{r.unit||'—'}</td><td className="pre-line">{r.reference||'—'}</td></tr>
       </React.Fragment>:null)}</tbody></table></div>
     </section>)}
     {rows.map((r,i)=>r.templated?null:<fieldset className="result-entry" key={i}><legend>{t('Parameter {n}',{n:extraNo(i)})}</legend>
      <div className="result-fields">
       <label>{t('Investigation')}<select aria-label={t('Investigation {n}',{n:extraNo(i)})} value={r.testId} onChange={e=>update(i,{testId:e.target.value})}>{order.tests.map(tx=><option key={tx.id} value={tx.id}>{tx.name}</option>)}</select></label>
       <label>{t('Parameter name')}<input required maxLength={80} aria-label={t('Parameter name {n}',{n:extraNo(i)})} value={r.parameter} onChange={e=>update(i,{parameter:e.target.value})} placeholder={t('Measured parameter')}/></label>
       <label>{t('Result type')}<select aria-label={t('Result type {n}',{n:extraNo(i)})} value={r.type} onChange={e=>update(i,{type:e.target.value,value:'',low:'',high:''})}><option value="numeric">{t('Numeric')}</option><option value="text">{t('Text (qualitative)')}</option></select></label>
      </div>
      <div className="measurement-fields">
       <label>{t('Result')}<input required aria-label={t('Result {n}',{n:extraNo(i)})} type={r.type==='text'?'text':'number'} step="any" maxLength={r.type==='text'?200:undefined} value={r.value} onChange={e=>update(i,{value:e.target.value})}/></label>
       <label>{t('Unit (optional)')}<input aria-label={t('Unit {n}',{n:extraNo(i)})} type="text" maxLength={40} value={r.unit} onChange={e=>update(i,{unit:e.target.value})}/></label>
       {r.type==='numeric'?<>
        <label>{t('Lower limit (optional)')}<input aria-label={t('Lower limit {n}',{n:extraNo(i)})} type="number" step="any" value={r.low} onChange={e=>update(i,{low:e.target.value})}/></label>
        <label>{t('Upper limit (optional)')}<input aria-label={t('Upper limit {n}',{n:extraNo(i)})} type="number" step="any" value={r.high} onChange={e=>update(i,{high:e.target.value})}/></label>
       </>:<p className="muted" style={{gridColumn:'span 2',alignSelf:'end',fontSize:11}}>{t('Text results are not flagged. Reference limits apply to numeric results only.')}</p>}
      </div>
      {rows.length>1&&<button type="button" className="remove-row" onClick={()=>{setRows(rows.filter((_,j)=>j!==i));setDirty(true);setConfirm(false);}}>{t('Remove parameter')}</button>}
     </fieldset>)}
     <button type="button" className="secondary add-parameter" disabled={rows.length>=100||busy} onClick={()=>{setRows([...rows,blankRow(order.tests[0].id)]);setDirty(true);setConfirm(false);}}><Icon name="plus" size={16}/>{t('Add parameter')}</button>
     <label className="report-notes">{t('Notes on the report')} <span className="optional">{t('Optional')}</span><textarea rows={2} maxLength={500} value={notes} onChange={e=>{setNotes(e.target.value);setDirty(true);setConfirm(false);}}/></label>
     {confirm?<div className="review-confirm"><h3>{t('Submit these results for review?')}</h3><p>{t('Check all values, units and any reference limits. After submission, results can only be changed if the reviewer returns them for correction.')}</p><div className="actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setConfirm(false)}>{t('Keep editing')}</button><button type="button" className="primary" disabled={busy} onClick={()=>mutate(()=>api('orders/'+order.id+'/results',{results:rows.filter(r=>!r.templated||r.value.trim()).map(r=>toPayload(r,patient?.sex)),notes},'PUT'),t('Results submitted for review.'))}>{busy?t('Submitting…'):t('Confirm submission')}</button></div></div>:<div className="dialog-actions"><small>{t('Include all parameters required by your laboratory.')}</small><button className="primary" disabled={busy}>{t('Submit for review')}<Icon name="arrow" size={16}/></button></div>}
    </form>}
    {showReport&&<section className="report-area" id="print-report"><div className="print-heading"><h2>{organizationName}</h2><p>{t('Laboratory results · {number}',{number:order.number})}</p><h3>{order.patientName}</h3><p>{patient?.mrn} · {ageText(patient)} · {patient?.sex}</p></div>{demo&&<div className="demo-report">{t('DEMONSTRATION REPORT · FICTIONAL DATA · NOT FOR CLINICAL USE')}</div>}<div className="result-summary"><h3>{order.status==='Verified'?t('Verified results'):t('Results awaiting review')}</h3><span>{t('{n} flagged',{n:order.results.filter(isAbnormal).length})}</span></div><div className="tablewrap"><table className="results-table"><thead><tr><th>{t('Parameter / investigation')}</th><th>{t('Result')}</th><th>{t('Unit')}</th><th>{t('Reference')}</th><th>{t('Flag')}</th></tr></thead><tbody>{order.results.map((r,i)=><tr key={i}><td><strong>{r.parameter}</strong><small>{order.tests.find(tx=>tx.id===r.testId)?.name}</small></td><td className={isAbnormal(r)?'abnormal-number':''}>{r.value}</td><td>{r.unit||'—'}</td><td className={r.reference?'pre-line':hasLimit(r.low)||hasLimit(r.high)?'':'muted'}>{r.reference||referenceText(r)}</td><td>{r.flag?<span className={'result-flag '+(isAbnormal(r)?'abnormal':'normal')}>{r.flag}</span>:<span className="muted">{t('Not flagged')}</span>}</td></tr>)}</tbody></table></div><div className="report-signoff"><p>{t('Entered by')} <strong>{order.submittedBy}</strong> · {date(order.submittedAt)}</p>{order.status==='Verified'&&<p>{t('Verified by')} <strong>{order.verifiedBy}</strong> · {date(order.verifiedAt)}</p>}<p>{t('Flags compare each result only with the reference limits entered with this order. No automated interpretation is provided.')}</p></div></section>}
    {order.status==='Review'&&!can('results.review')&&<p className="callout">{t('Awaiting review by a doctor or administrator.')}</p>}
    {order.status==='Review'&&can('results.review')&&(returning
     ?<form className="review-confirm" onSubmit={e=>{e.preventDefault();if(reason.trim())mutate(()=>api('orders/'+order.id+'/return',{reason}),t('Results returned for correction.'),updated=>{setRows(rowsFrom(updated,catalog));setNotes(updated.reportNotes||'');});}}><h3>{t('Return results for correction')}</h3><p>{t('The order goes back to processing so the results can be corrected and resubmitted. The submitted values and your reason are kept in the activity history.')}</p><label>{t('Reason for correction (required)')}<input required autoFocus maxLength={500} value={reason} onChange={e=>{setReason(e.target.value);setDirty(true);}} placeholder={t('What needs to be corrected?')}/></label><div className="actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{setReturning(false);setReason('');}}>{t('Cancel')}</button><button className="primary" disabled={busy||!reason.trim()}>{busy?t('Returning…'):t('Return to processing')}</button></div></form>
     :<div className="review-confirm"><h3>{t('Review before verification')}</h3><p>{t('Confirm patient identity, each result and any reference limits entered. Verification records who verified and locks this report. If anything needs changing, return the results for correction instead.')}</p><label className="check-label"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>{t('I have reviewed the patient and all entered results.')}</label><div className="actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{setReturning(true);setReviewed(false);}}>{t('Return for correction')}</button><button type="button" className="primary" disabled={!reviewed||busy} onClick={()=>mutate(()=>api('orders/'+order.id+'/verify',{}),t('Report verified and locked.'))}><Icon name="shield" size={17}/>{busy?t('Verifying…'):t('Verify and lock report')}</button></div></div>)}
    {order.status==='Verified'&&<div className="dialog-actions"><span className="verified-note"><Icon name="shield" size={17}/>{t('Verified · read-only')}</span><div className="actions print-actions"><button type="button" className="secondary" disabled={!!printing} onClick={()=>printReport('slip')}><Icon name="print" size={17}/>{printing==='slip'?t('Preparing…'):t('Print 80 mm slip')}</button><button type="button" className="primary" disabled={!!printing} onClick={()=>printReport('a4')}><Icon name="print" size={17}/>{printing==='a4'?t('Preparing…'):t('Print A4 report')}</button></div></div>}
   </>}
  </div>
 </Dialog>;
}
