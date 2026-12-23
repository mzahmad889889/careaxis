import React,{useState} from 'react';
import {IconButton,api,Icon,Dialog,Empty,PageHeader,useCan,money} from './ui.jsx';
import {t} from './i18n.js';
import {SearchField,NoMatch,useFormDraft,useResume,DraftNote,DraftStatus} from './states.jsx';
import {SpecialtyField} from './doctorCategories.jsx';

function DoctorForm({doctor,onClose,onSaved}){
 const editing=!!doctor,[busy,setBusy]=useState(false),[error,setError]=useState('');
 const form=useFormDraft(editing?`doctor:edit:${doctor.id}:${doctor.updatedAt||''}`:'doctor:new'),{draft}=form,src=form.saved||doctor;
 const close=()=>{draft.done();onClose();};
 const submit=async e=>{
  e.preventDefault();
  const raw=Object.fromEntries(new FormData(e.currentTarget)),f={...raw,fee:raw.fee===''?0:Number(raw.fee)};
  if(!Number.isInteger(f.fee)||f.fee<0||f.fee>1000000){setError(t('Doctor fee must be a whole number of rupees from 0 to 1,000,000.'));return;}
  setBusy(true);setError('');
  try{const d=editing?await api('doctors/'+doctor.id,f,'PATCH'):await api('doctors',f);draft.done();onSaved(d,editing?t('Doctor updated.'):t('Doctor added.'));}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?t('Edit doctor'):t('Add doctor')} onClose={close} dirty={form.dirty} busy={busy}>
  <form key={form.key} className="form" onChange={form.capture} onSubmit={submit}>
   <DraftNote draft={draft} onDiscard={form.discard}/>
   <label>{t('Full name')}<input name="name" defaultValue={src?.name} required minLength={2} maxLength={100} autoFocus autoComplete="off"/></label>
   <div className="form-row">
    <SpecialtyField defaultValue={src?.specialty||''}/>
    <label>{t('Phone')} <span className="optional">{t('Optional')}</span><input name="phone" type="tel" defaultValue={src?.phone} pattern="\+?[0-9]{10,15}"/></label>
   </div>
   <label>{t('Doctor fee per patient (Rs.)')} <span className="optional">{t('Optional')}</span><input name="fee" type="number" min={0} max={1000000} step={1} inputMode="numeric" defaultValue={src?.fee||''} placeholder="0"/><small className="hint">{t('Billed when a patient is registered with this doctor, and printed on the patient slip. Leave empty for no fee.')}</small></label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><DraftStatus draft={draft}/><button type="button" className="secondary" onClick={close} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy}>{busy?t('Saving…'):editing?t('Save changes'):t('Add doctor')}</button></div>
  </form>
 </Dialog>;
}

export default function DoctorsPage({doctors,patients,onSaved,onViewPatients,adding,onAddClosed}){
 const manage=useCan()('doctors.manage');
 const [editing,setEditing]=useState(adding&&manage?'new':null),[busyId,setBusyId]=useState(''),[error,setError]=useState(''),[query,setQuery]=useState('');
 const count=id=>patients.filter(p=>p.doctorId===id).length,showFee=doctors.some(d=>'fee' in d);
 const shown=doctors.filter(d=>(d.name+' '+d.specialty).toLowerCase().includes(query.trim().toLowerCase()));
 useResume('doctor:new',()=>manage&&setEditing('new'));
 useResume('doctor:edit:',rest=>{const d=doctors.find(x=>rest.startsWith(x.id+':'));if(manage&&d)setEditing(d);});
 const toggle=async d=>{
  setBusyId(d.id);setError('');
  try{onSaved(await api('doctors/'+d.id,{active:!d.active},'PATCH'),d.active?t('{name} deactivated. Existing patients keep this doctor.',{name:d.name}):t('{name} reactivated.',{name:d.name}));}
  catch(e){setError(e.message);}finally{setBusyId('');}
 };
 return <>
  <PageHeader title={t('Doctors')} description={t('Doctors patients can be assigned to at registration.')}>{manage&&<button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>{t('Add doctor')}</button>}</PageHeader>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar"><SearchField label={t('Search doctors')} placeholder={t('Search by name or category')} value={query} onChange={setQuery}/><span className="toolbar-note">{t('{n} active',{n:doctors.filter(d=>d.active).length})}</span></div>
   {!doctors.length?<Empty icon="doctor" title={t('No doctors yet')} detail={t('Add the doctors working at your clinic so patients can be assigned to them.')} action={manage?t('Add doctor'):undefined} onAction={()=>setEditing('new')}/>
   :!shown.length?<NoMatch title={t('No doctors found')} query={query.trim()} onClear={()=>setQuery('')}/>
   :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Doctor')}</th><th>{t('Category')}</th><th>{t('Phone')}</th>{showFee&&<th className="num">{t('Fee')}</th>}<th className="num">{t('Patients')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
    <tbody>{shown.map(d=><tr key={d.id} className={d.active?'':'inactive'}>
     <td><strong>{d.name}</strong></td><td>{d.specialty?t(d.specialty):<span className="muted">—</span>}</td><td>{d.phone||<span className="muted">—</span>}</td>{showFee&&<td className="num">{d.fee>0?money(d.fee):<span className="muted">—</span>}</td>}
     <td className="num"><button className="link" onClick={()=>onViewPatients(d.id)} aria-label={t('View patients of {name}',{name:d.name})}>{count(d.id)}</button></td>
     <td><span className={'badge '+(d.active?'badge-success':'badge-neutral')}>{d.active?t('Active'):t('Inactive')}</span></td>
     <td className="row-actions"><IconButton icon="users" label={t('View patients of {name}',{name:d.name})} onClick={()=>onViewPatients(d.id)}/>{manage&&<><IconButton icon="edit" label={t('Edit {name}',{name:d.name})} onClick={()=>setEditing(d)}/>{d.active?<IconButton icon="ban" tone="danger" label={t('Deactivate {name}',{name:d.name})} disabled={busyId===d.id} onClick={()=>toggle(d)}/>:<IconButton icon="restore" tone="primary" label={t('Reactivate {name}',{name:d.name})} disabled={busyId===d.id} onClick={()=>toggle(d)}/>}</>}</td>
    </tr>)}</tbody></table></div>}
  </section>
  {editing&&<DoctorForm doctor={editing==='new'?null:editing} onClose={()=>{if(editing==='new')onAddClosed?.();setEditing(null);}} onSaved={(d,m)=>{if(editing==='new')onAddClosed?.();setEditing(null);onSaved(d,m);}}/>}
 </>;
}
