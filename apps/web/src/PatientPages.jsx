import React,{useMemo,useState} from 'react';
import {api,Icon,PageHeader,ageText,todayISO,money} from './ui.jsx';
import VisitSlipDialog from './VisitSlip.jsx';
import {t} from './i18n.js';
import {useDraft,DraftNote,DraftStatus} from './states.jsx';

// --- Age helpers (mirror the server's calculation) ----------------------------------------------
export function ageFromDob(dob,today=todayISO()){
 const [by,bm,bd]=dob.split('-').map(Number),[ty,tm,td]=today.split('-').map(Number);
 let years=ty-by,months=tm-bm,days=td-bd;
 if(days<0){months--;days+=new Date(Date.UTC(ty,tm-1,0)).getUTCDate();}
 if(months<0){years--;months+=12;}
 return {years,months,days};
}
const approxBirth=(y,m,d)=>{const tx=new Date();tx.setFullYear(tx.getFullYear()-y);tx.setMonth(tx.getMonth()-m);tx.setDate(tx.getDate()-d);return tx.toLocaleDateString('en-GB',{month:'short',year:'numeric'});};
const norm=s=>s.trim().toLowerCase().replace(/\s+/g,' ');

function Section({icon,title,children,note}){
 return <section className="card form-section"><header><Icon name={icon} size={18}/><h2>{title}</h2>{note&&<span className="optional">{note}</span>}</header><div className="form-section-body">{children}</div></section>;
}

