import React,{useEffect,useState} from 'react';
import {api,Icon,Dialog,Empty,PageHeader,money,date} from './ui.jsx';
import {t} from './i18n.js';

const STATUS_TEXT={trial:'Free trial',pending:'Payment under review',active:'Active',expired:'Trial ended'};
const STATUS_CLASS={trial:'badge-warning',pending:'badge-warning',active:'badge-success',expired:'badge-neutral'};

function DecideDialog({org,payment,decision,onClose,onSaved}){
 const [months,setMonths]=useState('1'),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const approve=decision==='approve';
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{onSaved(await api(`platform/organizations/${org.id}/payments/${payment.id}/${decision}`,approve?{months:Number(months)}:{note}));}catch(err){setError(err.message);}finally{setBusy(false);}};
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

export function SubscriptionsPage({notify}){
 const [orgs,setOrgs]=useState(null),[error,setError]=useState(''),[deciding,setDeciding]=useState(null),[filter,setFilter]=useState('all');
 const load=()=>api('platform/organizations').then(setOrgs).catch(e=>setError(e.message));
 useEffect(()=>{load();},[]);
 const shown=(orgs||[]).filter(o=>filter==='all'||o.status===filter);
 const count=s=>(orgs||[]).filter(o=>s==='all'||o.status===s).length;
 return <>
  <PageHeader title={t('Clinics and subscriptions')} description={t('Workspaces created through sign-up, their trials and payments.')}/>
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar"><div className="segmented" role="group" aria-label={t('Filter by status')}>{[['all','All'],['pending','Payment under review'],['trial','Free trial'],['active','Active'],['expired','Trial ended']].map(([k,l])=><button key={k} aria-pressed={filter===k} className={filter===k?'active':''} onClick={()=>setFilter(k)}>{t(l)}<span className="count">{count(k)}</span></button>)}</div></div>
   {!orgs?<p className="muted pad" role="status">{t('Loading…')}</p>:!shown.length?<Empty icon="users" title={t('No clinics here')} detail={t('Clinics that sign up appear here.')}/>
   :<div className="history-list pad">{shown.map(o=><article key={o.id} className="card pad org-card">
    <header><div><strong>{o.name}</strong><span className="sub">{[o.email,o.phone,o.city].filter(Boolean).join(' · ')}</span></div><span className={'badge '+STATUS_CLASS[o.status]}>{t(STATUS_TEXT[o.status])}</span></header>
    <p className="muted">{t('Joined {date}',{date:date(o.createdAt)})} · {o.status==='active'?t('Paid until {date}.',{date:date(o.paidUntil)}):t('Trial ends {date}',{date:date(o.trialEndsAt)})}</p>
    {o.payments.length>0&&<div className="tablewrap"><table className="table compact"><thead><tr><th>{t('Date')}</th><th>{t('Plan')}</th><th>{t('Method')}</th><th>{t('Reference')}</th><th className="num">{t('Amount')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
     <tbody>{[...o.payments].reverse().map(p=><tr key={p.id}><td className="nowrap">{date(p.submittedAt)}</td><td>{p.planName}</td><td>{t(p.method)}</td><td className="mono">{p.reference}</td><td className="num">{money(p.amount)}</td>
      <td><span className={'badge '+(p.status==='approved'?'badge-success':p.status==='rejected'?'badge-neutral':'badge-warning')}>{t(p.status==='approved'?'Approved':p.status==='rejected'?'Rejected':'Under review')}</span>{p.note&&<span className="sub">{p.note}</span>}</td>
      <td className="row-actions">{p.status==='pending'&&<><button className="ghost strong" onClick={()=>setDeciding({org:o,payment:p,decision:'approve'})}>{t('Approve')}</button><button className="ghost danger-text" onClick={()=>setDeciding({org:o,payment:p,decision:'reject'})}>{t('Reject')}</button></>}</td></tr>)}</tbody></table></div>}
   </article>)}</div>}
  </section>
  {deciding&&<DecideDialog {...deciding} onClose={()=>setDeciding(null)} onSaved={()=>{const approved=deciding.decision==='approve';setDeciding(null);load();notify(approved?t('Payment approved.'):t('Payment rejected.'));}}/>}
 </>;
}

/** The owner publishes their own pharmacy list as the starter list for new clinics (quantities are not copied). */
function StarterMedicines({notify}){
 const [info,setInfo]=useState(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
 useEffect(()=>{api('platform/starter-medicines').then(setInfo).catch(e=>setError(e.message));},[]);
 const run=async(kind)=>{setBusy(kind);setError('');try{const r=kind==='copy'?await api('platform/starter-medicines/from-my-stock',{}):await api('platform/starter-medicines',undefined,'DELETE');setInfo(r);notify(kind==='copy'?t('Starter list updated: {n} medicines.',{n:r.count}):t('Starter list removed.'));}catch(e){setError(e.message);}finally{setBusy('');}};
 return <section className="card pad settings-section" aria-labelledby="starter-h">
  <h2 id="starter-h" className="card-title"><Icon name="pill" size={18}/>{t('Starter medicine list')}</h2>
  <p className="muted">{t('New clinics get these medicines with their price and discount, and stock 0. Clinics that already have an account can load them from their Pharmacy page.')}</p>
  {!info?error?null:<p className="muted" role="status">{t('Loading…')}</p>:<p><strong>{info.count?t('{n} medicines in the starter list',{n:info.count}):t('No starter list yet')}</strong>{info.updatedAt&&<span className="muted"> · {t('Updated {date}',{date:date(info.updatedAt)})}</span>}</p>}
  {error&&<div className="error" role="alert">{error}</div>}
  <div className="form-actions start"><button className="primary" disabled={!!busy} onClick={()=>run('copy')}>{busy==='copy'?t('Saving…'):t('Copy from my pharmacy stock')}</button>{info?.count>0&&<button className="secondary" disabled={!!busy} onClick={()=>run('clear')}>{busy==='clear'?t('Saving…'):t('Remove starter list')}</button>}</div>
  <p className="hint">{t('Copying replaces the list with the active medicines in your own Pharmacy stock right now. Your quantities are never shared.')}</p>
 </section>;
}

export function PlatformSettingsPage({notify}){
 const [s,setS]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dirty,setDirty]=useState(false);
 useEffect(()=>{api('platform/settings').then(v=>setS({...v,plans:v.plans.map(p=>({...p,price:String(p.price)}))})).catch(e=>setError(e.message));},[]);
 const set=(k,v)=>{setDirty(true);setS(p=>({...p,[k]:v}));};
 const setPlan=(i,k,v)=>set('plans',s.plans.map((p,j)=>j===i?{...p,[k]:v}:p));
 const save=async e=>{e.preventDefault();setBusy(true);setError('');try{const v=await api('platform/settings',{trialDays:Number(s.trialDays),signupOpen:s.signupOpen,paymentInstructions:s.paymentInstructions,plans:s.plans.map(p=>({...(p.id?{id:p.id}:{}),name:p.name,price:Number(p.price),description:p.description}))},'PUT');setS({...v,plans:v.plans.map(p=>({...p,price:String(p.price)}))});setDirty(false);notify(t('Platform settings saved.'));}catch(err){setError(err.message);}finally{setBusy(false);}};
 if(!s)return error?<div className="error" role="alert">{error}</div>:<p className="muted" role="status">{t('Loading…')}</p>;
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
   </div>)}
   <button type="button" className="secondary small" disabled={s.plans.length>=6} onClick={()=>set('plans',[...s.plans,{name:'',price:'',description:''}])}><Icon name="plus" size={14}/>{t('Add plan')}</button>
   <label>{t('How to pay')} <span className="optional">{t('Shown to clinics with the payment form')}</span><textarea rows={4} maxLength={1000} value={s.paymentInstructions} onChange={e=>set('paymentInstructions',e.target.value)} placeholder={t('Account title, bank account / IBAN, JazzCash or EasyPaisa number')}/></label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button className="primary" disabled={busy||!dirty}>{busy?t('Saving…'):t('Save changes')}</button></div>
  </form>
  <StarterMedicines notify={notify}/>
 </>;
}
