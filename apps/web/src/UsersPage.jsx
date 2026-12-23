import React,{useEffect,useState} from 'react';
import {IconButton,api,Icon,Dialog,Empty,PageHeader,date} from './ui.jsx';
import {t} from './i18n.js';
import {MAIN,branches} from './branch.js';
import {BranchChecks} from './branches.jsx';
import {useLoad} from './resources.js';
import {LoadGate,SearchField,NoMatch} from './states.jsx';
import {SpecialtyField} from './doctorCategories.jsx';

export const ROLE_OPTIONS=[['reception','Receptionist','Registers patients, creates lab orders, collects samples and takes payments.'],['lab','Lab assistant','Lab worklist: sample collection and rejection, entering results.'],['doctor','Doctor','Sees only assigned patients, their orders and reports; reviews and verifies results.'],['pharmacy','Pharmacist','Medicine stock, imports and sales.'],['accounts','Accountant','Accounting summary, payments and expenses.'],['admin','Administrator','Full access, including users, tests and prices.']];
const roleLabel=r=>t(ROLE_OPTIONS.find(([k])=>k===r)?.[1]||r);
const PASSWORD_HINT='At least 10 characters with letters and numbers.';

function PasswordFields({value,onChange,confirm,onConfirm,label=t('Password'),confirmLabel=t('Confirm password')}){
 return <div className="form-row">
  <label>{label}<input type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={value} onChange={e=>onChange(e.target.value)}/><small className="hint">{t(PASSWORD_HINT)}</small></label>
  <label>{confirmLabel}<input type="password" autoComplete="new-password" required value={confirm} onChange={e=>onConfirm(e.target.value)}/>{confirm&&confirm!==value&&<span className="field-error">{t('Passwords do not match.')}</span>}</label>
 </div>;
}

