import React,{useState} from 'react';
import {api,Icon,money} from './ui.jsx';
import {t,plural} from './i18n.js';
import {useLoad} from './resources.js';
import {LoadGate,ConnectionBanner} from './states.jsx';

const LOGO_TYPES=['image/png','image/jpeg','image/webp'],LOGO_MAX=300_000;
const STEPS=['Business details','Logo and address','Plan and payment'];

/** Reads an image file as a data URL after checking type and size in the browser (the server checks again). */
export function readLogo(file){
 return new Promise((resolve,reject)=>{
  if(!LOGO_TYPES.includes(file.type))return reject(new Error(t('Choose a PNG, JPEG or WebP image.')));
  if(file.size>LOGO_MAX)return reject(new Error(t('The logo must be 300 KB or smaller.')));
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error(t('The file could not be read.')));
  reader.readAsDataURL(file);
 });
}

/** Payment fields shared by sign-up and Settings → Subscription. Payments are made outside the app. */
export function PaymentFields({options,value,onChange}){
 const set=(k,v)=>onChange({...value,[k]:v});
 const plan=options.plans.find(p=>p.id===value.planId);
 return <>
  <fieldset className="role-picker"><legend>{t('Plan')}</legend>
   {options.plans.map(p=><label key={p.id} className={'role-option'+(value.planId===p.id?' chosen':'')}><input type="radio" name="plan" value={p.id} checked={value.planId===p.id} onChange={()=>onChange({...value,planId:p.id,amount:String(p.price)})}/><span><strong>{p.name} · {t('{amount} per month',{amount:money(p.price)})}</strong>{p.description&&<small>{p.description}</small>}</span></label>)}
  </fieldset>
  {options.paymentInstructions&&<div className="callout"><strong>{t('How to pay')}</strong><p className="pre-wrap">{options.paymentInstructions}</p></div>}
  <div className="form-row">
   <label>{t('Payment method')}<select required value={value.method} onChange={e=>set('method',e.target.value)}><option value="" disabled>{t('Choose')}</option>{options.paymentMethods.map(m=><option key={m} value={m}>{t(m)}</option>)}</select></label>
   <label>{t('Amount paid (Rs.)')}<input type="number" min="1" step="1" required value={value.amount} onChange={e=>set('amount',e.target.value)}/></label>
  </div>
  <label>{t('Transaction ID / reference')}<input required minLength={4} maxLength={60} value={value.reference} onChange={e=>set('reference',e.target.value)} placeholder={t('From your bank, JazzCash or EasyPaisa receipt')}/></label>
  {plan&&<p className="hint">{t('Your payment is checked by the CareAxis team. You can use the workspace while it is reviewed.')}</p>}
 </>;
}
export const paymentPayload=v=>({planId:v.planId,method:v.method,amount:Number(v.amount),reference:v.reference.trim()});
export const paymentReady=v=>v.planId&&v.method&&Number(v.amount)>0&&v.reference.trim().length>=4;

