import React,{useEffect,useState} from 'react';
import {api,Icon,IconButton,Dialog,Empty,PageHeader,money,date} from './ui.jsx';
import {t,plural} from './i18n.js';
import {useLoad} from './resources.js';
import {LoadGate,SearchField,NoMatch} from './states.jsx';
import {MODULES,PlanPicker,moduleNames,planPayload,planReady} from './plans.jsx';

const STATUS_TEXT={trial:'Free trial',pending:'Payment under review',active:'Active',expired:'Trial ended',suspended:'Suspended'};
const STATUS_CLASS={trial:'badge-warning',pending:'badge-warning',active:'badge-success',expired:'badge-neutral',suspended:'badge-neutral'};
// Statuses the super admin sets by hand, with the default length in days.
const STATUS_OPTIONS=[['active','Active','Paid for {n} days from today. A later paid date is kept.',30],['trial','Free trial','Free trial for {n} days from today. Any paid period is cleared.',14],['suspended','Suspended','The subscription counts as expired. The clinic sees everything disabled and is asked to pay its dues. Records are kept.',null]];

function DecideDialog({org,payment,decision,onClose,onSaved}){
 const [months,setMonths]=useState('1'),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const approve=decision==='approve';
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{onSaved(await api(`superadmin/clinics/${org.id}/payments/${payment.id}/${decision}`,approve?{months:Number(months)}:{note}));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title={approve?t('Approve payment'):t('Reject payment')} description={`${org.name} · ${payment.reference}`} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <p>{t('{amount} by {method} for the {plan} plan.',{amount:money(payment.amount),method:t(payment.method),plan:payment.planName})}</p>
   {approve?<label>{t('Months paid for')}<select value={months} onChange={e=>setMonths(e.target.value)}>{[1,2,3,6,12].map(m=><option key={m} value={m}>{m}</option>)}</select></label>
   :<label>{t('Reason (shown to the clinic)')}<input required minLength={2} maxLength={200} value={note} onChange={e=>setNote(e.target.value)} placeholder={t('e.g. Payment not received')}/></label>}
   <p className="hint">{approve?t('Check that the money arrived in your account before approving.'):t('The clinic can send a new payment after a rejection.')}</p>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className={approve?'primary':'danger'} disabled={busy||(!approve&&note.trim().length<2)}>{busy?t('Saving…'):approve?t('Approve'):t('Reject')}</button></div>
  </form>
 </Dialog>;
}

function StatusDialog({org,onClose,onSaved}){
 // Always starts on Active: suspending is never the default.
 const [status,setStatus]=useState('active'),[days,setDays]=useState('30'),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const choose=k=>{setStatus(k);const d=STATUS_OPTIONS.find(o=>o[0]===k)[3];if(d)setDays(String(d));};
 const suspend=status==='suspended',n=Number(days),validDays=Number.isInteger(n)&&n>=1&&n<=366;
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{await api(`superadmin/clinics/${org.id}/status`,suspend?{status,reason}:{status,days:n});onSaved(status);}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title={t('Change status')} description={org.name} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <fieldset className="role-picker"><legend>{t('Status')}</legend>
    {STATUS_OPTIONS.map(([k,label,desc,d])=><label key={k} className={'role-option'+(status===k?' chosen':'')}><input type="radio" name="status" value={k} checked={status===k} onChange={()=>choose(k)}/><span><strong>{t(label)}</strong><small>{t(desc,{n:d})}</small></span></label>)}
   </fieldset>
   {suspend?<label>{t('Reason')} <span className="optional">{t('Shown to the clinic')}</span><input maxLength={200} value={reason} onChange={e=>setReason(e.target.value)} placeholder={t('e.g. Dues for November not paid')}/></label>
   :<label>{t('Days')}<input type="number" min="1" max="366" step="1" required value={days} onChange={e=>setDays(e.target.value)}/><small className="hint">{validDays?t('Ends {date}',{date:date(new Date(Math.max(Date.now()+n*86_400_000,status==='active'&&org.paidUntil?Date.parse(org.paidUntil):0)).toISOString())}):t('1–366 days.')}</small></label>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className={suspend?'danger':'primary'} disabled={busy||(!suspend&&!validDays)}>{busy?t('Saving…'):suspend?t('Suspend clinic'):t('Save status')}</button></div>
  </form>
 </Dialog>;
}

/** Moves a clinic to another plan; its trial and paid period do not change. */
function PlanDialog({org,onClose,onSaved}){
 const load=useLoad(()=>api('superadmin/settings'),[]),options=load.data,[plan,setPlan]=useState({planId:org.plan.id,modules:org.plan.id==='custom'?org.plan.modules:[]}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const known=options&&(plan.planId==='custom'||options.plans.some(p=>p.id===plan.planId));
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{await api(`superadmin/clinics/${org.id}/plan`,planPayload(plan));onSaved();}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title={t('Change plan')} description={org.name} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   {!options?<LoadGate load={load} card={false} rows={3} title={t('Plans could not be loaded')}/>:<PlanPicker options={options} value={plan} onChange={setPlan}/>}
   <p className="hint">{t('The trial and paid dates stay the same. No screens are switched on or off.')}</p>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||!known||!planReady(plan)}>{busy?t('Saving…'):t('Save plan')}</button></div>
  </form>
 </Dialog>;
}

/** Every user of every clinic: disable or enable, and reset passwords. */
export function AllUsersPage({notify}){
 const [error,setError]=useState(''),[query,setQuery]=useState(''),[resetting,setResetting]=useState(null),[busy,setBusy]=useState('');
 const list=useLoad(()=>api('superadmin/users'),[]),users=list.data,load=list.retry;
 const q=query.trim().toLowerCase();
 const shown=(users||[]).filter(u=>[u.name,u.email,u.clinic,u.roleLabel].join(' ').toLowerCase().includes(q));
 const toggle=async u=>{setBusy(u.id);setError('');try{await api(`superadmin/users/${u.tenant}/${u.id}`,{active:!u.active},'PATCH');load();notify(u.active?t('{name} can no longer sign in.',{name:u.name}):t('{name} can sign in again.',{name:u.name}));}catch(e){setError(e.message);}finally{setBusy('');}};
 return <>
  <PageHeader title={t('All users')} description={t('Everyone registered in CareAxis, in every clinic.')}/>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar"><SearchField label={t('Search users')} placeholder={t('Name, email, clinic or role')} value={query} onChange={setQuery}/><span className="toolbar-note">{users?plural(users.length,'{n} user','{n} users'):''}</span></div>
   <LoadGate load={list} card={false} title={t('Users could not be loaded')}>{()=>users.length&&!shown.length?<NoMatch title={t('No users found')} query={query.trim()} onClear={()=>setQuery('')}/>:!shown.length?<Empty icon="users" title={t('No users found')} detail={t('Clinic staff appear here once they are added.')}/>
   :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Name')}</th><th>{t('Email')}</th><th>{t('Clinic')}</th><th>{t('Role')}</th><th>{t('Status')}</th><th>{t('Last sign-in')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
    <tbody>{shown.map(u=><tr key={u.tenant+u.id} className={u.active?'':'inactive'}>
     <td><strong>{u.name}</strong>{u.accountOwner&&<span className="sub">{t('Account owner')}</span>}</td><td>{u.email}</td><td>{u.clinic}</td><td>{t(u.roleLabel)}</td>
     <td><span className={'badge '+(u.active?'badge-success':'badge-neutral')}>{u.active?t('Active'):t('Disabled')}</span></td><td className="nowrap">{u.lastLoginAt?date(u.lastLoginAt):<span className="muted">—</span>}</td>
     <td className="row-actions"><IconButton icon="key" label={t('Reset password of {name}',{name:u.name})} onClick={()=>setResetting(u)}/>{u.active?<IconButton icon="ban" tone="danger" label={t('Disable {name}',{name:u.name})} disabled={busy===u.id} onClick={()=>toggle(u)}/>:<IconButton icon="restore" tone="primary" label={t('Enable {name}',{name:u.name})} disabled={busy===u.id} onClick={()=>toggle(u)}/>}</td>
    </tr>)}</tbody></table></div>}</LoadGate>
  </section>
  {resetting&&<ResetDialog user={resetting} onClose={()=>setResetting(null)} onSaved={()=>{const n=resetting.name;setResetting(null);notify(t('Password reset for {name}. They have been signed out.',{name:n}));}}/>}
 </>;
}

function ResetDialog({user,onClose,onSaved}){
 const [password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{e.preventDefault();if(password!==confirm){setError(t('Passwords do not match.'));return;}setBusy(true);setError('');try{await api(`superadmin/users/${user.tenant}/${user.id}/password`,{password});onSaved();}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title={t('Reset password')} description={`${user.name} · ${user.clinic}`} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <div className="form-row"><label>{t('New password')}<input type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)}/><small className="hint">{t('At least 10 characters with letters and numbers.')}</small></label><label>{t('Confirm new password')}<input type="password" autoComplete="new-password" required value={confirm} onChange={e=>setConfirm(e.target.value)}/></label></div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||!password||password!==confirm}>{busy?t('Saving…'):t('Reset password')}</button></div>
  </form>
 </Dialog>;
}

export function SubscriptionsPage({notify}){
 const [query,setQuery]=useState(''),[error,setError]=useState(''),[deciding,setDeciding]=useState(null),[filter,setFilter]=useState('all');
 const list=useLoad(()=>api('superadmin/clinics'),[]),orgs=list.data,load=list.retry;
 const [changing,setChanging]=useState(null),[planning,setPlanning]=useState(null);
 // "Payment under review" also lists suspended clinics that have sent a payment.
 const inFilter=(o,s)=>s==='all'||o.status===s||(s==='pending'&&(o.payments||[]).some(p=>p.status==='pending'));
 const q=query.trim().toLowerCase(),shown=(orgs||[]).filter(o=>inFilter(o,filter)&&[o.name,o.email,o.phone,o.city,...(o.payments||[]).map(p=>p.reference)].join(' ').toLowerCase().includes(q));
 const count=s=>(orgs||[]).filter(o=>inFilter(o,s)).length;
 return <>
  <PageHeader title={t('Clinics and subscriptions')} description={t('Every clinic workspace, its users, trial, payments and access.')}/>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar"><SearchField label={t('Search clinics')} placeholder={t('Clinic, email, phone, city or payment reference')} value={query} onChange={setQuery}/><div className="segmented scroll" role="group" aria-label={t('Filter by status')}>{[['all','All'],['pending','Payment under review'],['trial','Free trial'],['active','Active'],['expired','Trial ended'],['suspended','Suspended']].map(([k,l])=><button key={k} aria-pressed={filter===k} className={filter===k?'active':''} onClick={()=>setFilter(k)}>{t(l)}{orgs&&<span className="count">{count(k)}</span>}</button>)}</div></div>
   <LoadGate load={list} card={false} title={t('Clinics could not be loaded')}>{()=>orgs.length&&!shown.length?<NoMatch title={t('No clinics found')} query={query.trim()} filtered={filter!=='all'} onClear={()=>{setQuery('');setFilter('all');}}/>:!shown.length?<Empty icon="users" title={t('No clinics here')} detail={t('Clinics that sign up appear here.')}/>
   :<div className="history-list pad">{shown.map(o=><article key={o.id} className="card pad org-card">
    <header><div><strong>{o.name}</strong><span className="sub">{o.main?t('Main workspace (server owner)'):[o.email,o.phone,o.city].filter(Boolean).join(' · ')}</span></div><span className="org-badges">{!o.main&&<span className={'badge '+STATUS_CLASS[o.status]}>{t(STATUS_TEXT[o.status])}</span>}</span></header>
    <p className="muted">{plural(o.users,'{n} user','{n} users')}{!o.main&&<> · {t('Joined {date}',{date:date(o.createdAt)})} · {o.status==='suspended'?t('Subscription suspended'):o.status==='active'?t('Paid until {date}.',{date:date(o.paidUntil)}):t('Trial ends {date}',{date:date(o.trialEndsAt)})}</>}</p>
    <p><strong>{t('Plan: {plan}',{plan:t(o.plan.name)})}</strong>{o.plan.price!=null&&<> · {t('{amount} per month',{amount:money(o.plan.price)})}</>}<span className="sub">{moduleNames(o.plan.modules)}</span></p>
    {o.status==='suspended'&&o.suspendReason&&<p className="hint">{t('Suspended: {reason}',{reason:o.suspendReason})}</p>}
    {!o.main&&<div className="form-actions start"><button className="secondary small" onClick={()=>setChanging(o)}><Icon name="edit" size={15}/>{t('Change status')}</button><button className="secondary small" onClick={()=>setPlanning(o)}><Icon name="edit" size={15}/>{t('Change plan')}</button></div>}
    {o.payments?.length>0&&<div className="tablewrap"><table className="table compact"><thead><tr><th>{t('Date')}</th><th>{t('Plan')}</th><th>{t('Method')}</th><th>{t('Reference')}</th><th className="num">{t('Amount')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
     <tbody>{[...o.payments].reverse().map(p=><tr key={p.id}><td className="nowrap">{date(p.submittedAt)}</td><td>{p.planName}</td><td>{t(p.method)}</td><td className="mono">{p.reference}</td><td className="num">{money(p.amount)}</td>
      <td><span className={'badge '+(p.status==='approved'?'badge-success':p.status==='rejected'?'badge-neutral':'badge-warning')}>{t(p.status==='approved'?'Approved':p.status==='rejected'?'Rejected':'Under review')}</span>{p.note&&<span className="sub">{p.note}</span>}</td>
      <td className="row-actions">{p.status==='pending'&&<><button className="ghost strong" onClick={()=>setDeciding({org:o,payment:p,decision:'approve'})}>{t('Approve')}</button><button className="ghost danger-text" onClick={()=>setDeciding({org:o,payment:p,decision:'reject'})}>{t('Reject')}</button></>}</td></tr>)}</tbody></table></div>}
   </article>)}</div>}</LoadGate>
  </section>
  {changing&&<StatusDialog org={changing} onClose={()=>setChanging(null)} onSaved={s=>{const n=changing.name;setChanging(null);load();notify(t(s==='suspended'?'{name} is suspended.':s==='trial'?'{name} is on a free trial.':'{name} is active.',{name:n}));}}/>}
  {planning&&<PlanDialog org={planning} onClose={()=>setPlanning(null)} onSaved={()=>{const n=planning.name;setPlanning(null);load();notify(t('Plan of {name} changed.',{name:n}));}}/>}
  {deciding&&<DecideDialog {...deciding} onClose={()=>setDeciding(null)} onSaved={()=>{const approved=deciding.decision==='approve';setDeciding(null);load();notify(approved?t('Payment approved.'):t('Payment rejected.'));}}/>}
 </>;
}

/** The owner publishes their own pharmacy list as the starter list for new clinics (quantities are not copied). */
function StarterMedicines({notify}){
 const load=useLoad(()=>api('superadmin/starter'),[]),info=load.data,setInfo=load.setData,[busy,setBusy]=useState(''),[error,setError]=useState('');
 const run=async(kind)=>{setBusy(kind);setError('');try{const r=kind==='copy'?await api('superadmin/starter/from-main-stock',{}):await api('superadmin/starter',undefined,'DELETE');setInfo(r);notify(kind==='copy'?t('Starter list updated: {n} medicines.',{n:r.count}):t('Starter list set back to the built-in list.'));}catch(e){setError(e.message);}finally{setBusy('');}};
 return <section className="card pad settings-section" aria-labelledby="starter-h">
  <h2 id="starter-h" className="card-title"><Icon name="pill" size={18}/>{t('Starter medicine list')}</h2>
  <p className="muted">{t('Loaded automatically, with price and discount and stock 0, into every new clinic and into any clinic whose pharmacy is empty. Clinics that already have medicines can add the missing ones from their Pharmacy page.')}</p>
  {!info?<LoadGate load={load} card={false} rows={1} title={t('The starter list could not be loaded')}/>:<p><strong>{t('{n} medicines in the starter list',{n:info.count})}</strong> · <span className="muted">{info.source==='built-in'?t('Built-in list'):t('Copied from the main workspace, {date}',{date:date(info.updatedAt)})}</span></p>}
  {error&&<div className="error" role="alert">{error}</div>}
  <div className="form-actions start"><button className="secondary" disabled={!!busy} onClick={()=>run('copy')}>{busy==='copy'?t('Saving…'):t('Replace with main workspace stock')}</button>{info?.source==='custom'&&<button className="secondary" disabled={!!busy} onClick={()=>run('clear')}>{busy==='clear'?t('Saving…'):t('Use the built-in list')}</button>}</div>
  <p className="hint">{t('Replacing uses the active medicines in the main workspace pharmacy right now. Quantities are never shared.')}</p>
 </section>;
}

const editable=v=>({...v,setupFee:String(v.setupFee),modulePrices:Object.fromEntries(Object.entries(v.modulePrices).map(([k,p])=>[k,String(p)])),plans:v.plans.map(p=>({...p,price:String(p.price)}))});
export function PlatformSettingsPage({notify}){
 const load=useLoad(()=>api('superadmin/settings'),[]),[s,setS]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dirty,setDirty]=useState(false);
 useEffect(()=>{const v=load.data;if(v&&!dirty)setS(editable(v));},[load.data]);
 const set=(k,v)=>{setDirty(true);setS(p=>({...p,[k]:v}));};
 const setPlan=(i,k,v)=>set('plans',s.plans.map((p,j)=>j===i?{...p,[k]:v}:p));
 const save=async e=>{e.preventDefault();setBusy(true);setError('');try{const v=await api('superadmin/settings',{trialDays:Number(s.trialDays),signupOpen:s.signupOpen,paymentInstructions:s.paymentInstructions,plans:s.plans.map(p=>({...(p.id?{id:p.id}:{}),name:p.name,price:Number(p.price),description:p.description,modules:p.modules,branches:!!p.branches})),setupFee:Number(s.setupFee),modulePrices:Object.fromEntries(MODULES.map(([id])=>[id,Number(s.modulePrices[id])]))},'PUT');setS(editable(v));setDirty(false);notify(t('Platform settings saved.'));}catch(err){setError(err.message);}finally{setBusy(false);}};
 if(!s)return <LoadGate load={load} title={t('Platform settings could not be loaded')}/>;
 return <>
  <PageHeader title={t('Plans and sign-up')} description={t('What new clinics see when they create an account.')}/>
  <form className="card pad form settings-section" onSubmit={save}>
   <label className="check-row"><input type="checkbox" checked={s.signupOpen} onChange={e=>set('signupOpen',e.target.checked)}/>{t('Allow new clinics to sign up')}</label>
   <label>{t('Free trial length (days)')}<input type="number" min="1" max="90" step="1" required value={s.trialDays} onChange={e=>set('trialDays',e.target.value)}/></label>
   <div className="picker-head"><strong>{t('Plans')}</strong><span className="muted">{t('Monthly prices in rupees. Clinics choose one at sign-up or in Settings.')}</span></div>
   {s.plans.map((p,i)=><div key={p.id||i} className="plan-line">
    <label>{t('Plan name')}<input required minLength={2} maxLength={60} value={p.name} onChange={e=>setPlan(i,'name',e.target.value)}/></label>
    <label>{t('Price per month (Rs.)')}<input type="number" min="1" step="1" required value={p.price} onChange={e=>setPlan(i,'price',e.target.value)}/></label>
    <label className="grow">{t('Description')} <span className="optional">{t('Optional')}</span><input maxLength={200} value={p.description} onChange={e=>setPlan(i,'description',e.target.value)}/></label>
    <button type="button" className="ghost icon" aria-label={t('Remove plan {n}',{n:i+1})} onClick={()=>set('plans',s.plans.filter((_,j)=>j!==i))}><Icon name="close" size={14}/></button>
    <div className="plan-modules" role="group" aria-label={t('Modules')}>{MODULES.map(([id,name])=><label key={id} className="check-row"><input type="checkbox" checked={p.modules.includes(id)} onChange={e=>setPlan(i,'modules',e.target.checked?[...p.modules,id]:p.modules.filter(x=>x!==id))}/>{t(name)}</label>)}<label className="check-row"><input type="checkbox" checked={!!p.branches} onChange={e=>setPlan(i,'branches',e.target.checked)}/>{t('Multiple branches')} ({t('Coming soon')})</label></div>
   </div>)}
   <button type="button" className="secondary small" disabled={s.plans.length>=6} onClick={()=>set('plans',[...s.plans,{name:'',price:'',description:'',modules:MODULES.map(([id])=>id),branches:false}])}><Icon name="plus" size={14}/>{t('Add plan')}</button>
   <label>{t('Installation fee, once per clinic (Rs.)')}<input type="number" min="0" step="1" required value={s.setupFee} onChange={e=>set('setupFee',e.target.value)}/></label>
   <div className="picker-head"><strong>{t('Custom plan')}</strong><span className="muted">{t('Monthly price of each module. A clinic never pays more than a plan that has the same modules.')}</span></div>
   <div className="module-prices">{MODULES.map(([id,name])=><label key={id}>{t('{module} (Rs.)',{module:t(name)})}<input type="number" min="1" step="1" required value={s.modulePrices[id]} onChange={e=>set('modulePrices',{...s.modulePrices,[id]:e.target.value})}/></label>)}</div>
   <label>{t('How to pay')} <span className="optional">{t('Shown to clinics with the payment form')}</span><textarea rows={4} maxLength={1000} value={s.paymentInstructions} onChange={e=>set('paymentInstructions',e.target.value)} placeholder={t('Account title, bank account / IBAN, JazzCash or EasyPaisa number')}/></label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button className="primary" disabled={busy||!dirty}>{busy?t('Saving…'):t('Save changes')}</button></div>
  </form>
  <StarterMedicines notify={notify}/>
 </>;
}
