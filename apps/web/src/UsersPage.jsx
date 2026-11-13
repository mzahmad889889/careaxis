import React,{useEffect,useState} from 'react';
import {api,Icon,Dialog,Empty,PageHeader,date} from './ui.jsx';

export const ROLE_OPTIONS=[['reception','Receptionist','Registers patients, creates lab orders, collects samples and takes payments.'],['lab','Lab assistant','Lab worklist: sample collection and rejection, entering results.'],['doctor','Doctor','Sees only assigned patients, their orders and reports; reviews and verifies results.'],['pharmacy','Pharmacist','Medicine stock, imports and sales.'],['accounts','Accountant','Accounting summary, payments and expenses.'],['admin','Administrator','Full access, including users, tests and prices.']];
const roleLabel=r=>ROLE_OPTIONS.find(([k])=>k===r)?.[1]||r;
const PASSWORD_HINT='At least 10 characters with letters and numbers.';

function PasswordFields({value,onChange,confirm,onConfirm,label='Password'}){
 return <div className="form-row">
  <label>{label}<input type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={value} onChange={e=>onChange(e.target.value)}/><small className="hint">{PASSWORD_HINT}</small></label>
  <label>Confirm {label.toLowerCase()}<input type="password" autoComplete="new-password" required value={confirm} onChange={e=>onConfirm(e.target.value)}/>{confirm&&confirm!==value&&<span className="field-error">Passwords do not match.</span>}</label>
 </div>;
}