function UserForm({user,onClose,onSaved}){
 const editing=!!user;
 const [f,setF]=useState({name:user?.name||'',email:user?.email||'',role:user?.role||'reception',phone:user?.phone||'',specialty:'',branchIds:user?.branchIds||(user||branches().length<2?[MAIN]:[])}),many=branches().length>1&&f.role!=='admin',[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const set=(k,v)=>{setDirty(true);setF(p=>({...p,[k]:v}));};
 const branchesChanged=[...(user?.branchIds||[MAIN])].sort().join()!==[...f.branchIds].sort().join();
 const submit=async e=>{
  e.preventDefault();
  if(!editing&&password!==confirm){setError(t('Passwords do not match.'));return;}
  setBusy(true);setError('');
  try{
   const saved=editing?await api('users/'+user.id,{name:f.name,role:f.role,phone:f.phone,...(many&&branchesChanged?{branchIds:f.branchIds}:{})},'PATCH'):await api('users',{name:f.name,email:f.email,role:f.role,phone:f.phone,password,...(f.role==='doctor'&&f.specialty?{specialty:f.specialty}:{}),...(many?{branchIds:f.branchIds}:{})});
   onSaved(saved,editing?t('{name} updated.',{name:saved.name})+(user.role!==saved.role||(many&&branchesChanged)?' '+t('They need to sign in again.'):''):t('{name} can now sign in as {role}.',{name:saved.name,role:roleLabel(saved.role)}));
  }catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?t('Edit user'):t('Add user')} description={editing?user.email:t('The user signs in with this email and password.')} onClose={onClose} dirty={dirty} busy={busy}>
  <form className="form" onSubmit={submit}>
   <div className="form-row">
    <label>{t('Full name')}<input required minLength={2} maxLength={100} value={f.name} onChange={e=>set('name',e.target.value)} autoComplete="off"/></label>
    <label>{t('Email')}{editing?<input value={f.email} readOnly/>:<input type="email" required maxLength={120} value={f.email} onChange={e=>set('email',e.target.value)} autoComplete="off"/>}</label>
   </div>
   <fieldset className="role-picker"><legend>{t('Role')}</legend>
    {ROLE_OPTIONS.map(([k,label,desc])=><label key={k} className={'role-option'+(f.role===k?' chosen':'')}><input type="radio" name="role" value={k} checked={f.role===k} onChange={()=>set('role',k)}/><span><strong>{t(label)}</strong><small>{t(desc)}</small></span></label>)}
   </fieldset>
   {many&&<BranchChecks value={f.branchIds} onChange={v=>set('branchIds',v)}/>}
   <div className="form-row">
    <label>{t('Phone')} <span className="optional">{t('Optional')}</span><input type="tel" maxLength={15} pattern="\+?[0-9]{10,15}" value={f.phone} onChange={e=>set('phone',e.target.value)}/></label>
    {!editing&&f.role==='doctor'&&<SpecialtyField name="doctor-specialty" value={f.specialty} onChange={v=>set('specialty',v)}/>}
   </div>
   {f.role==='doctor'&&!user?.doctorId&&<p className="hint">{t('A doctor record is created too, so this doctor appears under Clinic → All doctors and patients can be assigned to them.')}</p>}
   {!editing&&<PasswordFields value={password} onChange={v=>{setDirty(true);setPassword(v);}} confirm={confirm} onConfirm={setConfirm}/>}
   {editing&&user.role===f.role&&many&&branchesChanged&&<p className="hint">{t('Changing the branches signs the user out so the change applies immediately.')}</p>}
   {editing&&user.role!==f.role&&<p className="hint">{t('Changing the role signs the user out so the new permissions apply immediately.')}</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||(many&&!f.branchIds.length)||(!editing&&(!password||password!==confirm))}>{busy?t('Saving…'):editing?t('Save changes'):t('Add user')}</button></div>
  </form>
 </Dialog>;
}

function ResetPasswordDialog({user,onClose,onSaved}){
 const [password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{e.preventDefault();if(password!==confirm){setError(t('Passwords do not match.'));return;}setBusy(true);setError('');try{await api(`users/${user.id}/password`,{password});onSaved(t('Password reset for {name}. They have been signed out.',{name:user.name}));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title={t('Reset password')} description={`${user.name} · ${user.email}`} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <PasswordFields label={t('New password')} confirmLabel={t('Confirm new password')} value={password} onChange={setPassword} confirm={confirm} onConfirm={setConfirm}/>
   <p className="hint">{t('Give the new password to the user privately. Their open sessions end immediately.')}</p>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||!password||password!==confirm}>{busy?t('Saving…'):t('Reset password')}</button></div>
  </form>
 </Dialog>;
}

export function ChangePasswordDialog({onClose,onSaved}){
 const [current,setCurrent]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{e.preventDefault();if(password!==confirm){setError(t('Passwords do not match.'));return;}setBusy(true);setError('');try{await api('me/password',{currentPassword:current,newPassword:password});onSaved();}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title={t('Change password')} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <label>{t('Current password')}<input type="password" autoComplete="current-password" required value={current} onChange={e=>setCurrent(e.target.value)}/></label>
   <PasswordFields label={t('New password')} confirmLabel={t('Confirm new password')} value={password} onChange={setPassword} confirm={confirm} onConfirm={setConfirm}/>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||!current||!password||password!==confirm}>{busy?t('Saving…'):t('Change password')}</button></div>
  </form>
 </Dialog>;
}

export default function UsersPage({ownerEmail,notify,onDoctorsChanged,startAdding,onAddClosed}){
 const [error,setError]=useState(''),[query,setQuery]=useState(''),[editing,setEditing]=useState(startAdding?'new':null),[resetting,setResetting]=useState(null),[busyId,setBusyId]=useState(''),[role,setRole]=useState('');
 const list=useLoad(()=>api('users'),[]),users=list.data,load=list.retry;
 const saved=(u,msg)=>{if(editing==='new')onAddClosed?.();setEditing(null);load();if(u.role==='doctor')onDoctorsChanged();notify(msg);};
 const toggle=async u=>{setBusyId(u.id);setError('');try{await api('users/'+u.id,{active:!u.active},'PATCH');load();notify(u.active?t('{name} can no longer sign in.',{name:u.name}):t('{name} can sign in again.',{name:u.name}));}catch(e){setError(e.message);}finally{setBusyId('');}};
 const q=query.trim().toLowerCase(),shown=(users||[]).filter(u=>(!role||u.role===role)&&[u.name,u.email,u.phone].join(' ').toLowerCase().includes(q));
 return <>
  <PageHeader title={t('Users')} description={t('Staff accounts and what each role can do.')}><button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>{t('Add user')}</button></PageHeader>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar"><SearchField label={t('Search users')} placeholder={t('Name, email or phone')} value={query} onChange={setQuery}/><label className="inline-select">{t('Role')}<select value={role} onChange={e=>setRole(e.target.value)}><option value="">{t('All roles')}</option>{ROLE_OPTIONS.map(([k,l])=><option key={k} value={k}>{t(l)}</option>)}</select></label><span className="toolbar-note">{t('Owner account: {email} (set in server settings)',{email:ownerEmail})}</span></div>
   <LoadGate load={list} card={false} title={t('Users could not be loaded')}>{()=>!users.length?<Empty icon="users" title={t('No staff accounts yet')} detail={t('Add receptionists, lab assistants, doctors, pharmacists and accountants so each person signs in with their own account.')} action={t('Add user')} onAction={()=>setEditing('new')}/>
   :!shown.length?<NoMatch title={t('No users found')} query={query.trim()} filtered={!!role} onClear={()=>{setQuery('');setRole('');}}/>
   :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Name')}</th><th>{t('Email')}</th><th>{t('Role')}</th><th>{t('Phone')}</th><th>{t('Status')}</th><th>{t('Updated')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
    <tbody>{shown.map(u=><tr key={u.id} className={u.active?'':'inactive'}>
     <td><strong>{u.name}</strong></td><td>{u.email}</td><td>{roleLabel(u.role)}{branches().length>1&&<span className="sub">{u.role==='admin'?t('All branches'):branches().filter(b=>(u.branchIds||[MAIN]).includes(b.id)).map(b=>b.name).join(', ')}</span>}</td><td>{u.phone||<span className="muted">—</span>}</td>
     <td><span className={'badge '+(u.active?'badge-success':'badge-neutral')}>{u.active?t('Active'):t('Disabled')}</span></td>
     <td className="nowrap">{date(u.updatedAt)}</td>
     <td className="row-actions"><IconButton icon="edit" label={t('Edit {name}',{name:u.name})} onClick={()=>setEditing(u)}/><IconButton icon="key" label={t('Reset password of {name}',{name:u.name})} onClick={()=>setResetting(u)}/>{u.active?<IconButton icon="ban" tone="danger" label={t('Disable {name}',{name:u.name})} disabled={busyId===u.id} onClick={()=>toggle(u)}/>:<IconButton icon="restore" tone="primary" label={t('Enable {name}',{name:u.name})} disabled={busyId===u.id} onClick={()=>toggle(u)}/>}</td>
    </tr>)}</tbody></table></div>}</LoadGate>
  </section>
  {editing&&<UserForm user={editing==='new'?null:editing} onClose={()=>{if(editing==='new')onAddClosed?.();setEditing(null);}} onSaved={saved}/>}
  {resetting&&<ResetPasswordDialog user={resetting} onClose={()=>setResetting(null)} onSaved={msg=>{setResetting(null);notify(msg);}}/>}
 </>;
}
