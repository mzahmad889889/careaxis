import React,{useState} from 'react';
import {api,Icon,Dialog,Empty,Badge,PageHeader,Tabs,TabPanel,money,date,ageText,useCan} from './ui.jsx';
import {branchOf,isHere} from './branch.js';
import {t,plural} from './i18n.js';
import {useLoad} from './resources.js';
import {LoadGate,SearchField,NoMatch,useDraft,useResume,DraftNote,DraftStatus} from './states.jsx';
import DentalChart from './DentalChart.jsx';
import {isDentist} from './doctorCategories.jsx';

const medLabel=m=>[m.name,m.strength,m.form].filter(Boolean).join(' · ');
const sexLabel=s=>s?t(s):'';

function SuggestionStatus({s}){
 const cls=s.status==='Done'?'badge-success':s.status==='Cancelled'?'badge-neutral':'badge-warning';
 return <span className={'badge '+cls}>{t(s.status==='Pending'?'Pending':s.status==='Done'?'Done':'Cancelled')}</span>;
}

// Doctor's suggestion: tests from the catalog and medicines from stock or typed in, each with the
// doctor's own instructions. Nothing is prefilled.
export function SuggestDialog({patient,catalog,medicines,onClose,onSaved}){
 const tests=catalog.filter(x=>x.active),stock=medicines.filter(m=>m.active);
 const blank=()=>({key:Math.random(),medicineId:'',name:'',quantity:'',instructions:''});
 const [chosen,setChosen]=useState([]),[query,setQuery]=useState(''),[lines,setLines]=useState([]),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dirty,setDirty]=useState(false);
 const draft=useDraft('suggest:'+patient.id,{chosen,lines,note},dirty,d=>{setChosen(d.chosen);setLines(d.lines);setNote(d.note);setDirty(true);});
 const close=()=>{draft.done();onClose();};
 const matching=tests.filter(x=>(x.name+' '+x.department).toLowerCase().includes(query.trim().toLowerCase()));
 const update=(key,changes)=>{setDirty(true);setLines(ls=>ls.map(l=>l.key===key?{...l,...changes}:l));};
 const filled=lines.filter(l=>l.medicineId&&l.medicineId!=='other'||l.medicineId==='other'&&l.name.trim());
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  try{
   const medicinesOut=filled.map(l=>({...(l.medicineId==='other'?{name:l.name.trim()}:{medicineId:l.medicineId}),...(l.quantity?{quantity:Number(l.quantity)}:{}),...(l.instructions.trim()?{instructions:l.instructions.trim()}:{})}));
   const s=await api(`patients/${patient.id}/suggestions`,{testIds:chosen,medicines:medicinesOut,...(note.trim()?{note:note.trim()}:{})});draft.done();onSaved(s);
  }catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={t('Suggest tests and medicines')} description={`${patient.name} · ${patient.mrn}`} onClose={close} dirty={dirty} busy={busy} wide>
  <form className="form" onSubmit={submit}>
   <DraftNote draft={draft} onDiscard={()=>{draft.again();setChosen([]);setLines([]);setNote('');setDirty(false);}}/>
   <div className="picker-head"><strong>{t('Lab tests')}</strong><span className="muted">{plural(chosen.length,'{n} selected','{n} selected')}</span></div>
   {!tests.length?<div className="callout">{t('No active tests in the test list.')}</div>:<>
    <SearchField label={t('Search tests')} placeholder={t('Search tests or departments')} value={query} onChange={setQuery}/>
    {!matching.length?<NoMatch title={t('No tests found')} query={query.trim()} onClear={()=>setQuery('')}/>:<div className="choice-list short">{matching.map(x=><label key={x.id} className={'choice'+(chosen.includes(x.id)?' chosen':'')}><input type="checkbox" checked={chosen.includes(x.id)} onChange={e=>{setDirty(true);setChosen(e.target.checked?[...chosen,x.id]:chosen.filter(id=>id!==x.id));}}/><span><strong>{x.name}</strong><small>{x.department} · {x.sample}</small></span></label>)}</div>}
   </>}
   <div className="picker-head"><strong>{t('Medicines')}</strong><span className="muted">{t('Write quantity and instructions as you would on a prescription.')}</span></div>
   {lines.map((l,i)=><div key={l.key} className="suggest-line">
    <label>{t('Medicine')}<select required value={l.medicineId} onChange={e=>update(l.key,{medicineId:e.target.value})}><option value="" disabled>{t('Choose medicine')}</option>{stock.map(m=><option key={m.id} value={m.id}>{medLabel(m)}{m.stock<=0?` (${t('out of stock')})`:''}</option>)}<option value="other">{t('Other (not in stock list)…')}</option></select></label>
    {l.medicineId==='other'&&<label>{t('Medicine name')}<input required minLength={2} maxLength={120} value={l.name} onChange={e=>update(l.key,{name:e.target.value})}/></label>}
    <label className="qty-label">{t('Quantity')} <span className="optional">{t('Optional')}</span><input type="number" min="1" max="10000" step="1" value={l.quantity} onChange={e=>update(l.key,{quantity:e.target.value})}/></label>
    <label className="grow">{t('Instructions')} <span className="optional">{t('Optional')}</span><input maxLength={200} value={l.instructions} onChange={e=>update(l.key,{instructions:e.target.value})}/></label>
    <button type="button" className="ghost icon" aria-label={t('Remove medicine {n}',{n:i+1})} onClick={()=>{setDirty(true);setLines(ls=>ls.filter(x=>x.key!==l.key));}}><Icon name="close" size={14}/></button>
   </div>)}
   <button type="button" className="secondary small" disabled={lines.length>=30} onClick={()=>setLines(ls=>[...ls,blank()])}><Icon name="plus" size={14}/>{t('Add medicine')}</button>
   <label>{t('Note for the laboratory and pharmacy')} <span className="optional">{t('Optional')}</span><textarea rows={2} maxLength={500} value={note} onChange={e=>{setDirty(true);setNote(e.target.value);}}/></label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><DraftStatus draft={draft}/><button type="button" className="secondary" onClick={close} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||(!chosen.length&&!filled.length)||filled.length!==lines.length}>{busy?t('Saving…'):t('Send suggestion')}</button></div>
  </form>
 </Dialog>;
}

