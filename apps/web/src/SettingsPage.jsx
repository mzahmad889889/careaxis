import React,{useEffect,useState} from 'react';
import {api,Icon,PageHeader,money,date} from './ui.jsx';
import {t} from './i18n.js';
import {ChangePasswordDialog} from './UsersPage.jsx';
import {PaymentFields,paymentPayload,paymentReady} from './SignupPage.jsx';

const STATUS_TEXT={trial:'Free trial',pending:'Payment under review',active:'Active',expired:'Expired',suspended:'Suspended'};
const STATUS_CLASS={trial:'badge-warning',pending:'badge-warning',active:'badge-success',expired:'badge-neutral',suspended:'badge-danger'};

function Subscription({organization,onChanged,notify}){
 const [options,setOptions]=useState(null),[pay,setPay]=useState({planId:'',method:'',amount:'',reference:''}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{api('signup/options').then(setOptions).catch(e=>setError(e.message));},[]);
 const pending=organization.payments?.some(p=>p.status==='pending');
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{await api('subscription/payment',paymentPayload(pay));setPay({planId:'',method:'',amount:'',reference:''});await onChanged();notify(t('Payment sent for review.'));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <section className="card pad settings-section" aria-labelledby="sub-head">
  <div className="card-head-inline"><h2 id="sub-head" className="card-title">{t('Subscription')}</h2><span className={'badge '+STATUS_CLASS[organization.status]}>{t(STATUS_TEXT[organization.status])}</span></div>
  <p className="muted">{organization.status==='active'?t('Paid until {date}.',{date:date(organization.until)}):organization.status==='suspended'?t('Your subscription is suspended. Send your payment below; the workspace opens again when it is approved.'):organization.status==='expired'?t('Your subscription has ended. Send your payment to continue using the workspace.'):t('{n} days left in your free trial.',{n:organization.daysLeft})}</p>
  {organization.payments?.length>0&&<div className="tablewrap"><table className="table compact"><thead><tr><th>{t('Date')}</th><th>{t('Plan')}</th><th>{t('Method')}</th><th>{t('Reference')}</th><th className="num">{t('Amount')}</th><th>{t('Status')}</th></tr></thead>
   <tbody>{[...organization.payments].reverse().map(p=><tr key={p.id}><td className="nowrap">{date(p.submittedAt)}</td><td>{p.planName}</td><td>{t(p.method)}</td><td className="mono">{p.reference}</td><td className="num">{money(p.amount)}</td>
    <td><span className={'badge '+(p.status==='approved'?'badge-success':p.status==='rejected'?'badge-neutral':'badge-warning')}>{t(p.status==='approved'?'Approved':p.status==='rejected'?'Rejected':'Under review')}</span>{p.note&&<span className="sub">{p.note}</span>}</td></tr>)}</tbody></table></div>}
  {pending?<p className="hint">{t('Your latest payment is being reviewed by the CareAxis team.')}</p>
  :!options?<p className="muted" role="status">{t('Loading…')}</p>
  :!options.plans.length?<p className="hint">{t('Plans are not published yet. The CareAxis team will contact you.')}</p>
  :<form className="form" onSubmit={submit}>
   <h3>{organization.status==='active'?t('Renew or change plan'):t('Send payment')}</h3>
   <PaymentFields options={options} value={pay} onChange={setPay}/>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button className="primary" disabled={busy||!paymentReady(pay)}>{busy?t('Sending…'):t('Send for review')}</button></div>
  </form>}
 </section>;
}

export default function SettingsPage({me,onMeChanged,notify}){
 const [f,setF]=useState({name:me.name,phone:me.phone||''}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[changing,setChanging]=useState(false);
 const dirty=f.name!==me.name||f.phone!==(me.phone||'');
 const save=async e=>{e.preventDefault();setBusy(true);setError('');try{await api('me',{name:f.name,phone:f.phone},'PATCH');await onMeChanged();notify(t('Profile saved.'));}catch(err){setError(err.message);}finally{setBusy(false);}};
 const org=me.organization,hasSubscription=org&&org.daysLeft!==null&&org.daysLeft!==undefined;
 return <>
  <PageHeader title={t('Settings')} description={t('Your profile and sign-in.')}/>
  <div className="settings-grid">
   <section className="card pad settings-section" aria-labelledby="profile-head">
    <h2 id="profile-head" className="card-title"><Icon name="user" size={18}/>{t('My profile')}</h2>
    {me.owner?<>
     <dl className="plain-dl"><div><dt>{t('Email')}</dt><dd>{me.email}</dd></div><div><dt>{t('Role')}</dt><dd>{t(me.roleLabel)}</dd></div></dl>
     <p className="hint">{t('This is the owner account from the server settings (ADMIN_EMAIL and ADMIN_PASSWORD). Change it there.')}</p>
    </>:<form className="form" onSubmit={save}>
     <label>{t('Full name')}<input required minLength={2} maxLength={100} value={f.name} onChange={e=>setF({...f,name:e.target.value})} autoComplete="name"/></label>
     <label>{t('Phone')} <span className="optional">{t('Optional')}</span><input type="tel" pattern="\+?[0-9]{10,15}" maxLength={16} value={f.phone} onChange={e=>setF({...f,phone:e.target.value})} autoComplete="tel"/></label>
     <dl className="plain-dl"><div><dt>{t('Email')}</dt><dd>{me.email}</dd></div><div><dt>{t('Role')}</dt><dd>{t(me.roleLabel)}</dd></div><div><dt>{t('Workspace')}</dt><dd>{org?.name}</dd></div></dl>
     <p className="hint">{t('An administrator changes your email or role.')}</p>
     {error&&<div className="error" role="alert">{error}</div>}
     <div className="form-actions"><button className="primary" disabled={busy||!dirty}>{busy?t('Saving…'):t('Save changes')}</button></div>
    </form>}
   </section>
   <section className="card pad settings-section" aria-labelledby="password-head">
    <h2 id="password-head" className="card-title"><Icon name="shield" size={18}/>{t('Password')}</h2>
    {me.owner?<p className="hint">{t('The owner password is set in the server settings (ADMIN_PASSWORD).')}</p>
    :<><p className="muted">{t('Changing your password signs you out on your other devices.')}</p><div className="form-actions start"><button className="secondary" onClick={()=>setChanging(true)}>{t('Change password')}</button></div></>}
   </section>
   {hasSubscription&&me.role==='admin'&&<Subscription organization={org} onChanged={onMeChanged} notify={notify}/>}
  </div>
  {changing&&<ChangePasswordDialog onClose={()=>setChanging(false)} onSaved={()=>{setChanging(false);notify(t('Password changed.'));}}/>}
 </>;
}
