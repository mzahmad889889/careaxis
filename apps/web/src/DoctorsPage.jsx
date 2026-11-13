import React,{useState} from 'react';
import {api,Icon,Dialog,Empty,PageHeader,useCan} from './ui.jsx';

function DoctorForm({doctor,onClose,onSaved}){
 const editing=!!doctor,[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const submit=async e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.currentTarget));
  setBusy(true);setError('');
  try{onSaved(editing?await api('doctors/'+doctor.id,f,'PATCH'):await api('doctors',f),editing?'Doctor updated.':'Doctor added.');}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?'Edit doctor':'Add doctor'} onClose={onClose} dirty={dirty} busy={busy}>
  <form className="form" onChange={()=>setDirty(true)} onSubmit={submit}>
   <label>Full name<input name="name" defaultValue={doctor?.name} required minLength={2} maxLength={100} autoFocus autoComplete="off"/></label>
   <div className="form-row">
    <label>Specialty <span className="optional">Optional</span><input name="specialty" defaultValue={doctor?.specialty} maxLength={60}/></label>
    <label>Phone <span className="optional">Optional</span><input name="phone" type="tel" defaultValue={doctor?.phone} pattern="\+?[0-9]{10,15}"/></label>
   </div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="primary" disabled={busy}>{busy?'Saving…':editing?'Save changes':'Add doctor'}</button></div>
  </form>
 </Dialog>;
}

export default function DoctorsPage({doctors,patients,onSaved,onViewPatients,adding,onAddClosed}){
 const manage=useCan()('doctors.manage');
 const [editing,setEditing]=useState(adding&&manage?'new':null),[busyId,setBusyId]=useState(''),[error,setError]=useState(''),[query,setQuery]=useState('');
 const count=id=>patients.filter(p=>p.doctorId===id).length;
 const shown=doctors.filter(d=>(d.name+' '+d.specialty).toLowerCase().includes(query.trim().toLowerCase()));
 const toggle=async d=>{
  setBusyId(d.id);setError('');
  try{onSaved(await api('doctors/'+d.id,{active:!d.active},'PATCH'),d.active?`${d.name} deactivated. Existing patients keep this doctor.`:`${d.name} reactivated.`);}
  catch(e){setError(e.message);}finally{setBusyId('');}
 };
 return <>
  <PageHeader title="Doctors" description="Doctors patients can be assigned to at registration.">{manage&&<button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>Add doctor</button>}</PageHeader>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar"><div className="search"><Icon name="search" size={16}/><input aria-label="Search doctors" placeholder="Search by name or specialty" value={query} onChange={e=>setQuery(e.target.value)}/></div><span className="toolbar-note">{doctors.filter(d=>d.active).length} active</span></div>
   {!doctors.length?<Empty icon="doctor" title="No doctors yet" detail="Add the doctors working at your clinic so patients can be assigned to them." action={manage?'Add doctor':undefined} onAction={()=>setEditing('new')}/>
   :<div className="tablewrap"><table className="table"><thead><tr><th>Doctor</th><th>Specialty</th><th>Phone</th><th className="num">Patients</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
    <tbody>{shown.map(d=><tr key={d.id} className={d.active?'':'inactive'}>
     <td><strong>{d.name}</strong></td><td>{d.specialty||<span className="muted">—</span>}</td><td>{d.phone||<span className="muted">—</span>}</td>
     <td className="num"><button className="link" onClick={()=>onViewPatients(d.id)} aria-label={`View patients of ${d.name}`}>{count(d.id)}</button></td>
     <td><span className={'badge '+(d.active?'badge-success':'badge-neutral')}>{d.active?'Active':'Inactive'}</span></td>
     <td className="row-actions"><button className="ghost" onClick={()=>onViewPatients(d.id)}>Patients</button>{manage&&<><button className="ghost" onClick={()=>setEditing(d)}>Edit</button><button className="ghost" disabled={busyId===d.id} onClick={()=>toggle(d)}>{d.active?'Deactivate':'Reactivate'}</button></>}</td>
    </tr>)}</tbody></table>{!shown.length&&<p className="table-empty">No doctors match “{query}”.</p>}</div>}
  </section>
  {editing&&<DoctorForm doctor={editing==='new'?null:editing} onClose={()=>{if(editing==='new')onAddClosed?.();setEditing(null);}} onSaved={(d,m)=>{if(editing==='new')onAddClosed?.();setEditing(null);onSaved(d,m);}}/>}
 </>;
}
