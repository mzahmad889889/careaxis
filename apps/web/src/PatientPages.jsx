import React,{useMemo,useState} from 'react';
import {api,Icon,PageHeader,ageText,todayISO} from './ui.jsx';

// --- Age helpers (mirror the server's calculation) ----------------------------------------------
export function ageFromDob(dob,today=todayISO()){
 const [by,bm,bd]=dob.split('-').map(Number),[ty,tm,td]=today.split('-').map(Number);
 let years=ty-by,months=tm-bm,days=td-bd;
 if(days<0){months--;days+=new Date(Date.UTC(ty,tm-1,0)).getUTCDate();}
 if(months<0){years--;months+=12;}
 return {years,months,days};
}
const approxBirth=(y,m,d)=>{const t=new Date();t.setFullYear(t.getFullYear()-y);t.setMonth(t.getMonth()-m);t.setDate(t.getDate()-d);return t.toLocaleDateString('en-GB',{month:'short',year:'numeric'});};
const norm=s=>s.trim().toLowerCase().replace(/\s+/g,' ');

function Section({icon,title,children,note}){
 return <section className="card form-section"><header><Icon name={icon} size={18}/><h2>{title}</h2>{note&&<span className="optional">{note}</span>}</header><div className="form-section-body">{children}</div></section>;
}