// One form for registering and editing. With `patient`, it edits that record (MR number and registration date stay fixed).
export function RegisterPatientPage({patients,doctors,patient,organization,notify,onRegistered,onUpdated,onNewOrder,onSell,onViewAll,onAddDoctor}){
 const editing=!!patient;
 const blank={name:'',sex:'',ageYears:'',ageMonths:'',ageDays:'',dob:'',phone:'',whatsapp:'',email:'',cnic:'',passport:'',guardianName:'',address:'',doctorId:''};
 const fromPatient=p=>({...blank,...Object.fromEntries(Object.keys(blank).map(k=>[k,p[k]===null||p[k]===undefined?'':String(p[k])])),ageYears:p.dob?'':String(p.ageYears??p.age??''),ageMonths:p.dob||!p.ageMonths?'':String(p.ageMonths),ageDays:p.dob||!p.ageDays?'':String(p.ageDays)});
 const [f,setF]=useState(()=>editing?fromPatient(patient):blank),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(null),[sameAsPhone,setSameAsPhone]=useState(()=>editing&&!!patient.whatsapp&&patient.whatsapp===patient.phone),[slip,setSlip]=useState(false);
 const set=(k,v)=>setF(prev=>({...prev,[k]:v}));
 const [start]=useState(()=>JSON.stringify([editing?fromPatient(patient):blank,sameAsPhone]));
 // A draft of an edit belongs to that version of the record: it is not offered once someone else changed it.
 const draft=useDraft(editing?`patient:edit:${patient.id}:${patient.updatedAt||''}`:'patient:new',{f,sameAsPhone},!saved&&JSON.stringify([f,sameAsPhone])!==start,d=>{setF({...blank,...d.f});setSameAsPhone(!!d.sameAsPhone);});
 const reset=()=>{draft.again();setF(editing?fromPatient(patient):blank);setSameAsPhone(JSON.parse(start)[1]);setError('');};
 const cancel=()=>{draft.done();onViewAll();};
 const derived=f.dob?ageFromDob(f.dob):null;
 const years=Number(f.ageYears||0),months=Number(f.ageMonths||0),days=Number(f.ageDays||0);
 const similar=useMemo(()=>{const n=norm(f.name);return n.length<3?[]:patients.filter(p=>p.id!==patient?.id&&(norm(p.name).includes(n)||n.includes(norm(p.name)))).slice(0,5);},[f.name,patients,patient]);
 const activeDoctors=doctors.filter(d=>d.active),chosenDoctor=doctors.find(d=>d.id===f.doctorId);
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  const body={name:f.name,sex:f.sex,phone:f.phone,whatsapp:sameAsPhone?f.phone:f.whatsapp,email:f.email,cnic:f.cnic,passport:f.passport,guardianName:f.guardianName,address:f.address,doctorId:f.doctorId||null,
   ...(f.dob?{dob:f.dob}:{ageYears:years,ageMonths:months,ageDays:days})};
  try{
   if(editing){const u=await api('patients/'+patient.id,body,'PUT');draft.done();onUpdated(u);return;}
   const {visit,...p}=await api('patients',body);draft.again();setSaved({...p,visit});setF(blank);setSameAsPhone(false);onRegistered(p);window.scrollTo({top:0});
  }
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 if(saved)return <>
  <PageHeader title={t('Patient registered')} description={`${saved.name} · ${saved.mrn}`}/>
  <div className="card pad success-panel" role="status">
   <div className="success-mark" aria-hidden="true"><Icon name="check" size={22}/></div>
   <div><h2>{saved.name}</h2><p className="muted">{t('MR number')} <strong className="mono">{saved.mrn}</strong> · {ageText(saved)} · {t(saved.sex)}{saved.doctorId?` · ${doctors.find(d=>d.id===saved.doctorId)?.name||''}`:''}</p>{saved.visit&&<p>{t('Doctor fee {amount} billed ({number}).',{amount:money(saved.visit.total),number:saved.visit.number})}</p>}</div>
  </div>
  <section className="card pad"><h2 className="card-title">{t('Next step')}</h2>
   <div className="next-actions">
    {saved.doctorId&&<button className="action-tile" onClick={()=>setSlip(true)}><Icon name="print" size={20}/><span><strong>{t('Doctor fee slip')}</strong><small>{saved.visit?t('Take the fee and print the slip'):t('Create a fee bill and print the slip')}</small></span></button>}
    <button className="action-tile" onClick={()=>onNewOrder(saved.id)}><Icon name="lab" size={20}/><span><strong>{t('Lab order')}</strong><small>{t('Order investigations for this patient')}</small></span></button>
    <button className="action-tile" onClick={()=>onSell(saved.id)}><Icon name="pill" size={20}/><span><strong>{t('Pharmacy sale')}</strong><small>{t('Dispense medicines')}</small></span></button>
    <button className="action-tile" onClick={()=>setSaved(null)}><Icon name="plus" size={20}/><span><strong>{t('Register another')}</strong><small>{t('Start a new registration')}</small></span></button>
    <button className="action-tile" onClick={onViewAll}><Icon name="back" size={20} data-dir=""/><span><strong>{t('All patients')}</strong><small>{t('Back to the patient list')}</small></span></button>
   </div>
  </section>
  {slip&&<VisitSlipDialog patient={saved} doctors={doctors} visit={saved.visit} organization={organization} notify={notify} onClose={()=>setSlip(false)}/>}
 </>;
 return <>
  <PageHeader title={editing?t('Edit patient'):t('Register patient')} description={editing?t('{mrn} · registered {date}',{mrn:patient.mrn,date:new Date(patient.createdAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}):t('Fields marked * are required.')}><button type="button" className="secondary" onClick={cancel}>{t('Cancel')}</button></PageHeader>
  <DraftNote draft={draft} onDiscard={reset}/>
  <form className="register-layout" onSubmit={submit} noValidate={false}>
   <div className="register-main">
    <Section icon="user" title={t('Personal information')}>
     <div className="form-row wide-first">
      <label>{t('Full name')} <span className="req" aria-hidden="true">*</span><input required minLength={2} maxLength={100} autoComplete="off" value={f.name} onChange={e=>set('name',e.target.value)} placeholder={t('Patient’s full name')}/></label>
      <label>{t('Gender')} <span className="req" aria-hidden="true">*</span><select required value={f.sex} onChange={e=>set('sex',e.target.value)}><option value="" disabled>{t('Select')}</option><option value="Female">{t('Female')}</option><option value="Male">{t('Male')}</option><option value="Other">{t('Other')}</option></select></label>
     </div>
     {similar.length>0&&<div className="callout warn" role="status"><strong>{similar.length>1?t('Possible existing patients'):t('Possible existing patient')}</strong><ul>{similar.map(p=><li key={p.id}>{p.name} · <span className="mono">{p.mrn}</span>{p.phone?` · ${p.phone}`:''} · {ageText(p)}</li>)}</ul><p>{t('Check these before registering the same person twice.')}</p></div>}
     <fieldset className="age-fieldset">
      <legend>{t('Age')} <span className="req" aria-hidden="true">*</span> <span className="optional">{t('enter years, months or days — or the date of birth')}</span></legend>
      <div className="age-grid">
       {[['ageYears','Years',120],['ageMonths','Months',11],['ageDays','Days',30]].map(([k,label,max])=><label key={k} className="addon"><input type="number" min="0" max={max} step="1" inputMode="numeric" aria-label={t('Age in '+label.toLowerCase())} disabled={!!f.dob} value={derived?derived[k.slice(3).toLowerCase()]:f[k]} onChange={e=>set(k,e.target.value)}/><span>{t(label)}</span></label>)}
       <label className="dob">{t('Date of birth')}<input type="date" max={todayISO()} value={f.dob} onChange={e=>set('dob',e.target.value)}/></label>
      </div>
      <p className="hint">{f.dob?t('Age is calculated from the date of birth. Clear the date to type the age instead.'):(years||months||days)?t('Born around {date}. The exact date of birth is not stored unless you enter it.',{date:approxBirth(years,months,days)}):t('For infants, use months or days.')}</p>
     </fieldset>
     <label>{t('Guardian / relative name')} <span className="optional">{t('Optional')}</span><input maxLength={100} value={f.guardianName} onChange={e=>set('guardianName',e.target.value)} placeholder={t('Father, husband or guardian')}/></label>
    </Section>
    <Section icon="doctor" title={t('Assigned doctor')} note={t('Optional')}>
     <label>{t('Doctor')}<select value={f.doctorId} onChange={e=>set('doctorId',e.target.value)}><option value="">{t('Not assigned')}</option>{editing&&chosenDoctor&&!chosenDoctor.active&&<option value={chosenDoctor.id} disabled>{chosenDoctor.name} {t('(inactive)')}</option>}{activeDoctors.map(d=><option key={d.id} value={d.id}>{d.name}{d.specialty?` · ${d.specialty}`:''}{d.fee>0?` · ${money(d.fee)}`:''}</option>)}</select></label>
     {!editing&&chosenDoctor?.fee>0&&<p className="hint">{t('Doctor fee {amount} is billed when you register, and printed on the patient slip.',{amount:money(chosenDoctor.fee)})}</p>}
     {!activeDoctors.length&&<p className="hint">{t('No doctors yet.')} {onAddDoctor?<button type="button" className="link strong" onClick={onAddDoctor}>{t('Add doctor')}</button>:t('Ask an administrator to add doctors.')}</p>}
    </Section>
    <Section icon="report" title={t('Contact details')} note={t('Optional')}>
     <div className="form-row">
      <label>{t('Phone')}<input type="tel" inputMode="tel" maxLength={15} pattern="\+?[0-9]{10,15}" value={f.phone} onChange={e=>set('phone',e.target.value)} placeholder="03001234567"/></label>
      <label>{t('WhatsApp number')}<input type="tel" inputMode="tel" maxLength={15} pattern="\+?[0-9]{10,15}" disabled={sameAsPhone} value={sameAsPhone?f.phone:f.whatsapp} onChange={e=>set('whatsapp',e.target.value)} placeholder="03001234567"/><span className="check-label inline"><input type="checkbox" aria-label={t('Same as phone')} checked={sameAsPhone} onChange={e=>setSameAsPhone(e.target.checked)}/>{t('Same as phone')}</span></label>
     </div>
     <div className="form-row">
      <label>{t('Email')}<input type="email" maxLength={120} value={f.email} onChange={e=>set('email',e.target.value)} placeholder={t('name@example.com')}/></label>
      <label>{t('Address')}<input maxLength={200} value={f.address} onChange={e=>set('address',e.target.value)}/></label>
     </div>
    </Section>
    <Section icon="shield" title={t('Identification')} note={t('Optional')}>
     <div className="form-row">
      <label>{t('CNIC')}<input inputMode="numeric" maxLength={15} pattern="\d{5}-?\d{7}-?\d" value={f.cnic} onChange={e=>set('cnic',e.target.value)} placeholder={t('XXXXX-XXXXXXX-X')}/></label>
      <label>{t('Passport number')}<input maxLength={20} value={f.passport} onChange={e=>set('passport',e.target.value.toUpperCase())}/></label>
     </div>
    </Section>
    {error&&<div className="error" role="alert">{error}</div>}
    <div className="form-actions sticky-actions"><DraftStatus draft={draft}/><button type="button" className="secondary" onClick={reset} disabled={busy}>{editing?t('Undo changes'):t('Clear form')}</button><button className="primary" disabled={busy}>{busy?t('Saving…'):editing?t('Save changes'):t('Register patient')}</button></div>
   </div>
   <aside className="register-side">
    <section className="card pad"><h2 className="card-title">{t('Registration tips')}</h2>
     <ul className="tips">
      <li>{t('Phone is optional. Leave it blank if the patient has none.')}</li>
      <li>{t('Enter the date of birth when known; otherwise the age in years, months or days.')}</li>
      <li>{t('The MR number is created automatically.')}</li>
      <li>{t('Name and phone, or CNIC, are checked for duplicate registrations.')}</li>
     </ul>
    </section>
    {editing?<section className="card pad"><h2 className="card-title">{t('About editing')}</h2><p className="muted">{t('The MR number and registration date cannot change. Every change is recorded with your name and the time. Existing lab orders and reports keep the name they were created with.')}</p>{patient.history?.length>0&&<p className="muted" style={{marginTop:8}}>{t('Last edited {date} by {user}.',{date:new Date(patient.updatedAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}),user:patient.updatedBy})}</p>}</section>
    :<section className="card pad"><h2 className="card-title">{t('After saving')}</h2><p className="muted">{t('You can start a lab order or a pharmacy sale for the new patient straight away.')}</p></section>}
   </aside>
  </form>
 </>;
}