function UserForm({user,onClose,onSaved}){
 const editing=!!user;
 const [f,setF]=useState({name:user?.name||'',email:user?.email||'',role:user?.role||'reception',phone:user?.phone||'',specialty:''}),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const set=(k,v)=>{setDirty(true);setF(p=>({...p,[k]:v}));};
 const submit=async e=>{
  e.preventDefault();
  if(!editing&&password!==confirm){setError('Passwords do not match.');return;}
  setBusy(true);setError('');
  try{
   const saved=editing?await api('users/'+user.id,{name:f.name,role:f.role,phone:f.phone},'PATCH'):await api('users',{name:f.name,email:f.email,role:f.role,phone:f.phone,password,...(f.role==='doctor'&&f.specialty?{specialty:f.specialty}:{})});
   onSaved(saved,editing?`${saved.name} updated.${user.role!==saved.role?' They need to sign in again.':''}`:`${saved.name} can now sign in as ${roleLabel(saved.role)}.`);
  }catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?'Edit user':'Add user'} description={editing?user.email:'The user signs in with this email and password.'} onClose={onClose} dirty={dirty} busy={busy}>
  <form className="form" onSubmit={submit}>
   <div className="form-row">
    <label>Full name<input required minLength={2} maxLength={100} value={f.name} onChange={e=>set('name',e.target.value)} autoComplete="off"/></label>
    <label>Email{editing?<input value={f.email} readOnly/>:<input type="email" required maxLength={120} value={f.email} onChange={e=>set('email',e.target.value)} autoComplete="off"/>}</label>
   </div>
   <fieldset className="role-picker"><legend>Role</legend>
    {ROLE_OPTIONS.map(([k,label,desc])=><label key={k} className={'role-option'+(f.role===k?' chosen':'')}><input type="radio" name="role" value={k} checked={f.role===k} onChange={()=>set('role',k)}/><span><strong>{label}</strong><small>{desc}</small></span></label>)}
   </fieldset>
   <div className="form-row">
    <label>Phone <span className="optional">Optional</span><input type="tel" maxLength={15} pattern="\+?[0-9]{10,15}" value={f.phone} onChange={e=>set('phone',e.target.value)}/></label>
    {!editing&&f.role==='doctor'&&<label>Specialty <span className="optional">Optional</span><input maxLength={60} value={f.specialty} onChange={e=>set('specialty',e.target.value)}/></label>}
   </div>
   {f.role==='doctor'&&!user?.doctorId&&<p className="hint">A doctor record is created too, so this doctor appears under Clinic → All doctors and patients can be assigned to them.</p>}
   {!editing&&<PasswordFields value={password} onChange={v=>{setDirty(true);setPassword(v);}} confirm={confirm} onConfirm={setConfirm}/>}
   {editing&&user.role!==f.role&&<p className="hint">Changing the role signs the user out so the new permissions apply immediately.</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="primary" disabled={busy||(!editing&&(!password||password!==confirm))}>{busy?'Saving…':editing?'Save changes':'Add user'}</button></div>
  </form>
 </Dialog>;
}

function ResetPasswordDialog({user,onClose,onSaved}){
 const [password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{e.preventDefault();if(password!==confirm){setError('Passwords do not match.');return;}setBusy(true);setError('');try{await api(`users/${user.id}/password`,{password});onSaved(`Password reset for ${user.name}. They have been signed out.`);}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title="Reset password" description={`${user.name} · ${user.email}`} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <PasswordFields label="New password" value={password} onChange={setPassword} confirm={confirm} onConfirm={setConfirm}/>
   <p className="hint">Give the new password to the user privately. Their open sessions end immediately.</p>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="primary" disabled={busy||!password||password!==confirm}>{busy?'Saving…':'Reset password'}</button></div>
  </form>
 </Dialog>;
}

export function ChangePasswordDialog({onClose,onSaved}){
 const [current,setCurrent]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{e.preventDefault();if(password!==confirm){setError('Passwords do not match.');return;}setBusy(true);setError('');try{await api('me/password',{currentPassword:current,newPassword:password});onSaved();}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title="Change password" onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <label>Current password<input type="password" autoComplete="current-password" required value={current} onChange={e=>setCurrent(e.target.value)}/></label>
   <PasswordFields label="New password" value={password} onChange={setPassword} confirm={confirm} onConfirm={setConfirm}/>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="primary" disabled={busy||!current||!password||password!==confirm}>{busy?'Saving…':'Change password'}</button></div>
  </form>
 </Dialog>;
}

export default function UsersPage({ownerEmail,notify,onDoctorsChanged,startAdding,onAddClosed}){
 const [users,setUsers]=useState(null),[error,setError]=useState(''),[editing,setEditing]=useState(startAdding?'new':null),[resetting,setResetting]=useState(null),[busyId,setBusyId]=useState(''),[role,setRole]=useState('');
 const load=()=>api('users').then(setUsers).catch(e=>setError(e.message));
 useEffect(()=>{load();},[]);
 const saved=(u,msg)=>{if(editing==='new')onAddClosed?.();setEditing(null);load();if(u.role==='doctor')onDoctorsChanged();notify(msg);};
 const toggle=async u=>{setBusyId(u.id);setError('');try{await api('users/'+u.id,{active:!u.active},'PATCH');load();notify(u.active?`${u.name} can no longer sign in.`:`${u.name} can sign in again.`);}catch(e){setError(e.message);}finally{setBusyId('');}};
 const shown=(users||[]).filter(u=>!role||u.role===role);
 return <>
  <PageHeader title="Users" description="Staff accounts and what each role can do."><button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>Add user</button></PageHeader>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar"><label className="inline-select">Role<select value={role} onChange={e=>setRole(e.target.value)}><option value="">All roles</option>{ROLE_OPTIONS.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><span className="toolbar-note">Owner account: {ownerEmail} (set in server settings)</span></div>
   {!users?<p className="muted pad" role="status">Loading…</p>:!users.length?<Empty icon="users" title="No staff accounts yet" detail="Add receptionists, lab assistants, doctors, pharmacists and accountants so each person signs in with their own account." action="Add user" onAction={()=>setEditing('new')}/>
   :<div className="tablewrap"><table className="table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Phone</th><th>Status</th><th>Updated</th><th><span className="sr-only">Actions</span></th></tr></thead>
    <tbody>{shown.map(u=><tr key={u.id} className={u.active?'':'inactive'}>
     <td><strong>{u.name}</strong></td><td>{u.email}</td><td>{roleLabel(u.role)}</td><td>{u.phone||<span className="muted">—</span>}</td>
     <td><span className={'badge '+(u.active?'badge-success':'badge-neutral')}>{u.active?'Active':'Disabled'}</span></td>
     <td className="nowrap">{date(u.updatedAt)}</td>
     <td className="row-actions"><button className="ghost" onClick={()=>setEditing(u)}>Edit</button><button className="ghost" onClick={()=>setResetting(u)}>Reset password</button><button className="ghost" disabled={busyId===u.id} onClick={()=>toggle(u)}>{u.active?'Disable':'Enable'}</button></td>
    </tr>)}</tbody></table>{!shown.length&&<p className="table-empty">No users with this role.</p>}</div>}
  </section>
  {editing&&<UserForm user={editing==='new'?null:editing} onClose={()=>{if(editing==='new')onAddClosed?.();setEditing(null);}} onSaved={saved}/>}
  {resetting&&<ResetPasswordDialog user={resetting} onClose={()=>setResetting(null)} onSaved={msg=>{setResetting(null);notify(msg);}}/>}
 </>;
}