// One form for registering and editing. With `patient`, it edits that record (MR number and registration date stay fixed).
export function RegisterPatientPage({patients,doctors,patient,onRegistered,onUpdated,onNewOrder,onSell,onViewAll}){
 const editing=!!patient;
 const blank={name:'',sex:'',ageYears:'',ageMonths:'',ageDays:'',dob:'',phone:'',whatsapp:'',email:'',cnic:'',passport:'',guardianName:'',address:'',doctorId:''};
 const fromPatient=p=>({...blank,...Object.fromEntries(Object.keys(blank).map(k=>[k,p[k]===null||p[k]===undefined?'':String(p[k])])),ageYears:p.dob?'':String(p.ageYears??p.age??''),ageMonths:p.dob||!p.ageMonths?'':String(p.ageMonths),ageDays:p.dob||!p.ageDays?'':String(p.ageDays)});
 const [f,setF]=useState(()=>editing?fromPatient(patient):blank),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(null),[sameAsPhone,setSameAsPhone]=useState(()=>editing&&!!patient.whatsapp&&patient.whatsapp===patient.phone);
 const set=(k,v)=>setF(prev=>({...prev,[k]:v}));
 const derived=f.dob?ageFromDob(f.dob):null;
 const years=Number(f.ageYears||0),months=Number(f.ageMonths||0),days=Number(f.ageDays||0);
 const similar=useMemo(()=>{const n=norm(f.name);return n.length<3?[]:patients.filter(p=>p.id!==patient?.id&&(norm(p.name).includes(n)||n.includes(norm(p.name)))).slice(0,5);},[f.name,patients,patient]);
 const activeDoctors=doctors.filter(d=>d.active);
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  const body={name:f.name,sex:f.sex,phone:f.phone,whatsapp:sameAsPhone?f.phone:f.whatsapp,email:f.email,cnic:f.cnic,passport:f.passport,guardianName:f.guardianName,address:f.address,doctorId:f.doctorId||null,
   ...(f.dob?{dob:f.dob}:{ageYears:years,ageMonths:months,ageDays:days})};
  try{
   if(editing){onUpdated(await api('patients/'+patient.id,body,'PUT'));return;}
   const p=await api('patients',body);setSaved(p);setF(blank);setSameAsPhone(false);onRegistered(p);window.scrollTo({top:0});
  }
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 if(saved)return <>
  <PageHeader title="Patient registered" description={`${saved.name} · ${saved.mrn}`}/>
  <div className="card pad success-panel" role="status">
   <div className="success-mark" aria-hidden="true"><Icon name="check" size={22}/></div>
   <div><h2>{saved.name}</h2><p className="muted">MR number <strong className="mono">{saved.mrn}</strong> · {ageText(saved)} · {saved.sex}{saved.doctorId?` · ${doctors.find(d=>d.id===saved.doctorId)?.name||''}`:''}</p></div>
  </div>
  <section className="card pad"><h2 className="card-title">Next step</h2>
   <div className="next-actions">
    <button className="action-tile" onClick={()=>onNewOrder(saved.id)}><Icon name="lab" size={20}/><span><strong>Lab order</strong><small>Order investigations for this patient</small></span></button>
    <button className="action-tile" onClick={()=>onSell(saved.id)}><Icon name="pill" size={20}/><span><strong>Pharmacy sale</strong><small>Dispense medicines</small></span></button>
    <button className="action-tile" onClick={()=>setSaved(null)}><Icon name="plus" size={20}/><span><strong>Register another</strong><small>Start a new registration</small></span></button>
    <button className="action-tile" onClick={onViewAll}><Icon name="users" size={20}/><span><strong>All patients</strong><small>Back to the patient list</small></span></button>
   </div>
  </section>
 </>;
 return <>
  <PageHeader title={editing?'Edit patient':'Register patient'} description={editing?`${patient.mrn} · registered ${new Date(patient.createdAt).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}`:'Fields marked * are required.'}><button type="button" className="secondary" onClick={onViewAll}>Cancel</button></PageHeader>
  <form className="register-layout" onSubmit={submit} noValidate={false}>
   <div className="register-main">
    <Section icon="user" title="Personal information">
     <div className="form-row wide-first">
      <label>Full name <span className="req" aria-hidden="true">*</span><input required minLength={2} maxLength={100} autoComplete="off" value={f.name} onChange={e=>set('name',e.target.value)} placeholder="Patient’s full name"/></label>
      <label>Gender <span className="req" aria-hidden="true">*</span><select required value={f.sex} onChange={e=>set('sex',e.target.value)}><option value="" disabled>Select</option><option>Female</option><option>Male</option><option>Other</option></select></label>
     </div>
     {similar.length>0&&<div className="callout warn" role="status"><strong>Possible existing patient{similar.length>1?'s':''}</strong><ul>{similar.map(p=><li key={p.id}>{p.name} · <span className="mono">{p.mrn}</span>{p.phone?` · ${p.phone}`:''} · {ageText(p)}</li>)}</ul><p>Check these before registering the same person twice.</p></div>}
     <fieldset className="age-fieldset">
      <legend>Age <span className="req" aria-hidden="true">*</span> <span className="optional">enter years, months or days — or the date of birth</span></legend>
      <div className="age-grid">
       {[['ageYears','Years',120],['ageMonths','Months',11],['ageDays','Days',30]].map(([k,label,max])=><label key={k} className="addon"><input type="number" min="0" max={max} step="1" inputMode="numeric" aria-label={`Age in ${label.toLowerCase()}`} disabled={!!f.dob} value={derived?derived[k.slice(3).toLowerCase()]:f[k]} onChange={e=>set(k,e.target.value)}/><span>{label}</span></label>)}
       <label className="dob">Date of birth<input type="date" max={todayISO()} value={f.dob} onChange={e=>set('dob',e.target.value)}/></label>
      </div>
      <p className="hint">{f.dob?'Age is calculated from the date of birth. Clear the date to type the age instead.':(years||months||days)?`Born around ${approxBirth(years,months,days)}. The exact date of birth is not stored unless you enter it.`:'For infants, use months or days.'}</p>
     </fieldset>
     <label>Guardian / relative name <span className="optional">Optional</span><input maxLength={100} value={f.guardianName} onChange={e=>set('guardianName',e.target.value)} placeholder="Father, husband or guardian"/></label>
    </Section>
    <Section icon="report" title="Contact details" note="Optional">
     <div className="form-row">
      <label>Phone<input type="tel" inputMode="tel" maxLength={15} pattern="\+?[0-9]{10,15}" value={f.phone} onChange={e=>set('phone',e.target.value)} placeholder="03001234567"/></label>
      <label>WhatsApp number<input type="tel" inputMode="tel" maxLength={15} pattern="\+?[0-9]{10,15}" disabled={sameAsPhone} value={sameAsPhone?f.phone:f.whatsapp} onChange={e=>set('whatsapp',e.target.value)} placeholder="03001234567"/><span className="check-label inline"><input type="checkbox" checked={sameAsPhone} onChange={e=>setSameAsPhone(e.target.checked)}/>Same as phone</span></label>
     </div>
     <div className="form-row">
      <label>Email<input type="email" maxLength={120} value={f.email} onChange={e=>set('email',e.target.value)} placeholder="name@example.com"/></label>
      <label>Address<input maxLength={200} value={f.address} onChange={e=>set('address',e.target.value)}/></label>
     </div>
    </Section>
    <Section icon="shield" title="Identification" note="Optional">
     <div className="form-row">
      <label>CNIC<input inputMode="numeric" maxLength={15} pattern="\d{5}-?\d{7}-?\d" value={f.cnic} onChange={e=>set('cnic',e.target.value)} placeholder="XXXXX-XXXXXXX-X"/></label>
      <label>Passport number<input maxLength={20} value={f.passport} onChange={e=>set('passport',e.target.value.toUpperCase())}/></label>
     </div>
    </Section>
    <Section icon="doctor" title="Assigned doctor" note="Optional">
     <label>Doctor<select value={f.doctorId} onChange={e=>set('doctorId',e.target.value)}><option value="">Not assigned</option>{activeDoctors.map(d=><option key={d.id} value={d.id}>{d.name}{d.specialty?` · ${d.specialty}`:''}</option>)}</select></label>
     {!activeDoctors.length&&<p className="hint">No doctors yet. Add them under Clinic → Add doctor.</p>}
    </Section>
    {error&&<div className="error" role="alert">{error}</div>}
    <div className="form-actions sticky-actions"><button type="button" className="secondary" onClick={()=>{setF(editing?fromPatient(patient):blank);setError('');}} disabled={busy}>{editing?'Undo changes':'Clear form'}</button><button className="primary" disabled={busy}>{busy?'Saving…':editing?'Save changes':'Register patient'}</button></div>
   </div>
   <aside className="register-side">
    <section className="card pad"><h2 className="card-title">Registration tips</h2>
     <ul className="tips">
      <li>Phone is optional. Leave it blank if the patient has none.</li>
      <li>Enter the date of birth when known; otherwise the age in years, months or days.</li>
      <li>The MR number is created automatically.</li>
      <li>Name and phone, or CNIC, are checked for duplicate registrations.</li>
     </ul>
    </section>
    {editing?<section className="card pad"><h2 className="card-title">About editing</h2><p className="muted">The MR number and registration date cannot change. Every change is recorded with your name and the time. Existing lab orders and reports keep the name they were created with.</p>{patient.history?.length>0&&<p className="muted" style={{marginTop:8}}>Last edited {new Date(patient.updatedAt).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})} by {patient.updatedBy}.</p>}</section>
    :<section className="card pad"><h2 className="card-title">After saving</h2><p className="muted">You can start a lab order or a pharmacy sale for the new patient straight away.</p></section>}
   </aside>
  </form>
 </>;
}

