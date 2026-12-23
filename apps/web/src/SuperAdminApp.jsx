import React,{useCallback,useEffect,useState} from 'react';
import {api,Icon} from './ui.jsx';
import {t} from './i18n.js';
import {useLoad} from './resources.js';
import {LoadGate,ErrorState,ConnectionBanner} from './states.jsx';
import {SubscriptionsPage,PlatformSettingsPage,AllUsersPage} from './PlatformPages.jsx';

// Super admin console on its own link (#superadmin). Sign-in: owner email and password, then a 6-digit
// code from an authenticator app. The first sign-in sets the authenticator up.

function SignIn({onSignedIn,LangToggle,lang,onLang}){
 const [stage,setStage]=useState('password'),[token,setToken]=useState(''),[setup,setSetup]=useState(null),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[copied,setCopied]=useState(false);
 const password=async e=>{
  e.preventDefault();setBusy(true);setError('');
  const f=Object.fromEntries(new FormData(e.currentTarget));
  try{const r=await api('superadmin/login',{email:f.email,password:f.password});setToken(r.token);if(r.next==='setup'){setSetup({secret:r.secret,otpauth:r.otpauth});setStage('setup');}else setStage('code');setCode('');}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 const verify=async e=>{
  e.preventDefault();setBusy(true);setError('');
  try{await api('superadmin/verify',{token,code:code.replace(/\s/g,'')});onSignedIn();}
  catch(err){setError(err.message);if(err.status===401&&/expired/i.test(err.message)){setStage('password');setSetup(null);}}finally{setBusy(false);}
 };
 const groups=s=>s.replace(/(.{4})/g,'$1 ').trim();
 const copy=async()=>{try{await navigator.clipboard.writeText(setup.secret);setCopied(true);}catch{/* select manually */}};
 return <main className="login">
  <div className="login-card sa-card">
   <div className="login-lang"><a className="link small-link" href="#home">{t('← Home')}</a><LangToggle lang={lang} onChange={onLang}/></div>
   <div className="login-brand"><span className="logo sa-logo" aria-hidden="true"><Icon name="shield" size={18}/></span><div><strong>CareAxis</strong><span>{t('Super admin console')}</span></div></div>
   {stage==='password'&&<form className="form" onSubmit={password}>
    <h1>{t('Super admin sign-in')}</h1>
    <label>{t('Email')}<input name="email" type="email" required autoComplete="username" autoFocus/></label>
    <label>{t('Password')}<input name="password" type="password" required autoComplete="current-password"/></label>
    {error&&<div role="alert" className="error">{error}</div>}
    <button className="primary block" disabled={busy}>{busy?t('Checking…'):t('Continue')}</button>
    <p className="hint">{t('Only the CareAxis server owner can sign in here. A code from your authenticator app is needed next.')}</p>
   </form>}
   {stage==='setup'&&setup&&<form className="form" onSubmit={verify}>
    <h1>{t('Set up two-step sign-in')}</h1>
    <ol className="sa-steps">
     <li>{t('Install an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.')}</li>
     <li>{t('In the app, add an account and choose “Enter a setup key”. Account name: CareAxis. Key:')}
      <div className="sa-secret"><code className="mono">{groups(setup.secret)}</code><button type="button" className="secondary small" onClick={copy}>{copied?t('Copied'):t('Copy')}</button></div>
      <a className="link small-link" href={setup.otpauth}>{t('On this phone? Open in authenticator app')}</a></li>
     <li>{t('Type the 6-digit code the app shows.')}</li>
    </ol>
    <label>{t('6-digit code')}<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required value={code} onChange={e=>setCode(e.target.value)} autoFocus/></label>
    {error&&<div role="alert" className="error">{error}</div>}
    <button className="primary block" disabled={busy||code.replace(/\s/g,'').length!==6}>{busy?t('Checking…'):t('Turn on and sign in')}</button>
    <p className="hint">{t('Keep this key private. If you lose your phone, set SUPERADMIN_RESET_2FA=true in the server settings, restart, and set it up again.')}</p>
   </form>}
   {stage==='code'&&<form className="form" onSubmit={verify}>
    <h1>{t('Enter your code')}</h1>
    <p className="muted">{t('Open your authenticator app and type the 6-digit CareAxis code.')}</p>
    <label>{t('6-digit code')}<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required value={code} onChange={e=>setCode(e.target.value)} autoFocus/></label>
    {error&&<div role="alert" className="error">{error}</div>}
    <button className="primary block" disabled={busy||code.replace(/\s/g,'').length!==6}>{busy?t('Checking…'):t('Sign in')}</button>
    <button type="button" className="link small-link" onClick={()=>{setStage('password');setError('');}}>{t('Start again')}</button>
   </form>}
  </div>
 </main>;
}

function Overview({go}){
 const load=useLoad(()=>api('superadmin/overview'),[]),data=load.data;
 if(!data)return <LoadGate load={load} kind="kpis" title={t('The overview could not be loaded')}/>;
 const tiles=[['Clinics',data.clinics,'clinics'],['Users',data.users,'users'],['Payments to review',data.pendingPayments,'clinics'],['Free trial',data.trial,'clinics'],['Active',data.active,'clinics'],['Trial ended',data.expired,'clinics'],['Suspended',data.suspended,'clinics']];
 return <>
  <div className="page-header"><div><h1>{t('Overview')}</h1><p>{t('Everything registered in CareAxis.')}</p></div></div>
  <div className="kpis">{tiles.map(([l,v,to])=><button key={l} className={'kpi clickable'+(l==='Payments to review'&&v>0?' warn':'')} onClick={()=>go(to)}><span>{t(l)}</span><strong>{v}</strong></button>)}</div>
 </>;
}

export default function SuperAdminApp({LangToggle,lang,onLang,theme,onTheme}){
 const [state,setState]=useState('checking'),[error,setError]=useState(''),[tab,setTab]=useState('overview'),[toast,setToast]=useState('');
 const check=useCallback(()=>api('superadmin/me').then(()=>setState('in')).catch(e=>{
  // Only a clear "not signed in" ends the console; a lost connection does not.
  if(e.status===401||e.status===403||e.status===404)setState('out');else{setError(e.message);setState(s=>s==='in'?s:'failed');}
 }),[]);
 useEffect(()=>{check();},[check]);
 useEffect(()=>{if(!toast)return;const tm=setTimeout(()=>setToast(''),5000);return()=>clearTimeout(tm);},[toast]);
 // An expired console session (any 401) returns to sign-in.
 useEffect(()=>{const fn=()=>{if(state==='in')check();};window.addEventListener('careaxis:session-expired',fn);return()=>window.removeEventListener('careaxis:session-expired',fn);},[state,check]);
 const notify=useCallback(m=>setToast(m),[]);
 const signOut=async()=>{try{await api('superadmin/logout',{});}catch{/* already signed out */}setState('out');};
 if(state==='checking')return <div className="boot-screen" role="status"><span className="logo" aria-hidden="true">+</span><p>{t('Loading…')}</p></div>;
 if(state==='failed')return <main className="login"><div className="login-card"><ErrorState title={t('The console could not be opened')} error={error} onRetry={()=>{setState('checking');check();}}/></div></main>;
 if(state==='out')return <SignIn onSignedIn={()=>{setState('in');setTab('overview');}} LangToggle={LangToggle} lang={lang} onLang={onLang}/>;
 const tabs=[['overview','Overview','dashboard'],['clinics','Clinics','users'],['users','All users','user'],['settings','Plans and sign-up','wallet']];
 return <div className="sa-shell">
  <header className="sa-top">
   <div className="sa-brand"><span className="logo sa-logo" aria-hidden="true"><Icon name="shield" size={16}/></span><strong>CareAxis</strong><span className="badge badge-warning">{t('Super admin')}</span></div>
   <nav className="sa-tabs" aria-label={t('Super admin sections')}>{tabs.map(([k,l,i])=><button key={k} className={tab===k?'active':''} aria-current={tab===k?'page':undefined} onClick={()=>setTab(k)}><Icon name={i} size={16}/>{t(l)}</button>)}</nav>
   <div className="sa-actions"><LangToggle lang={lang} onChange={onLang}/><button className="ghost icon" onClick={onTheme} aria-label={t('Theme: {name}. Change theme',{name:t(theme==='dark'?'Dark':theme==='light'?'Light':'System')})}><Icon name={theme==='dark'?'moon':theme==='light'?'sun':'monitor'} size={18}/></button><button className="secondary" onClick={signOut}><Icon name="logout" size={16}/>{t('Sign out')}</button></div>
  </header>
  <main className="content sa-content">
   <ConnectionBanner/>
   {tab==='overview'&&<Overview go={setTab}/>}
   {tab==='clinics'&&<SubscriptionsPage notify={notify}/>}
   {tab==='users'&&<AllUsersPage notify={notify}/>}
   {tab==='settings'&&<PlatformSettingsPage notify={notify}/>}
  </main>
  {toast&&<div className="toast" role="status"><Icon name="check" size={18}/><span>{toast}</span><button className="ghost icon" aria-label={t('Dismiss notification')} onClick={()=>setToast('')}><Icon name="close" size={14}/></button></div>}
 </div>;
}
