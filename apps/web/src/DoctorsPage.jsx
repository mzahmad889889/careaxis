import React,{useState} from 'react';
import {IconButton,api,Icon,Dialog,Empty,PageHeader,useCan} from './ui.jsx';
import {t} from './i18n.js';

function DoctorForm({doctor,onClose,onSaved}){
 const editing=!!doctor,[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const submit=async e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.currentTarget));
  setBusy(true);setError('');
  try{onSaved(editing?await api('doctors/'+doctor.id,f,'PATCH'):await api('doctors',f),editing?t('Doctor updated.'):t('Doctor added.'));}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?t('Edit doctor'):t('Add doctor')} onClose={onClose} dirty={dirty} busy={busy}>
  <form className="form" onChange={()=>setDirty(true)} onSubmit={submit}>
   <label>{t('Full name')}<input name="name" defaultValue={doctor?.name} required minLength={2} maxLength={100} autoFocus autoComplete="off"/></label>
   <div className="form-row">
    <label>{t('Specialty')} <span className="optional">{t('Optional')}</span><input name="specialty" defaultValue={doctor?.specialty} maxLength={60}/></label>
    <label>{t('Phone')} <span className="optional">{t('Optional')}</span><input name="phone" type="tel" defaultValue={doctor?.phone} pattern="\+?[0-9]{10,15}"/></label>
   </div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy}>{busy?t('Saving…'):editing?t('Save changes'):t('Add doctor')}</button></div>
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
  try{onSaved(await api('doctors/'+d.id,{active:!d.active},'PATCH'),d.active?t('{name} deactivated. Existing patients keep this doctor.',{name:d.name}):t('{name} reactivated.',{name:d.name}));}
  catch(e){setError(e.message);}finally{setBusyId('');}
 };
 return <>
  <PageHeader title={t('Doctors')} description={t('Doctors patients can be assigned to at registration.')}>{manage&&<button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>{t('Add doctor')}</button>}</PageHeader>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar"><div className="search"><Icon name="search" size={16}/><input aria-label={t('Search doctors')} placeholder={t('Search by name or specialty')} value={query} onChange={e=>setQuery(e.target.value)}/></div><span className="toolbar-note">{t('{n} active',{n:doctors.filter(d=>d.active).length})}</span></div>
   {!doctors.length?<Empty icon="doctor" title={t('No doctors yet')} detail={t('Add the doctors working at your clinic so patients can be assigned to them.')} action={manage?t('Add doctor'):undefined} onAction={()=>setEditing('new')}/>
   :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Doctor')}</th><th>{t('Specialty')}</th><th>{t('Phone')}</th><th className="num">{t('Patients')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
    <tbody>{shown.map(d=><tr key={d.id} className={d.active?'':'inactive'}>
     <td><strong>{d.name}</strong></td><td>{d.specialty||<span className="muted">—</span>}</td><td>{d.phone||<span className="muted">—</span>}</td>
     <td className="num"><button className="link" onClick={()=>onViewPatients(d.id)} aria-label={t('View patients of {name}',{name:d.name})}>{count(d.id)}</button></td>
     <td><span className={'badge '+(d.active?'badge-success':'badge-neutral')}>{d.active?t('Active'):t('Inactive')}</span></td>
     <td className="row-actions"><IconButton icon="users" label={t('View patients of {name}',{name:d.name})} onClick={()=>onViewPatients(d.id)}/>{manage&&<><IconButton icon="edit" label={t('Edit {name}',{name:d.name})} onClick={()=>setEditing(d)}/>{d.active?<IconButton icon="ban" tone="danger" label={t('Deactivate {name}',{name:d.name})} disabled={busyId===d.id} onClick={()=>toggle(d)}/>:<IconButton icon="restore" tone="primary" label={t('Reactivate {name}',{name:d.name})} disabled={busyId===d.id} onClick={()=>toggle(d)}/>}</>}</td>
    </tr>)}</tbody></table>{!shown.length&&<p className="table-empty">{t('No doctors match “{query}”.',{query})}</p>}</div>}
  </section>
  {editing&&<DoctorForm doctor={editing==='new'?null:editing} onClose={()=>{if(editing==='new')onAddClosed?.();setEditing(null);}} onSaved={(d,m)=>{if(editing==='new')onAddClosed?.();setEditing(null);onSaved(d,m);}}/>}
 </>;
}