// --- Analytics ----------------------------------------------------------------------------------
function Bars({rows,total}){
 return <ul className="bars">{rows.map(([label,value])=><li key={label}><span className="bar-label">{label}</span><span className="bar-track" aria-hidden="true"><span style={{width:(total?value/total*100:0)+'%'}}/></span><span className="bar-value">{value}</span></li>)}</ul>;
}
export function PatientAnalytics({patients,doctors}){
 const today=todayISO(),month=today.slice(0,7);
 const local=iso=>{const d=new Date(iso);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
 const total=patients.length;
 const newToday=patients.filter(p=>local(p.createdAt)===today).length,newMonth=patients.filter(p=>local(p.createdAt).startsWith(month)).length;
 const assigned=patients.filter(p=>p.doctorId).length;
 const gender=['Female','Male','Other'].map(g=>[g,patients.filter(p=>p.sex===g).length]);
 const groups=[['Under 1 year',0,0],['1–12 years',1,12],['13–17 years',13,17],['18–39 years',18,39],['40–59 years',40,59],['60+ years',60,200]].map(([l,a,b])=>[l,patients.filter(p=>{const y=p.ageYears??p.age??0;return y>=a&&y<=b;}).length]);
 const byDoctor=[...doctors.map(d=>[d.name+(d.active?'':' (inactive)'),patients.filter(p=>p.doctorId===d.id).length]),['Not assigned',total-assigned]].sort((a,b)=>b[1]-a[1]);
 const days=Array.from({length:14},(_,i)=>{const d=new Date();d.setDate(d.getDate()-(13-i));const key=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);return [d.toLocaleDateString('en-GB',{day:'numeric',month:'short'}),patients.filter(p=>local(p.createdAt)===key).length];});
 const dayMax=Math.max(1,...days.map(d=>d[1]));
 return <>
  <PageHeader title="Patient analytics" description="Registrations and patient mix."/>
  <div className="kpis">
   <div className="kpi"><span>Total patients</span><strong>{total}</strong></div>
   <div className="kpi"><span>Registered today</span><strong>{newToday}</strong></div>
   <div className="kpi"><span>This month</span><strong>{newMonth}</strong></div>
   <div className="kpi"><span>Assigned to a doctor</span><strong>{total?Math.round(assigned/total*100):0}%</strong><small>{assigned} of {total}</small></div>
  </div>
  <section className="card pad"><h2 className="card-title">Registrations, last 14 days</h2>
   <div className="day-chart" role="img" aria-label={'Registrations per day: '+days.map(([l,v])=>`${l} ${v}`).join(', ')}>{days.map(([l,v])=><div key={l}><span className="day-value">{v||''}</span><span className="day-bar" style={{height:(v/dayMax*100)+'%'}}/><small>{l}</small></div>)}</div>
  </section>
  <div className="grid-3">
   <section className="card pad"><h2 className="card-title">Gender</h2><Bars rows={gender} total={total}/></section>
   <section className="card pad"><h2 className="card-title">Age group</h2><Bars rows={groups} total={total}/></section>
   <section className="card pad"><h2 className="card-title">By doctor</h2>{byDoctor.length?<Bars rows={byDoctor} total={total}/>:<p className="muted">No doctors yet.</p>}</section>
  </div>
 </>;
}
