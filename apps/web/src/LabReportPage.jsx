import React,{useMemo,useRef,useState} from 'react';
import {api,Icon,PageHeader,Badge,ageText,money,useCan} from './ui.jsx';
import {TemplateFields,templatePayload,printOrderReport} from './labEntry.jsx';
import {t} from './i18n.js';
import {SearchField,NoMatch,useDraft,DraftNote,DraftStatus} from './states.jsx';

const localNow=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const keyOf=r=>[r.testId,r.section,r.parameter].join('|');
const newId=()=>{if(crypto.randomUUID)return crypto.randomUUID();const b=crypto.getRandomValues(new Uint8Array(16)),h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};

// Patient → test → results → print, on one screen. Saved as a normal lab order. Doctors and administrators
// verify here; a report saved by others prints marked "Awaiting verification".
export default function LabReportPage({patients,doctors,catalog,packages,organizationName,demo,preset,onSaved,onOpenOrder,notify}){
 const can=useCan(),reviewer=can('results.review');
 const [patientId,setPatientId]=useState(preset?.patientId||''),[patientQuery,setPatientQuery]=useState(''),[tests,setTests]=useState(preset?.testId?[preset.testId]:[]),[packs,setPacks]=useState(preset?.packageId?[preset.packageId]:[]),[query,setQuery]=useState('');
 const [values,setValues]=useState({}),[notes,setNotes]=useState(''),[sampleLabel,setSampleLabel]=useState(''),[collectedAt,setCollectedAt]=useState(localNow),[checked,setChecked]=useState(false);
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[saved,setSaved]=useState(null);
 const requestId=useRef(newId());
 // Any edit makes it a new request; pressing the button twice without edits stays one report.
 const edit=fn=>{requestId.current=newId();setChecked(false);setError('');fn();};
 const patient=patients.find(p=>p.id===patientId);
 const draft=useDraft(`report:${preset?.patientId||''}:${preset?.testId||''}:${preset?.packageId||''}`,{requestId:requestId.current,patientId,tests,packs,values,notes,sampleLabel,collectedAt},!saved&&!!(patientId!==(preset?.patientId||'')||Object.values(values).some(v=>v.trim())||notes||sampleLabel),d=>{requestId.current=d.requestId;setPatientId(d.patientId);setTests(d.tests);setPacks(d.packs);setValues(d.values);setNotes(d.notes);setSampleLabel(d.sampleLabel);setCollectedAt(d.collectedAt);});
 const pq=patientQuery.trim().toLowerCase();
 const shownPatients=useMemo(()=>[...patients].reverse().filter(p=>p.id===patientId||!pq||[p.name,p.mrn,p.phone].filter(Boolean).join(' ').toLowerCase().includes(pq)).slice(0,200),[patients,pq,patientId]);
 const active=catalog.filter(x=>x.active),byId=id=>catalog.find(x=>x.id===id);
 const usablePacks=packages.filter(p=>p.active&&p.testIds.length&&p.testIds.every(id=>byId(id)?.active));
 const chosenPacks=usablePacks.filter(p=>packs.includes(p.id)),included=new Set(chosenPacks.flatMap(p=>p.testIds));
 const single=tests.filter(id=>!included.has(id)&&byId(id)?.active);
 const chosen=[...included,...single].map(byId).filter(Boolean);
 const rows=chosen.flatMap(tx=>(tx.template?.sections||[]).flatMap(s=>s.rows.map(r=>({testId:tx.id,section:s.name,parameter:r.parameter,reference:r.reference,unit:r.unit})))).map((r,index)=>({...r,index,value:values[keyOf(r)]||''}));
 const missingTemplate=chosen.filter(tx=>!tx.template),empty=chosen.filter(tx=>tx.template&&!rows.some(r=>r.testId===tx.id&&r.value.trim()));
 const total=chosenPacks.reduce((s,p)=>s+(p.price||0),0)+single.reduce((s,id)=>s+(byId(id).price||0),0);
 const unpriced=[...chosenPacks.filter(p=>!Number.isInteger(p.price)),...single.map(byId).filter(x=>!Number.isInteger(x.price))].map(x=>x.name);
 const ready=patient&&chosen.length>0&&!missingTemplate.length&&!empty.length&&(!reviewer||checked);
 const match=s=>s.toLowerCase().includes(query.trim().toLowerCase());
 const toggle=(setter,id)=>edit(()=>setter(l=>l.includes(id)?l.filter(x=>x!==id):[...l,id]));

 const print=async(order,kind)=>{setBusy(kind);setError('');try{await printOrderReport({kind,order,patient:patients.find(p=>p.id===order.patientId),doctors,catalog,organizationName,demo});}catch(e){setError(e.message);}finally{setBusy('');}};
 const save=async kind=>{
  setBusy(kind);setError('');
  try{
   const order=await api('lab-reports',{requestId:requestId.current,patientId,testIds:single,packageIds:chosenPacks.map(p=>p.id),results:rows.filter(r=>r.value.trim()).map(r=>templatePayload(r,patient.sex)),notes,sampleLabel,collectedAt:new Date(collectedAt).toISOString(),...(reviewer?{verify:true}:{})});
   draft.again();setSaved(order);onSaved(order);notify(order.status==='Verified'?t('Report {number} verified.',{number:order.number}):t('Report {number} saved. Awaiting verification.',{number:order.number}));
   window.scrollTo({top:0});await print(order,kind);
  }catch(e){setError(e.message);}finally{setBusy('');}
 };
 const restart=()=>{draft.again();requestId.current=newId();setSaved(null);setPatientId('');setTests([]);setPacks([]);setValues({});setNotes('');setSampleLabel('');setCollectedAt(localNow());setChecked(false);setError('');};

 if(saved)return <>
  <PageHeader title={t('Test report')} description={`${saved.number} · ${saved.patientName}`}/>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card pad form" role="status">
   <div className="card-head-inline"><h2 className="card-title">{saved.status==='Verified'?t('Verified and locked'):t('Saved, awaiting verification')}</h2><Badge status={saved.status}/></div>
   <p>{saved.tests.map(x=>x.template?.title||x.name).join(' · ')}</p>
   {saved.status!=='Verified'&&<p className="callout warn">{t('This prints marked "Awaiting verification". A doctor or administrator verifies it under Reports.')}</p>}
   {saved.unpriced?.length>0&&<p className="hint">{t('Billed Rs. 0 because no price is set: {names}',{names:saved.unpriced.join(', ')})}</p>}
   <div className="form-actions start"><button className="primary" disabled={!!busy} onClick={()=>print(saved,'a4')}><Icon name="print" size={16}/>{busy==='a4'?t('Preparing…'):t('Print A4 report')}</button><button className="secondary" disabled={!!busy} onClick={()=>print(saved,'slip')}><Icon name="print" size={16}/>{busy==='slip'?t('Preparing…'):t('Print 80 mm slip')}</button><button className="secondary" onClick={()=>onOpenOrder(saved)}>{t('Open order')}</button><button className="secondary" onClick={restart}><Icon name="plus" size={16}/>{t('New report')}</button></div>
  </section>
 </>;
 return <>
  <PageHeader title={t('Test report')} description={t('Choose the patient and the test, type the results, then print.')}/>
  <DraftNote draft={draft} onDiscard={restart}/>
  <div className="lab-report">
   <section className="card pad form">
    <h2 className="card-title">{t('1. Patient')}</h2>
    <SearchField label={t('Search patients')} placeholder={t('Name, MR number or phone')} value={patientQuery} onChange={setPatientQuery}/>
    <label>{t('Patient')}<select value={patientId} onChange={e=>edit(()=>setPatientId(e.target.value))}><option value="">{t('Choose a registered patient')}</option>{shownPatients.map(p=><option key={p.id} value={p.id}>{p.name} · {p.mrn}</option>)}</select>{pq&&!shownPatients.some(p=>p.id!==patientId)&&<small className="field-error" role="status">{t('No patients found for “{query}”.',{query:patientQuery.trim()})}</small>}</label>
    {patient&&<dl className="facts"><div><dt>{t('Patient')}</dt><dd><strong>{patient.name}</strong></dd></div><div><dt>{t('Age / gender')}</dt><dd>{ageText(patient)} / {t(patient.sex)}</dd></div><div><dt>{t('MR number')}</dt><dd className="mono">{patient.mrn}</dd></div><div><dt>{t('Doctor')}</dt><dd>{doctors.find(d=>d.id===patient.doctorId)?.name||t('Not assigned')}</dd></div></dl>}
    <div className="form-row"><label>{t('Sample collected on')}<input type="datetime-local" required value={collectedAt} max={localNow()} onChange={e=>edit(()=>setCollectedAt(e.target.value))}/></label><label>{t('Sample ID')} <span className="optional">{t('Optional')}</span><input maxLength={30} value={sampleLabel} onChange={e=>edit(()=>setSampleLabel(e.target.value))}/></label></div>
   </section>
   <section className="card pad form">
    <h2 className="card-title">{t('2. Test')}</h2>
    <SearchField label={t('Search tests')} placeholder={t('Search tests or packages')} value={query} onChange={setQuery}/>
    {query.trim()&&!usablePacks.some(p=>match(p.name+' '+p.testIds.map(id=>byId(id).name).join(' ')))&&!active.some(x=>match(x.name+' '+x.department))&&<NoMatch title={t('No tests or packages found')} query={query.trim()} onClear={()=>setQuery('')}/>}
    <div className="choice-list">
     {usablePacks.filter(p=>match(p.name+' '+p.testIds.map(id=>byId(id).name).join(' '))).map(p=><label key={p.id} className={'choice'+(packs.includes(p.id)?' chosen':'')}><input type="checkbox" checked={packs.includes(p.id)} onChange={()=>toggle(setPacks,p.id)}/><span><strong>{p.name}</strong><small>{t('Package')} · {p.testIds.map(id=>byId(id).name).join(' · ')}</small></span></label>)}
     {active.filter(x=>match(x.name+' '+x.department)).map(x=>{const inPack=included.has(x.id);return <label key={x.id} className={'choice'+(inPack||tests.includes(x.id)?' chosen':'')}><input type="checkbox" disabled={inPack} checked={inPack||tests.includes(x.id)} onChange={()=>toggle(setTests,x.id)}/><span><strong>{x.name}</strong><small>{inPack?t('In package'):x.template?.title||t('No report template')}</small></span></label>;})}
    </div>
   </section>
  </div>
  <section className="card pad form">
   <h2 className="card-title">{t('3. Results')}</h2>
   {!chosen.length?<p className="muted">{t('Choose a test to see its result fields.')}</p>:<>
    <p className="hint">{t('Rows left empty are not printed. A number is marked ↑ or ↓ against the reference value for the patient\'s sex; words such as Negative are printed as typed.')}</p>
    {missingTemplate.length>0&&<div className="callout warn">{t('No report template: {names}. Add one under Manage tests, or use a lab order.',{names:missingTemplate.map(x=>x.name).join(', ')})}</div>}
    {chosen.filter(tx=>tx.template).map(tx=><TemplateFields key={tx.id} title={tx.template.title} rows={rows.filter(r=>r.testId===tx.id)} sex={patient?.sex} onValue={(index,value)=>edit(()=>setValues(v=>({...v,[keyOf(rows[index])]:value})))}/>)}
    <label className="report-notes">{t('Notes on the report')} <span className="optional">{t('Optional')}</span><textarea rows={2} maxLength={500} value={notes} onChange={e=>edit(()=>setNotes(e.target.value))}/></label>
    <div className="sale-total"><span>{t('Order total')}</span><strong>{money(total)}</strong></div>
    {unpriced.length>0&&<p className="hint">{t('Billed Rs. 0 because no price is set: {names}',{names:unpriced.join(', ')})}</p>}
    {reviewer?<label className="check-label"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>{t('I have checked the patient and every result. Saving verifies and locks this report.')}</label>:<p className="callout">{t('This prints marked "Awaiting verification". A doctor or administrator verifies it under Reports.')}</p>}
   </>}
   {!patient&&chosen.length>0&&<p className="field-error">{t('Choose a patient.')}</p>}
   {patient&&empty.length>0&&<p className="hint">{t('Enter at least one result for {name}.',{name:empty.map(x=>x.template.title).join(', ')})}</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><DraftStatus draft={draft}/><button type="button" className="secondary" disabled={!ready||!collectedAt||!!busy} onClick={()=>save('slip')}><Icon name="print" size={16}/>{busy==='slip'?t('Saving…'):t('Save and print 80 mm slip')}</button><button type="button" className="primary" disabled={!ready||!collectedAt||!!busy} onClick={()=>save('a4')}><Icon name="print" size={16}/>{busy==='a4'?t('Saving…'):t('Save and print A4')}</button></div>
  </section>
 </>;
}