// --- Analytics ----------------------------------------------------------------------------------
function Bars({rows,total}){
 return <ul className="bars">{rows.map(([label,value])=><li key={label}><span className="bar-label">{t(label)}</span><span className="bar-track" aria-hidden="true"><span style={{width:(total?value/total*100:0)+'%'}}/></span><span className="bar-value">{value}</span></li>)}</ul>;
}
export function PatientAnalytics({patients,doctors}){
 const today=todayISO(),month=today.slice(0,7);
 const local=iso=>{const d=new Date(iso);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
 const total=patients.length;
 const newToday=patients.filter(p=>local(p.createdAt)===today).length,newMonth=patients.filter(p=>local(p.createdAt).startsWith(month)).length;
 const assigned=patients.filter(p=>p.doctorId).length;
 const gender=['Female','Male','Other'].map(g=>[g,patients.filter(p=>p.sex===g).length]);
 const groups=[['Under 1 year',0,0],['1–12 years',1,12],['13–17 years',13,17],['18–39 years',18,39],['40–59 years',40,59],['60+ years',60,200]].map(([l,a,b])=>[l,patients.filter(p=>{const y=p.ageYears??p.age??0;return y>=a&&y<=b;}).length]);
 const byDoctor=[...doctors.map(d=>[d.name+(d.active?'':' '+t('(inactive)')),patients.filter(p=>p.doctorId===d.id).length]),['Not assigned',total-assigned]].sort((a,b)=>b[1]-a[1]);
 const days=Array.from({length:14},(_,i)=>{const d=new Date();d.setDate(d.getDate()-(13-i));const key=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);return [d.toLocaleDateString('en-GB',{day:'numeric',month:'short'}),patients.filter(p=>local(p.createdAt)===key).length];});
 const dayMax=Math.max(1,...days.map(d=>d[1]));
 return <>
  <PageHeader title={t('Patient analytics')} description={t('Registrations and patient mix.')}/>
  <div className="kpis">
   <div className="kpi"><span>{t('Total patients')}</span><strong>{total}</strong></div>
   <div className="kpi"><span>{t('Registered today')}</span><strong>{newToday}</strong></div>
   <div className="kpi"><span>{t('This month')}</span><strong>{newMonth}</strong></div>
   <div className="kpi"><span>{t('Assigned to a doctor')}</span><strong>{total?Math.round(assigned/total*100):0}%</strong><small>{t('{n} of {total}',{n:assigned,total})}</small></div>
  </div>
  <section className="card pad"><h2 className="card-title">{t('Registrations, last 14 days')}</h2>
   <div className="day-chart" role="img" aria-label={t('Registrations per day:')+' '+days.map(([l,v])=>`${l} ${v}`).join(', ')}>{days.map(([l,v])=><div key={l}><span className="day-value">{v||''}</span><span className="day-bar" style={{height:(v/dayMax*100)+'%'}}/><small>{l}</small></div>)}</div>
  </section>
  <div className="grid-3">
   <section className="card pad"><h2 className="card-title">{t('Gender')}</h2><Bars rows={gender} total={total}/></section>
   <section className="card pad"><h2 className="card-title">{t('Age group')}</h2><Bars rows={groups} total={total}/></section>
   <section className="card pad"><h2 className="card-title">{t('By doctor')}</h2>{byDoctor.length?<Bars rows={byDoctor} total={total}/>:<p className="muted">{t('No doctors yet.')}</p>}</section>
  </div>
 </>;
}