export default function SignupPage({onDone,onCancel}){
 const [step,setStep]=useState(0),load=useLoad(()=>api('signup/options'),[]),options=load.data,[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [f,setF]=useState({organizationName:'',ownerName:'',email:'',phone:'',password:'',confirm:'',address:'',city:'',logo:''});
 const [payNow,setPayNow]=useState(false),[pay,setPay]=useState({planId:'',method:'',amount:'',reference:''});
 const set=(k,v)=>setF(p=>({...p,[k]:v}));
 const next=e=>{e.preventDefault();setError('');if(step===0&&f.password!==f.confirm){setError(t('Passwords do not match.'));return;}setStep(step+1);};
 const chooseLogo=async file=>{setError('');if(!file)return;try{set('logo',await readLogo(file));}catch(err){setError(err.message);}};
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  const {confirm,logo,address,city,...details}=f;
  try{
   await api('signup',{...details,...(address.trim()?{address}:{}),...(city.trim()?{city}:{}),...(logo?{logo}:{}),...(payNow?{payment:paymentPayload(pay)}:{})});
   await onDone();
  }catch(err){setError(err.message);if(err.status===409)setStep(0);}finally{setBusy(false);}
 };
 if(options&&!options.open)return <main className="login"><div className="login-card"><h1>{t('Create account')}</h1><div className="callout">{t('New sign-ups are closed. Contact the CareAxis team.')}</div><button className="secondary block" onClick={onCancel}>{t('Back to sign in')}</button></div></main>;
 return <main className="login">
  <ConnectionBanner/>
  <div className="login-card signup-card">
   <div className="login-brand"><span className="logo" aria-hidden="true">+</span><div><strong>CareAxis</strong><span>{t('Create your clinic workspace')}</span></div></div>
   <ol className="steps" aria-label={t('Sign-up steps')}>{STEPS.map((s,i)=><li key={s} className={i===step?'current':i<step?'done':''} aria-current={i===step?'step':undefined}><span>{i<step?<Icon name="check" size={14}/>:i+1}</span>{t(s)}</li>)}</ol>
   {step===0&&<form className="form" onSubmit={next}>
    <h1>{t('Business details')}</h1>
    <label>{t('Business name')}<input required minLength={2} maxLength={100} value={f.organizationName} onChange={e=>set('organizationName',e.target.value)} placeholder={t('Clinic or laboratory name')} autoFocus/></label>
    <label>{t('Your name')}<input required minLength={2} maxLength={100} value={f.ownerName} onChange={e=>set('ownerName',e.target.value)} autoComplete="name"/></label>
    <div className="form-row">
     <label>{t('Email')}<input type="email" required maxLength={120} value={f.email} onChange={e=>set('email',e.target.value)} autoComplete="email"/></label>
     <label>{t('Phone')}<input type="tel" required pattern="\+?[0-9]{10,15}" maxLength={16} value={f.phone} onChange={e=>set('phone',e.target.value)} placeholder="03XXXXXXXXX" autoComplete="tel"/></label>
    </div>
    <div className="form-row">
     <label>{t('Password')}<input type="password" required minLength={10} maxLength={128} value={f.password} onChange={e=>set('password',e.target.value)} autoComplete="new-password"/><small className="hint">{t('At least 10 characters with letters and numbers.')}</small></label>
     <label>{t('Confirm password')}<input type="password" required value={f.confirm} onChange={e=>set('confirm',e.target.value)} autoComplete="new-password"/>{f.confirm&&f.confirm!==f.password&&<span className="field-error">{t('Passwords do not match.')}</span>}</label>
    </div>
    {error&&<div className="error" role="alert">{error}</div>}
    <div className="form-actions"><button type="button" className="secondary" onClick={onCancel}>{t('Back to sign in')}</button><button className="primary">{t('Next')}</button></div>
   </form>}
   {step===1&&<form className="form" onSubmit={next}>
    <h1>{t('Logo and address')}</h1>
    <div className="logo-picker">
     <div className="logo-preview">{f.logo?<img src={f.logo} alt={t('Logo preview')}/>:<Icon name="upload" size={22}/>}</div>
     <div><label className="secondary file-button">{f.logo?t('Change logo'):t('Upload logo')}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>chooseLogo(e.target.files?.[0])}/></label>
      {f.logo&&<button type="button" className="ghost" onClick={()=>set('logo','')}>{t('Remove')}</button>}
      <small className="hint">{t('Optional. PNG, JPEG or WebP, up to 300 KB. Shown in the sidebar.')}</small></div>
    </div>
    <label>{t('Address')} <span className="optional">{t('Optional')}</span><input maxLength={200} value={f.address} onChange={e=>set('address',e.target.value)} autoComplete="street-address"/></label>
    <label>{t('City')} <span className="optional">{t('Optional')}</span><input maxLength={60} value={f.city} onChange={e=>set('city',e.target.value)} autoComplete="address-level2"/></label>
    {error&&<div className="error" role="alert">{error}</div>}
    <div className="form-actions"><button type="button" className="secondary" onClick={()=>{setError('');setStep(0);}}>{t('Back')}</button><button className="primary">{t('Next')}</button></div>
   </form>}
   {step===2&&<form className="form" onSubmit={submit}>
    <h1>{t('Plan and payment')}</h1>
    {!options?<LoadGate load={load} card={false} rows={3} title={t('Plans could not be loaded')}/>:<>
     <p className="hint">{plural(options.trialDays,'Your workspace starts with a {n}-day free trial.','Your workspace starts with a {n}-day free trial.')}</p>
     {options.plans.length?<>
      <div className="segmented scroll" role="group" aria-label={t('Payment')}><button type="button" aria-pressed={!payNow} className={!payNow?'active':''} onClick={()=>setPayNow(false)}>{t('Start free trial, pay later')}</button><button type="button" aria-pressed={payNow} className={payNow?'active':''} onClick={()=>setPayNow(true)}>{t('I have paid')}</button></div>
      {payNow?<PaymentFields options={options} value={pay} onChange={setPay}/>:<p className="hint">{t('You can choose a plan and send your payment any time from Settings.')}</p>}
     </>:<div className="callout">{t('Plans are not published yet. Start your free trial now; you can pay from Settings later.')}</div>}
    </>}
    {error&&<div className="error" role="alert">{error}</div>}
    <div className="form-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{setError('');setStep(1);}}>{t('Back')}</button><button className="primary" disabled={busy||!options||(payNow&&!paymentReady(pay))}>{busy?t('Creating…'):t('Create account')}</button></div>
   </form>}
  </div>
 </main>;
}
