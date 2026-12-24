import React,{useEffect,useState} from 'react';
import {api,Icon,BrandLogo,orgLogo,PageHeader,money,date} from './ui.jsx';
import {t} from './i18n.js';
import {useLoad} from './resources.js';
import {LoadGate,useDraft,DraftNote,DraftStatus} from './states.jsx';
import {ChangePasswordDialog} from './UsersPage.jsx';
import {PaymentFields,paymentPayload,paymentReady,readLogo} from './SignupPage.jsx';
import {DesktopDownloads,inDesktopApp} from './desktop.jsx';
import {BranchSettings} from './branches.jsx';
import {moduleNames,planPrice} from './plans.jsx';

/** The workspace's plan and its modules. */
function CurrentPlan({plan}){return <p><strong>{t('Your plan: {plan}',{plan:t(plan.name)})}</strong>{plan.price!=null&&<> · {t('{amount} per month',{amount:money(plan.price)})}</>}<span className="sub">{moduleNames(plan.modules)}</span></p>;}

const STATUS_TEXT={trial:'Free trial',pending:'Payment under review',active:'Active',expired:'Trial ended',suspended:'Suspended'};
const STATUS_CLASS={trial:'badge-warning',pending:'badge-warning',active:'badge-success',expired:'badge-neutral',suspended:'badge-neutral'};