function CancelSuggestionDialog({suggestion,onClose,onSaved}){
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{onSaved(await api(`suggestions/${suggestion.id}/cancel`,{reason}));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title={t('Cancel suggestion')} description={suggestion.patientName} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <label>{t('Reason')} <span className="optional">{t('Optional')}</span><input maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Keep it')}</button><button className="danger" disabled={busy}>{busy?t('Saving…'):t('Cancel suggestion')}</button></div>
  </form>
 </Dialog>;
}

/** One suggestion with the actions the signed-in role can take on it. */
export function SuggestionCard({s,showPatient,onOrder,onDispense,onCancel,onOpenPatient}){
 const can=useCan(),pending=s.status==='Pending';
 return <article className={'suggestion'+(pending?'':' done')}>
  <header>
   <span className="suggestion-type"><Icon name={s.type==='tests'?'lab':'pill'} size={16}/>{s.type==='tests'?t('Suggested tests'):t('Suggested medicines')}</span>
   <SuggestionStatus s={s}/>
  </header>
  {showPatient&&<p className="suggestion-patient"><button className="link strong" onClick={()=>onOpenPatient(s.patientId)}>{s.patientName}</button> <span className="mono muted">{s.mrn}</span></p>}
  {s.type==='tests'?<ul className="plain">{s.tests.map(x=><li key={x.id}><strong>{x.name}</strong>{x.sample&&<span className="muted"> · {x.sample}</span>}</li>)}</ul>
  :<ul className="plain">{s.medicines.map(m=><li key={m.id}><strong>{[m.name,m.strength].filter(Boolean).join(' ')}</strong>{m.form&&<span className="muted"> · {m.form}</span>}{m.quantity&&<span> · {t('Qty {n}',{n:m.quantity})}</span>}{!m.medicineId&&<span className="badge badge-neutral">{t('Not in stock list')}</span>}{m.instructions&&<span className="sub">{m.instructions}</span>}</li>)}</ul>}
  {s.note&&<p className="suggestion-note">{s.note}</p>}
  <footer>
   <span className="muted">{s.createdByName} · {date(s.createdAt)}{s.status==='Done'&&(s.orderNumber||s.saleNumber)?` · ${s.orderNumber||s.saleNumber}`:''}{s.status==='Cancelled'&&s.cancelReason?` · ${s.cancelReason}`:''}</span>
   {pending&&<span className="row-actions">
    {s.type==='tests'&&can('orders.create')&&<button className="primary small" onClick={()=>onOrder(s)}>{t('Create lab order')}</button>}
    {s.type==='medicines'&&can('sales.create')&&<button className="primary small" onClick={()=>onDispense(s)}>{t('Dispense')}</button>}
    {can('suggestions.create')&&<button className="ghost" onClick={()=>onCancel(s)}>{t('Cancel')}</button>}
   </span>}
  </footer>
 </article>;
}

function ResultsTable({results}){
 return <div className="tablewrap"><table className="table compact"><thead><tr><th>{t('Parameter')}</th><th>{t('Result')}</th><th>{t('Unit')}</th><th>{t('Reference limits')}</th><th>{t('Flag')}</th></tr></thead>
  <tbody>{results.map((r,i)=><tr key={i}><td>{r.parameter}</td><td><strong>{String(r.value)}</strong></td><td>{r.unit||'—'}</td><td className="nowrap">{r.low===null&&r.high===null?'—':`${r.low??''} – ${r.high??''}`}</td><td>{r.flag?<span className={'flag '+(r.flag==='Within range'?'ok':'out')}>{t(r.flag)}</span>:'—'}</td></tr>)}</tbody></table></div>;
}

export default function PatientProfile({role,patientId,doctors,catalog,medicines,go,notify,onOpenOrder,onNewOrder,onSell,onRecordChanged}){
 const can=useCan();
 const [tab,setTab]=useState(''),[suggesting,setSuggesting]=useState(false),[cancelling,setCancelling]=useState(null);
 const load=useLoad(()=>api(`patients/${patientId}/record`),[patientId]),record=load.data;
 const reload=()=>{load.retry();onRecordChanged?.();};
 useResume('suggest:'+patientId,()=>can('suggestions.create')&&setSuggesting(true));
 if(load.status===404)return <Empty icon="users" title={t('Patient not available')} detail={t('This patient does not exist or is not assigned to you.')} action={t('All patients')} onAction={()=>go('patients')}/>;
 if(!record)return <LoadGate load={load} title={t('The patient record could not be loaded')}/>;
 const p=record.patient,doctor=doctors.find(d=>d.id===p.doctorId);
 const pending=(record.suggestions||[]).filter(s=>s.status==='Pending').length;
 const tabs=[record.orders&&['lab',t('Lab tests'),record.orders.length],['pharmacy',t('Medicines dispensed'),record.sales.length],record.suggestions&&['suggestions',t('Suggestions'),pending||undefined],isDentist(doctor)&&['dental',t('Dental')]].filter(Boolean);
 const current=tabs.some(([k])=>k===tab)?tab:(pending&&record.suggestions?'suggestions':isDentist(doctor)?'dental':tabs[0][0]);
 const details=[[t('Guardian / relative'),p.guardianName],[t('Phone'),p.phone],[t('WhatsApp'),p.whatsapp],[t('Email'),p.email],[t('Address'),p.address],[t('CNIC'),p.cnic],[t('Passport'),p.passport],[t('Date of birth'),p.dob],[t('Registered'),date(p.createdAt)]].filter(([,v])=>v);
 return <>
  <PageHeader title={p.name} description={`${p.mrn} · ${ageText(p)} · ${sexLabel(p.sex)}${p.archived?' · '+t('Archived'):''}`}>
   {can('suggestions.create')&&!p.archived&&<button className="primary" onClick={()=>setSuggesting(true)}><Icon name="plus" size={16}/>{t('Suggest tests / medicines')}</button>}
   {can('orders.create')&&!p.archived&&<button className="secondary" onClick={()=>onNewOrder({presetPatient:p.id})}><Icon name="lab" size={16}/>{t('Lab order')}</button>}
   {can('sales.create')&&!p.archived&&<button className="secondary" onClick={()=>onSell({patientId:p.id})}><Icon name="pill" size={16}/>{t('Pharmacy sale')}</button>}
   {can('patients.edit')&&<button className="secondary" onClick={()=>go('patients/edit/'+p.id)}><Icon name="edit" size={16}/>{t('Edit')}</button>}
  </PageHeader>
  {load.error&&<LoadGate load={load} title={t('The patient record could not be refreshed')}/>}
  <section className="card pad profile-details">
   <div className="profile-doctor"><Icon name="doctor" size={18}/><span>{t('Doctor')}</span><strong>{doctor?doctor.name:p.doctorId?t('Unknown'):t('Not assigned')}</strong></div>
   <dl>{details.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  </section>
  <Tabs id="history" label={t('Patient history')} value={current} onChange={setTab} tabs={tabs}/>
  <TabPanel id="history" value={current}>
  {current==='lab'&&(!record.orders.length?<section className="card"><Empty icon="lab" title={t('No lab tests yet')} detail={t('Lab orders for this patient appear here with their results.')}/></section>
   :<div className="history-list">{record.orders.map(o=><section key={o.id} className="card pad history-item">
    <header><div><strong className="mono">{o.number}</strong><span className="muted"> · {date(o.createdAt)}{branchOf(o)&&<> · {branchOf(o).name}</>}</span></div><Badge status={o.status}/></header>
    <p>{o.tests.map(x=>x.name).join(', ')}</p>
    {o.results?.length>0&&['Review','Verified'].includes(o.status)&&<>{o.status==='Review'&&<p className="hint">{t('Awaiting review — not yet verified.')}</p>}<ResultsTable results={o.results}/></>}
    {(role==='doctor'||isHere(o))&&<div className="history-actions"><button className="ghost strong" onClick={()=>onOpenOrder(o)}>{t('Open order')}</button></div>}
   </section>)}</div>)}
  {current==='pharmacy'&&(!record.sales.length?<section className="card"><Empty icon="pill" title={t('No medicines dispensed yet')} detail={t('Pharmacy sales for this patient appear here.')}/></section>
   :<div className="history-list">{record.sales.map(s=><section key={s.id} className="card pad history-item">
    <header><div><strong className="mono">{s.number}</strong><span className="muted"> · {date(s.createdAt)}{branchOf(s)&&<> · {branchOf(s).name}</>}</span></div>{s.total!==undefined&&<strong>{money(s.total)}</strong>}</header>
    <ul className="plain">{s.items.map(i=><li key={i.medicineId}>{i.quantity} × {[i.name,i.strength].filter(Boolean).join(' ')}{i.form&&<span className="muted"> · {i.form}</span>}{i.lineTotal!==undefined&&<span className="muted"> · {money(i.lineTotal)}</span>}</li>)}</ul>
   </section>)}</div>)}
  {current==='suggestions'&&(!record.suggestions.length?<section className="card"><Empty icon="report" title={t('No suggestions yet')} detail={can('suggestions.create')?t('Suggest tests and medicines for the laboratory and pharmacy.'):t('Tests and medicines suggested by the doctor appear here.')} action={can('suggestions.create')&&!p.archived?t('Suggest tests / medicines'):undefined} onAction={()=>setSuggesting(true)}/></section>
   :<div className="history-list">{record.suggestions.map(s=><SuggestionCard key={s.id} s={s} onOrder={x=>onNewOrder({presetPatient:p.id,presetTests:x.tests.map(y=>y.id),suggestion:x,onDone:reload})} onDispense={x=>onSell({patientId:p.id,suggestion:x})} onCancel={setCancelling}/>)}</div>)}
  {current==='dental'&&<DentalChart key={p.id} patient={p} notify={notify}/>}
  </TabPanel>
  {suggesting&&<SuggestDialog patient={p} catalog={catalog} medicines={medicines} onClose={()=>setSuggesting(false)} onSaved={()=>{setSuggesting(false);setTab('suggestions');reload();notify(t('Suggestion sent.'));}}/>}
  {cancelling&&<CancelSuggestionDialog suggestion={cancelling} onClose={()=>setCancelling(null)} onSaved={()=>{setCancelling(null);reload();notify(t('Suggestion cancelled.'));}}/>}
 </>;
}