function Subscription({organization,onChanged,notify}){
 const load=useLoad(()=>api('signup/options'),[]),options=load.data,[pay,setPay]=useState({planId:'',modules:[],method:'',amount:'',reference:''}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const mine=organization.plan;
 // Starts on the clinic's own plan; after a payment is sent it starts again.
 useEffect(()=>{if(options&&!pay.planId&&(mine.id==='custom'||options.plans.some(p=>p.id===mine.id))){const c={planId:mine.id,modules:mine.id==='custom'?mine.modules:[]};setPay(p=>({...p,...c,amount:String(planPrice(c,options)+(organization.setupDue?options.setupFee:0))}));}},[options,pay.planId]);
 const pending=organization.payments?.some(p=>p.status==='pending');
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{await api('subscription/payment',paymentPayload(pay));setPay({planId:'',modules:[],method:'',amount:'',reference:''});await onChanged();notify(t('Payment sent for review.'));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <section className="card pad settings-section" aria-labelledby="sub-head">
  <div className="card-head-inline"><h2 id="sub-head" className="card-title">{t('Subscription')}</h2><span className={'badge '+STATUS_CLASS[organization.status]}>{t(STATUS_TEXT[organization.status])}</span></div>
  <p className="muted">{organization.status==='active'?t('Paid until {date}.',{date:date(organization.until)}):organization.status==='suspended'?t('Your subscription is suspended. Send your payment for the dues; the workspace opens again once it is approved.'):organization.status==='expired'?t('Your free trial has ended. Send your payment to continue using the workspace.'):t('{n} days left in your free trial.',{n:organization.daysLeft})}</p>
  <CurrentPlan plan={mine}/>
  {organization.payments?.length>0&&<div className="tablewrap"><table className="table compact"><thead><tr><th>{t('Date')}</th><th>{t('Plan')}</th><th>{t('Method')}</th><th>{t('Reference')}</th><th className="num">{t('Amount')}</th><th>{t('Status')}</th></tr></thead>
   <tbody>{[...organization.payments].reverse().map(p=><tr key={p.id}><td className="nowrap">{date(p.submittedAt)}</td><td>{p.planName}</td><td>{t(p.method)}</td><td className="mono">{p.reference}</td><td className="num">{money(p.amount)}</td>
    <td><span className={'badge '+(p.status==='approved'?'badge-success':p.status==='rejected'?'badge-neutral':'badge-warning')}>{t(p.status==='approved'?'Approved':p.status==='rejected'?'Rejected':'Under review')}</span>{p.note&&<span className="sub">{p.note}</span>}</td></tr>)}</tbody></table></div>}
  {pending?<p className="hint">{t('Your latest payment is being reviewed by the CareAxis team.')}</p>
  :!options?<LoadGate load={load} card={false} rows={2} title={t('Payment options could not be loaded')}/>
  :<form className="form" onSubmit={submit}>
   <h3>{organization.status==='active'?t('Renew or change plan'):t('Send payment')}</h3>
   <PaymentFields options={options} value={pay} onChange={setPay} setupDue={organization.setupDue}/>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button className="primary" disabled={busy||!paymentReady(pay)}>{busy?t('Sending…'):t('Send for review')}</button></div>
  </form>}
 </section>;
}

/** What prints at the top and bottom of every A4 lab report: address, contact details and signature blocks. */
function ReportSettings({notify,several}){
 const load=useLoad(()=>api('report-settings'),[]),[s,setS]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dirty,setDirty]=useState(false);
 const start=v=>{const sig=[...(v.signatures||[])];while(sig.length<2)sig.push({title:'',lines:''});setS({...v,signatures:sig});setDirty(false);};
 const draft=useDraft(load.data?'settings:report':'',s,dirty,d=>{setS(d);setDirty(true);});
 useEffect(()=>{if(load.data&&!dirty)start(load.data);},[load.data]);
 const set=(k,v)=>{setDirty(true);setS(p=>({...p,[k]:v}));};
 const setSign=(i,k,v)=>set('signatures',s.signatures.map((x,j)=>j===i?{...x,[k]:v}:x));
 const save=async e=>{e.preventDefault();setBusy(true);setError('');try{const v=await api('report-settings',{heading:s.heading||'',address:s.address,phone:s.phone,email:s.email,collectedAt:s.collectedAt,signatures:s.signatures.filter(x=>x.title.trim()||x.lines.trim())},'PUT');draft.again();start(v);notify(t('Report header saved.'));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <section className="card pad settings-section" aria-labelledby="report-head">
  <h2 id="report-head" className="card-title"><Icon name="report" size={18}/>{t('Lab report header')}</h2>
  <p className="muted">{t('Printed on every A4 lab report with your workspace name and logo.')}{several&&<> {t('A branch prints its own address and phone.')}</>}</p>
  {!s?<LoadGate load={load} card={false} rows={3} title={t('The report header could not be loaded')}/>
  :<form className="form" onSubmit={save}>
   <DraftNote draft={draft} onDiscard={()=>{draft.again();start(load.data);}}/>
   <label>{t('Report heading')} <span className="optional">{t('Blank uses the workspace name with LABORATORY')}</span><input maxLength={80} value={s.heading||''} onChange={e=>set('heading',e.target.value)} placeholder={t('e.g. Example Care LABORATORY')}/></label>
   <label>{t('Address')} <span className="optional">{t('Optional')}</span><input maxLength={200} value={s.address} onChange={e=>set('address',e.target.value)}/></label>
   <div className="form-row"><label>{t('Phone')} <span className="optional">{t('Optional')}</span><input maxLength={60} value={s.phone} onChange={e=>set('phone',e.target.value)}/></label><label>{t('Email')} <span className="optional">{t('Optional')}</span><input type="email" maxLength={120} value={s.email} onChange={e=>set('email',e.target.value)}/></label></div>
   <label>{t('Sample collected at')} <span className="optional">{t('Blank uses the workspace name')}</span><input maxLength={100} value={s.collectedAt} onChange={e=>set('collectedAt',e.target.value)}/></label>
   {s.signatures.map((x,i)=><div key={i} className="form-row">
    <label>{t('Signature {n}: name or role',{n:i+1})} <span className="optional">{t('Optional')}</span><input maxLength={80} value={x.title} onChange={e=>setSign(i,'title',e.target.value)} placeholder={i===0?t('e.g. Medical Lab Technician'):t('e.g. Dr. name')}/></label>
    <label>{t('Qualifications')} <span className="optional">{t('One per line')}</span><textarea rows={2} maxLength={200} value={x.lines} onChange={e=>setSign(i,'lines',e.target.value)}/></label>
   </div>)}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><DraftStatus draft={draft}/><button className="primary" disabled={busy||!dirty}>{busy?t('Saving…'):t('Save changes')}</button></div>
  </form>}
 </section>;
}

/** The clinic's own logo. A chosen file is shown first and only saved with the button. */
function LogoSettings({organization,onChanged,notify}){
 // null: nothing chosen, '': remove it, otherwise the new image.
 const [next,setNext]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const shown=next??orgLogo(organization);
 const choose=async e=>{const input=e.target,file=input.files?.[0];if(!file)return;setError('');try{setNext(await readLogo(file));}catch(err){setError(err.message);}finally{input.value='';}};
 const save=async()=>{setBusy(true);setError('');try{await (next?api('organization/logo',{logo:next},'PUT'):api('organization/logo',undefined,'DELETE'));await onChanged();setNext(null);notify(next?t('Logo saved.'):t('Logo removed.'));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <section className="card pad settings-section" aria-labelledby="logo-head">
  <h2 id="logo-head" className="card-title"><Icon name="upload" size={18}/>{t('Clinic logo')}</h2>
  <p className="muted">{t('Shown in the sidebar and printed on A4 lab reports. Without one, the CareAxis logo is used.')}</p>
  <div className="logo-picker">
   <div className="logo-preview">{shown?<img src={shown} alt={t('Logo preview')} onError={()=>{if(next){setNext(null);setError(t('The file could not be read.'));}}}/>:<BrandLogo/>}</div>
   <div><label className="secondary file-button">{shown?t('Change logo'):t('Upload logo')}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={choose}/></label>
    {shown&&<button type="button" className="ghost" disabled={busy} onClick={()=>{setError('');setNext(organization?.hasLogo?'':null);}}>{t('Remove')}</button>}
    <small className="hint">{t('PNG, JPEG or WebP, up to 300 KB.')}</small></div>
  </div>
  {error&&<div className="error" role="alert">{error}</div>}
  {next!==null&&<div className="form-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{setNext(null);setError('');}}>{t('Cancel')}</button><button type="button" className="primary" disabled={busy} onClick={save}>{busy?t('Saving…'):t('Save changes')}</button></div>}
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
   {!inDesktopApp&&<section className="card pad settings-section" aria-labelledby="desktop-head"><h2 id="desktop-head" className="card-title"><Icon name="monitor" size={18}/>{t('Desktop app')}</h2><p className="muted">{t('Open CareAxis from its own icon, in its own window. It uses the same account and records, and needs the internet.')}</p><DesktopDownloads/></section>}
   {me.role==='admin'&&!org?.blocked&&<LogoSettings organization={org} onChanged={onMeChanged} notify={notify}/>}
   {me.role==='admin'&&!org?.blocked&&(me.canAddBranches||me.branches.length>1)&&<BranchSettings me={me} onChanged={onMeChanged} notify={notify}/>}
   {me.role==='admin'&&!org?.blocked&&<ReportSettings notify={notify} several={me.branches.length>1}/>}
   {!hasSubscription&&org?.plan&&me.role==='admin'&&<section className="card pad settings-section" aria-labelledby="plan-head"><h2 id="plan-head" className="card-title">{t('Plan')}</h2><CurrentPlan plan={org.plan}/></section>}
   {hasSubscription&&me.role==='admin'&&<Subscription organization={org} onChanged={onMeChanged} notify={notify}/>}
  </div>
  {changing&&<ChangePasswordDialog onClose={()=>setChanging(false)} onSaved={()=>{setChanging(false);notify(t('Password changed.'));}}/>}
 </>;
}
