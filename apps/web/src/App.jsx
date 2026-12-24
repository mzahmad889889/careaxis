import React,{Suspense,useCallback,useEffect,useMemo,useState} from 'react';
import {IconButton,BackButton,api,Icon,BrandLogo,orgLogo,Dialog,Empty,Badge,PageHeader,money,date,stages,todayISO,ageText,CanContext} from './ui.jsx';
import NotificationBell from './NotificationBell.jsx';
import GlobalSearch from './GlobalSearch.jsx';
import Landing from './Landing.jsx';
import {t,getLang,applyLang,getTheme,applyTheme} from './i18n.js';
import {useResources,isReady,isFailed} from './resources.js';
import {Gate,ConnectionBanner,SessionWarning,SearchField,NoMatch,ErrorBoundary,Skeleton,useDraft,DraftNote,DraftStatus} from './states.jsx';
import {openDrafts,sessionEnded,signedOut,drafts,hasActiveDraft,branchChanged} from './drafts.js';
import {ALL,MAIN,setActiveBranch,setBranches} from './branch.js';
import {DesktopDialog,inDesktopApp} from './desktop.jsx';
import {BranchSwitch,BranchTag,ChooseBranch} from './branches.jsx';

// Each page's code is downloaded when first needed. After sign-in the rest is fetched in the background,
// so pages still open when the connection drops later.
const loaders=[];
const page=(load,name='default')=>{loaders.push(load);return React.lazy(()=>load().then(m=>({default:m[name]})));};
const pages={patients:()=>import('./PatientPages.jsx'),users:()=>import('./UsersPage.jsx'),catalog:()=>import('./CatalogAdmin.jsx')};
const OrderDetail=page(()=>import('./OrderDetail.jsx')),VisitSlipDialog=page(()=>import('./VisitSlip.jsx')),SampleLookup=page(()=>import('./SampleSection.jsx'),'SampleLookup');
const CatalogAdmin=page(pages.catalog),PackagesAdmin=page(pages.catalog,'PackagesAdmin'),DoctorsPage=page(()=>import('./DoctorsPage.jsx')),PharmacyPage=page(()=>import('./PharmacyPage.jsx'));
const AccountingPage=page(()=>import('./AccountingPage.jsx')),UsersPage=page(pages.users),ChangePasswordDialog=page(pages.users,'ChangePasswordDialog');
const RegisterPatientPage=page(pages.patients,'RegisterPatientPage'),PatientAnalytics=page(pages.patients,'PatientAnalytics'),PatientProfile=page(()=>import('./PatientProfile.jsx'));
const LabReportPage=page(()=>import('./LabReportPage.jsx')),DentalPage=page(()=>import('./DentalPage.jsx')),DashboardCharts=page(()=>import('./DashboardCharts.jsx'));
const SuggestionsPage=page(()=>import('./SuggestionsPage.jsx')),SettingsPage=page(()=>import('./SettingsPage.jsx')),SignupPage=React.lazy(()=>import('./SignupPage.jsx')),SuperAdminApp=React.lazy(()=>import('./SuperAdminApp.jsx'));
const fetchPages=()=>{for(const load of loaders)load().catch(()=>{});};

// Sidebar: single links and expandable groups. Each link is a route in the URL hash and needs a
// permission; links the signed-in user cannot use are hidden (the server enforces the same rules).
const NAV=[
 {route:'overview',label:'Overview',icon:'dashboard'},
 {label:'Patients',icon:'users',items:[['patients','All patients','patients.view'],['patients/new','Register patient','patients.edit'],['patients/analytics','Patient analytics','patients.view'],['patients/suggestions','My suggestions','suggestions.create']]},
 {label:'Clinic',icon:'doctor',items:[['clinic/doctors','All doctors','doctors.view'],['clinic/doctors/new','Add doctor','doctors.manage']]},
 {label:'Laboratory',icon:'lab',items:[['lab/orders','Lab orders','orders.view'],['lab/report','Test report','results.enter|results.review'],['lab/new','New lab order','orders.create'],['lab/suggested','Suggested tests',['suggestions.view','orders.create']],['lab/reports','Reports','orders.view'],['lab/tests','Manage tests','catalog.manage'],['lab/packages','Test packages','catalog.manage']]},
 {label:'Dental',icon:'tooth',items:[['dental/treatments','Treatments & prices','patients.view'],['dental/treatments/new','Add treatment','users.manage']]},
 {label:'Pharmacy',icon:'pill',items:[['pharmacy/stock','Medicine stock','medicines.view'],['pharmacy/sell','Sell medicines','sales.create'],['pharmacy/suggested','Suggested medicines',['suggestions.view','sales.create']],['pharmacy/sales','Sales history','sales.view'],['pharmacy/import','Import medicines','medicines.manage']]},
 {label:'Accounting',icon:'wallet',items:[['accounting/summary','Summary','accounting.view'],['accounting/payments','Payments','payments.view'],['accounting/expenses','Expenses','expenses.manage']]},
 {label:'Administration',icon:'shield',items:[['admin/users','Users','users.manage'],['admin/users/new','Add user','users.manage']]},
 {route:'settings',label:'Settings',icon:'settings'},
];
const ROUTES=NAV.flatMap(n=>n.items?n.items.map(([r])=>r):[n.route]);
const TITLES=Object.fromEntries(NAV.flatMap(n=>n.items?n.items.map(([r,l])=>[r,l]):[[n.route,n.label]]));
const ROUTE_CAP=Object.fromEntries(NAV.flatMap(n=>n.items?n.items.map(([r,,c])=>[r,c]):[]));
// Older links keep working.
const LEGACY={patients:'patients',doctors:'clinic/doctors','lab-orders':'lab/orders','test-catalog':'lab/tests',reports:'lab/reports',pharmacy:'pharmacy/stock',accounting:'accounting/summary'};
const readRoute=()=>{const h=window.location.hash.replace(/^#\/?/,'');return ROUTES.includes(h)||/^patients\/(edit|view)\/[\w-]+$/.test(h)?h:LEGACY[h]||'overview';};
const groupOf=route=>/^patients\/(edit|view)\//.test(route)?'Patients':NAV.find(n=>n.items?.some(([r])=>r===route))?.label;
const initials=name=>name.split(' ').filter(Boolean).map(s=>s[0]).slice(0,2).join('').toUpperCase();
const isLowStock=m=>m.low??(m.active&&m.stock<=m.reorderLevel);
// "All branches" is for viewing: these pages and permissions add records, so they wait for one branch.
const ONE_BRANCH=['patients/new','lab/new','lab/report','pharmacy/sell','pharmacy/import'],ONE_BRANCH_CAPS=['orders.create','sales.create','medicines.manage','suggestions.create'];
// Signed-out pages: the public home page, sign-in and sign-up. A link to an app page goes to sign-in.
const readPublicView=()=>{const h=window.location.hash.replace(/^#\/?/,'');return h==='signup'?'signup':h==='signin'||h==='login'?'signin':!h||h==='home'?'home':'signin';};
const SESSION_ENDED='Your session has ended. Please sign in again.';
// An array needs every permission; "a|b" needs either.
const canAll=(can,cap)=>Array.isArray(cap)?cap.every(can):cap.split('|').some(can);

function LangToggle({lang,onChange}){
 const other=lang==='ur'?'en':'ur';
 return <button className="ghost lang-toggle" lang={other} onClick={()=>onChange(other)} aria-label={other==='ur'?'اردو میں دیکھیں':t('Switch to English')}><Icon name="globe" size={16}/>{other==='ur'?'اردو':t('English')}</button>;
}

function Login({demo,organizationName,onLogin,notice,lang,onLang,onSignup,onHome}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[show,setShow]=useState(false);
 const signIn=async body=>{setBusy(true);setError('');try{await api('login',body);await onLogin();}catch(e){setError(e.message);}finally{setBusy(false);}};
 return <main className="login">
  <div className="login-card">
   <div className="login-lang"><BackButton label={t('Back to home')} onClick={onHome}/><LangToggle lang={lang} onChange={onLang}/></div>
   <div className="login-brand"><BrandLogo/><div><strong>{t('CareAxis')}</strong><span>{organizationName}</span></div></div>
   <h1>{t('Sign in')}</h1>
   {notice&&<div role="status" className="callout">{notice}</div>}
   <form className="form" onSubmit={e=>{e.preventDefault();signIn(Object.fromEntries(new FormData(e.currentTarget)));}}>
    <label>{t('Email')}<input name="email" type="email" required autoComplete="username" autoFocus/></label>
    <label>{t('Password')}<div className="password-field"><input name="password" type={show?'text':'password'} required autoComplete="current-password"/><button type="button" className="ghost" aria-label={show?t('Hide password'):t('Show password')} onClick={()=>setShow(!show)}>{show?t('Hide'):t('Show')}</button></div></label>
    {error&&<div role="alert" className="error">{error}</div>}
    <button className="primary block" disabled={busy}>{busy?t('Signing in…'):t('Sign in')}</button>
   </form>
   <p className="signup-link">{t('New clinic or laboratory?')} <button type="button" className="link strong" onClick={onSignup}>{t('Create account')}</button></p>
   {demo&&<div className="callout demo"><strong>{t('Demo workspace')}</strong><p>{t('Fictional records that reset when the server restarts.')}</p><button type="button" className="secondary block" disabled={busy} onClick={()=>signIn({email:'demo@careaxis.local',password:'CareAxis-demo-2026'})}>{t('Open demo')}</button></div>}
  </div>
 </main>;
}

const priced=x=>Number.isInteger(x.price);
function OrderForm({patients,catalog,packages=[],presetPatient,presetTests,suggestion,notice,onClose,onSaved}){
 const can=React.useContext(CanContext);
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState(()=>(presetTests||[]).filter(id=>catalog.some(x=>x.id===id&&x.active&&priced(x)))),[chosenPackages,setChosenPackages]=useState([]),[query,setQuery]=useState(''),[patientId,setPatientId]=useState(suggestion?.patientId||presetPatient||'');
 const draft=useDraft('order:'+(suggestion?'s-'+suggestion.id:presetPatient||''),{patientId,selected,chosenPackages,suggestion:suggestion||null},dirty,d=>{setPatientId(d.patientId);setSelected(d.selected);setChosenPackages(d.chosenPackages);setDirty(true);});
 const close=()=>{draft.done();onClose();};
 const activeTests=catalog.filter(tx=>tx.active),activePackages=packages.filter(p=>p.active&&p.testIds.length);
 const skipped=(presetTests||[]).filter(id=>!selected.includes(id)).map(id=>catalog.find(x=>x.id===id)?.name||id);
 const picked=packages.filter(p=>chosenPackages.includes(p.id)),included=new Set(picked.flatMap(p=>p.testIds));
 const single=selected.filter(id=>!included.has(id));
 const total=picked.reduce((n,p)=>n+p.price,0)+catalog.filter(tx=>single.includes(tx.id)).reduce((n,tx)=>n+tx.price,0);
 const match=s=>s.toLowerCase().includes(query.trim().toLowerCase());
 const testName=id=>catalog.find(x=>x.id===id)?.name||id;
 const submit=async e=>{
  e.preventDefault();
  setBusy(true);setError('');
  try{const saved=await api('orders',{patientId:suggestion?suggestion.patientId:patientId,testIds:single,packageIds:chosenPackages,...(suggestion?{suggestionId:suggestion.id}:{})});draft.done();onSaved(saved);}catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={t('New lab order')} onClose={close} dirty={dirty} busy={busy} wide>
  {notice}
  <form className="form" onSubmit={submit}>
   <DraftNote draft={draft} onDiscard={()=>{draft.again();setDirty(false);setPatientId(presetPatient||'');setSelected([]);setChosenPackages([]);}}/>
   {suggestion&&<div className="callout"><strong>{t('From the suggestion by {name}',{name:suggestion.createdByName})}</strong>{suggestion.note&&<p>{suggestion.note}</p>}</div>}
   <label>{t('Patient')}<select name="patientId" required value={patientId} onChange={e=>{setDirty(true);setPatientId(e.target.value);}} disabled={!!suggestion}><option value="" disabled>{t('Choose a registered patient')}</option>{[...patients].reverse().map(p=><option key={p.id} value={p.id}>{p.name} · {p.mrn}</option>)}</select></label>
   {!patients.length&&<div className="callout">{t('Register a patient first.')}</div>}
   {skipped.length>0&&<div className="callout warn">{t('Not added because they have no price yet: {names}',{names:skipped.join(', ')})}</div>}
   <SearchField label={t('Search investigations')} placeholder={t('Search tests or packages')} value={query} onChange={setQuery}/>
   {query.trim()&&![...activePackages.map(p=>p.name+' '+p.testIds.map(testName).join(' ')),...activeTests.map(x=>x.name+' '+x.department)].some(match)&&<NoMatch title={t('No matching tests or packages')} query={query} onClear={()=>setQuery('')}/>}
   {activePackages.length>0&&<><div className="picker-head"><strong>{t('Packages')}</strong><span className="muted">{t('{n} selected',{n:chosenPackages.length})}</span></div>
   <div className="choice-list short">{activePackages.filter(p=>match(p.name+' '+p.testIds.map(testName).join(' '))).map(p=><label key={p.id} className={'choice'+(chosenPackages.includes(p.id)?' chosen':'')+(priced(p)?'':' unavailable')}><input type="checkbox" disabled={!priced(p)} checked={chosenPackages.includes(p.id)} onChange={e=>{setDirty(true);setChosenPackages(e.target.checked?[...chosenPackages,p.id]:chosenPackages.filter(id=>id!==p.id));}}/><span><strong>{p.name}</strong><small>{p.testIds.map(testName).join(' · ')}</small></span><b>{priced(p)?money(p.price):<span className="muted">{t('Price not set')}</span>}</b></label>)}</div></>}
   <div className="picker-head"><strong>{t('Individual tests')}</strong><span className="muted">{t('{n} selected',{n:single.length})}</span></div>
   {!activeTests.length?<div className="callout">{t('No active tests. An administrator adds them under Laboratory → Manage tests.')}</div>
   :<div className="choice-list">{activeTests.filter(tx=>match(tx.name+' '+tx.department)).map(tx=>{const inPackage=included.has(tx.id),ok=priced(tx);return <label key={tx.id} className={'choice'+(inPackage||selected.includes(tx.id)?' chosen':'')+(ok||inPackage?'':' unavailable')}><input type="checkbox" disabled={inPackage||!ok} checked={inPackage||selected.includes(tx.id)} onChange={e=>{setDirty(true);setSelected(e.target.checked?[...selected,tx.id]:selected.filter(id=>id!==tx.id));}}/><span><strong>{tx.name}</strong><small>{[tx.department,tx.sample!=='Not set'&&tx.sample,tx.tat!=='Not set'&&tx.tat].filter(Boolean).join(' · ')}</small></span><b>{inPackage?<span className="muted">{t('In package')}</span>:ok?money(tx.price):<span className="muted">{t('Price not set')}</span>}</b></label>;})}</div>}
   {[...activeTests,...activePackages].some(x=>!priced(x))&&<p className="hint">{can('catalog.manage')?t('Items without a price cannot be ordered. Set prices under Laboratory → Manage tests and Test packages.'):t('Items without a price cannot be ordered. Ask an administrator to set their prices.')}</p>}
   <div className="sale-total"><span>{t('Order total')}</span><strong>{money(total)}</strong></div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><DraftStatus draft={draft}/><button type="button" className="secondary" onClick={close} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||!(single.length+chosenPackages.length)||!patients.length}>{busy?t('Saving…'):t('Create order')}</button></div>
  </form>
 </Dialog>;
}

function AssignDoctorDialog({patient,doctors,onClose,onSaved}){
 const [doctorId,setDoctorId]=useState(patient.doctorId||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const current=doctors.find(d=>d.id===patient.doctorId);
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{onSaved(await api('patients/'+patient.id,{doctorId:doctorId||null},'PATCH'));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title={t('Assigned doctor')} description={`${patient.name} · ${patient.mrn}`} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <label>{t('Doctor')}<select value={doctorId} onChange={e=>setDoctorId(e.target.value)}><option value="">{t('Not assigned')}</option>{current&&!current.active&&<option value={current.id} disabled>{current.name} {t('(inactive)')}</option>}{doctors.filter(d=>d.active).map(d=><option key={d.id} value={d.id}>{d.name}{d.specialty?` · ${d.specialty}`:''}</option>)}</select></label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||doctorId===(patient.doctorId||'')}>{busy?t('Saving…'):t('Save')}</button></div>
  </form>
 </Dialog>;
}

// Delete is permanent and only possible without lab orders, sales or payments; otherwise archive.
function RemovePatientDialog({patient,orderCount,onClose,onDeleted,onArchived}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[mustArchive,setMustArchive]=useState(orderCount>0),[reason,setReason]=useState(''),[confirmText,setConfirmText]=useState('');
 const del=async()=>{setBusy(true);setError('');try{await api('patients/'+patient.id,undefined,'DELETE');onDeleted();}catch(e){if(e.status===409){setMustArchive(true);setError(e.message);}else setError(e.message);}finally{setBusy(false);}};
 const archive=async()=>{setBusy(true);setError('');try{onArchived(await api(`patients/${patient.id}/archive`,{reason}));}catch(e){setError(e.message);}finally{setBusy(false);}};
 return <Dialog title={mustArchive?t('Archive patient'):t('Delete patient')} description={`${patient.name} · ${patient.mrn}`} onClose={onClose} busy={busy}>
  <div className="form">
   {mustArchive?<>
    <p>{t('This patient has lab or pharmacy records, so the record is kept. Archiving hides the patient from lists and blocks new lab orders and sales. It can be restored at any time.')}</p>
    <label>{t('Reason')} <span className="optional">{t('Optional')}</span><input maxLength={200} value={reason} onChange={e=>setReason(e.target.value)} placeholder={t('e.g. Duplicate registration')}/></label>
   </>:<>
    <p>{t('This permanently deletes the patient record. It cannot be undone. Use it only for registrations made by mistake.')}</p>
    <label>{t('Type the MR number to confirm:')} <strong className="mono">{patient.mrn}</strong><input value={confirmText} onChange={e=>setConfirmText(e.target.value)} autoComplete="off"/></label>
   </>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions">
    <button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button>
    {!mustArchive&&<button type="button" className="secondary" onClick={()=>{setMustArchive(true);setError('');}} disabled={busy}>{t('Archive instead')}</button>}
    {mustArchive?<button type="button" className="primary" onClick={archive} disabled={busy}>{busy?t('Archiving…'):t('Archive patient')}</button>
    :<button type="button" className="danger" onClick={del} disabled={busy||confirmText.trim().toUpperCase()!==patient.mrn}>{busy?t('Deleting…'):t('Delete permanently')}</button>}
   </div>
  </div>
 </Dialog>;
}

function OrderTable({orders,onOpen,empty}){
 if(!orders.length)return empty;
 return <div className="tablewrap"><table className="table"><thead><tr><th>{t('Patient')}</th><th>{t('Order')}</th><th>{t('Investigations')}</th><th>{t('Created')}</th><th>{t('Status')}</th><th className="num">{t('Amount')}</th><th><span className="sr-only">{t('Action')}</span></th></tr></thead>
  <tbody>{orders.map(o=><tr key={o.id}>
   <td><button className="link strong" onClick={()=>onOpen(o)}>{o.patientName}</button></td>
   <td className="mono">{o.number}<BranchTag record={o}/></td>
   <td>{o.tests[0]?.name}{o.tests.length>1&&<span className="sub">{t('+{n} more',{n:o.tests.length-1})}</span>}</td>
   <td className="nowrap">{date(o.createdAt)}</td><td><Badge status={o.status}/></td><td className="num">{o.total===undefined?'—':money(o.total)}</td>
   <td className="row-actions"><button className="ghost strong" aria-label={t('Open order {number}',{number:o.number})} onClick={()=>onOpen(o)}>{o.status==='Ordered'?t('Collect'):o.status==='Processing'?t('Enter results'):o.status==='Review'?t('Review'):o.status==='Verified'?t('Report'):t('Open')}</button></td>
  </tr>)}</tbody></table></div>;
}

function Sidebar({route,go,organizationName,logo,counts,lowStock,onSignOut,onChangePassword,onDesktop,open,can,me}){
 const nav=NAV.map(n=>n.items?{...n,items:n.items.filter(([,,c])=>canAll(can,c))}:n).filter(n=>!n.items||n.items.length);
 const [expanded,setExpanded]=useState(()=>new Set([groupOf(route)].filter(Boolean)));
 useEffect(()=>{const g=groupOf(route);if(g)setExpanded(s=>s.has(g)?s:new Set([...s,g]));},[route]);
 const toggle=g=>setExpanded(s=>{const n=new Set(s);n.has(g)?n.delete(g):n.add(g);return n;});
 const badge=label=>label==='Laboratory'&&counts.Review>0?<em className="nav-count" aria-label={t('{n} awaiting review',{n:counts.Review})}>{counts.Review}</em>:label==='Pharmacy'&&lowStock>0?<em className="nav-count warn" aria-label={t('{n} low stock',{n:lowStock})}>{lowStock}</em>:null;
 return <aside className={'sidebar'+(open?' open':'')} aria-label={t('Sidebar')}>
  <div className="sidebar-brand">{logo?<img className="org-logo" src={logo} alt=""/>:<BrandLogo/>}<div><strong>{t('CareAxis')}</strong><span className="organization-name">{organizationName}</span></div></div>
  <nav aria-label={t('Main navigation')}>{nav.map(n=>{
   if(!n.items)return <button key={n.label} className={'nav-item'+(route===n.route?' active':'')} aria-current={route===n.route?'page':undefined} onClick={()=>go(n.route)}><Icon name={n.icon} size={18}/><span>{t(n.label)}</span></button>;
   const isOpen=expanded.has(n.label),inGroup=groupOf(route)===n.label,id='nav-'+n.label.toLowerCase();
   return <div className={'nav-group'+(inGroup?' current':'')} key={n.label}>
    <button className="nav-item nav-parent" aria-expanded={isOpen} aria-controls={id} onClick={()=>toggle(n.label)}><Icon name={n.icon} size={18}/><span>{t(n.label)}</span>{badge(n.label)}<Icon name="chevron" size={14} className={'chev'+(isOpen?' open':'')}/></button>
    {isOpen&&<div className="nav-sub" id={id}>{n.items.map(([r,l])=><button key={r} className={'nav-subitem'+(route===r?' active':'')} aria-current={route===r?'page':undefined} onClick={()=>go(r)}>{t(l)}</button>)}</div>}
   </div>;
  })}</nav>
  {!inDesktopApp&&<div className="sidebar-app"><button className="nav-item" aria-haspopup="dialog" title={t('Download the desktop app')} onClick={onDesktop}><Icon name="download" size={18}/><span>{t('Desktop app')}</span></button></div>}
  <div className="sidebar-user"><span className="avatar" aria-hidden="true">{initials(me.name)||'U'}</span><div><strong>{me.name}</strong><span>{t(me.roleLabel)}{!me.owner&&<> · <button className="link small-link" onClick={onChangePassword}>{t('Change password')}</button></>}</span></div><button className="ghost icon" onClick={onSignOut} aria-label={t('Sign out')} title={t('Sign out')}><Icon name="logout" size={18}/></button></div>
 </aside>;
}

export default function App(){
 const [me,setMe]=useState(null),[boot,setBoot]=useState(true),[demo,setDemo]=useState(false),[organizationName,setOrganizationName]=useState('CareAxis Laboratory');
 const [route,setRoute]=useState(readRoute),[slipFor,setSlipFor]=useState(null),[reportPreset,setReportPreset]=useState(null);
 const [lists,resources]=useResources(api);
 const {patients:{data:patients},orders:{data:orders},catalog:{data:catalog},packages:{data:packages},treatments:{data:treatments},doctors:{data:doctors},medicines:{data:medicines}}=lists;
 const [setPatients,setOrders,setCatalog,setPackages,setTreatments,setDoctors,setMedicines]=useMemo(()=>['patients','orders','catalog','packages','treatments','doctors','medicines'].map(k=>u=>resources.change(k,u)),[resources]);
 const loading=Object.values(lists).some(r=>r.status==='loading'),[endsAt,setEndsAt]=useState(0),[refreshed,setRefreshed]=useState(0),[confirmOut,setConfirmOut]=useState(false),[nextBranch,setNextBranch]=useState('');
 const loadMe=async()=>{const {draft,sessionEndsIn,...user}=await api('me');setBranches(user.branches,user.branch);await openDrafts(draft);setEndsAt(sessionEndsIn?Date.now()+sessionEndsIn:0);return user;};
 const gate=(need,also,children,options)=><Gate need={need} also={also} lists={lists} retry={resources.load} {...options}>{children}</Gate>;
 const [error,setError]=useState(''),[orderForm,setOrderForm]=useState(null),[search,setSearch]=useState(''),[filter,setFilter]=useState('All'),[doctorFilter,setDoctorFilter]=useState(''),[showArchived,setShowArchived]=useState(false);
 const [detail,setDetail]=useState(null),[detailTab,setDetailTab]=useState(null),[assigning,setAssigning]=useState(null),[removing,setRemoving]=useState(null),[salePatient,setSalePatient]=useState(''),[changingPassword,setChangingPassword]=useState(false),[desktopOpen,setDesktopOpen]=useState(false),[saleSuggestion,setSaleSuggestion]=useState(null),[lang,setLang]=useState(getLang()),[theme,setTheme]=useState(getTheme()),[suggestKey,setSuggestKey]=useState(0),[toast,setToast]=useState(''),[mobile,setMobile]=useState(false);
 const has=useCallback(cap=>!!me?.capabilities?.includes(cap),[me]),every=me?.branch===ALL;
 const can=useCallback(cap=>has(cap)&&!(every&&ONE_BRANCH_CAPS.includes(cap)),[has,every]);
 // The super admin console has its own link (#superadmin) and sign-in, separate from clinic accounts.
 const [superView,setSuperView]=useState(()=>window.location.hash==='#superadmin');
 useEffect(()=>{const fn=()=>setSuperView(window.location.hash==='#superadmin');window.addEventListener('hashchange',fn);window.addEventListener('popstate',fn);return()=>{window.removeEventListener('hashchange',fn);window.removeEventListener('popstate',fn);};},[]);
 const [publicView,setPublicView]=useState(readPublicView),[chosenPlan,setChosenPlan]=useState(null);
 // Signed-out navigation keeps browser history, so Back returns to the home page.
 const showPublic=view=>{setPublicView(view);if(window.location.hash!=='#'+view)history.pushState(null,'','#'+view);window.scrollTo(0,0);};
 useEffect(()=>{const fn=()=>setPublicView(readPublicView());window.addEventListener('popstate',fn);return()=>window.removeEventListener('popstate',fn);},[]);
 const blocked=!!me?.organization?.blocked;

 useEffect(()=>{let alive=true;Promise.all([api('config').then(c=>{if(alive){setDemo(c.demo);setOrganizationName(typeof c.organizationName==='string'&&c.organizationName.trim()?c.organizationName:'CareAxis Laboratory');}}),loadMe().then(u=>{if(alive)setMe(u);}).catch(e=>{if(e.status!==401)throw e;})]).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setBoot(false);});return()=>{alive=false;};},[]);
 const clear=()=>{resources.reset();setReportPreset(null);setSalePatient('');setSaleSuggestion(null);setSearch('');setDoctorFilter('');setChangingPassword(false);setSlipFor(null);setDetail(null);setOrderForm(null);setAssigning(null);setRemoving(null);};
 // Unfinished forms stay encrypted in this tab for the same user; the address keeps the page to return to.
 const endSession=()=>{sessionEnded();setMe(null);setEndsAt(0);clear();setError(SESSION_ENDED);};
 const signInAgain=async()=>{if(Date.now()<endsAt){try{await api('logout',{});}catch(e){if(e.network){setError(e.message);return;}}}endSession();};
 useEffect(()=>{const expired=endSession;window.addEventListener('careaxis:session-expired',expired);return()=>window.removeEventListener('careaxis:session-expired',expired);},[]);
 useEffect(()=>{const fn=()=>{setRoute(readRoute());setSearch('');setFilter('All');setMobile(false);};window.addEventListener('hashchange',fn);return()=>window.removeEventListener('hashchange',fn);},[]);
 useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),5000);return()=>clearTimeout(timer);},[toast]);
 // "New lab order" is a link that opens the order form over the lab worklist.
 useEffect(()=>{if(route==='lab/new'&&can('orders.create')&&!blocked){setOrderForm({});go('lab/orders',true);}},[route,can]);
 // Each role loads only the lists it is allowed to see. Every list loads, fails and is retried on its own.
 const refresh=()=>{if(!me)return;setError('');setRefreshed(n=>n+1);resources.loadAll(me.capabilities);};
 useEffect(()=>{refresh();},[me]);
 // Reopen the order form that was open when the session ended.
 useEffect(()=>{if(!me||blocked)return;for(const name of drafts.listResume()){
  const [kind,...rest]=name.split(':');
  if(kind==='order'&&drafts.takeResume(name))drafts.load(name).then(d=>{if(d)setOrderForm({presetPatient:d.data.suggestion?.patientId||rest[0],suggestion:d.data.suggestion||undefined});});
  if(kind==='sale'&&rest[0]&&drafts.takeResume(name))drafts.load(name).then(d=>{if(!d)return;if(d.data.suggestion)setSaleSuggestion(d.data.suggestion);else setSalePatient(rest[0].slice(2));});
  if(kind==='report'&&rest.some(Boolean)&&drafts.takeResume(name))setReportPreset({key:name,...Object.fromEntries(['patientId','testId','packageId'].map((k,i)=>[k,rest[i]]).filter(([,v])=>v))});
 }},[me]);
 // The browser asks before a reload or a closed tab loses entries.
 useEffect(()=>{const warn=e=>{if(hasActiveDraft())e.preventDefault();};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[]);
 useEffect(()=>{if(!me)return;const timer=setTimeout(fetchPages,3000);return()=>clearTimeout(timer);},[me?.id]);
 const notify=useCallback(m=>setToast(m),[]);
 // While the subscription is stopped, check every minute so the workspace opens by itself once it is renewed.
 useEffect(()=>{if(!blocked)return;const timer=setInterval(()=>loadMe().then(u=>{if(!u.organization?.blocked)setMe(u);}).catch(()=>{}),60000);return()=>clearInterval(timer);},[blocked]);
 const changeLang=l=>{applyLang(l);setLang(l);};
 const cycleTheme=()=>{const next=theme==='system'?'light':theme==='light'?'dark':'system';applyTheme(next);setTheme(next);};
 function go(r,replace=false){
  if(replace)history.replaceState(null,'','#'+r);else window.location.hash=r;
  if(r!=='lab/report')setReportPreset(null);
  setRoute(r);setSearch('');setFilter('All');setMobile(false);
 }
 const queue=status=>{go('lab/orders');setTimeout(()=>setFilter(status),0);};
 const signOut=async()=>{setConfirmOut(false);try{await api('logout',{});signedOut();setMe(null);setEndsAt(0);clear();setPublicView('signin');history.replaceState(null,'','#signin');}catch(e){setError(e.message);}};
 const onChanged=(updated,message)=>{setOrders(prev=>prev.map(o=>o.id===updated.id?updated:o));setDetail(updated);setToast(message);};
 const upsert=setter=>item=>setter(list=>list.some(x=>x.id===item.id)?list.map(x=>x.id===item.id?item:x):[...list,item]);
 // Lists, dialogs and unfinished forms belong to the old branch; `me` loads everything again for the new one.
 const switchBranch=id=>{setNextBranch('');branchChanged();setActiveBranch(id);clear();setError('');setMe(m=>({...m,branch:id}));};
 const chooseBranch=id=>{if(id===me.branch)return;hasActiveDraft()?setNextBranch(id):switchBranch(id);};
 const reloadDoctors=()=>{if(can('doctors.view'))resources.load('doctors');};

 const bootScreen=<div className="boot-screen" role="status"><BrandLogo/><p>{t('Loading CareAxis…')}</p></div>;
 const whole=body=><ErrorBoundary><Suspense fallback={bootScreen}>{body}</Suspense></ErrorBoundary>;
 if(superView)return whole(<SuperAdminApp lang={lang} onLang={changeLang} theme={theme} onTheme={cycleTheme} LangToggle={LangToggle}/>);
 if(boot)return bootScreen;
 const reloadMe=async()=>setMe(await loadMe());
 const askSignOut=()=>hasActiveDraft()?setConfirmOut(true):signOut();
 const enterApp=async()=>{history.replaceState(null,'','#overview');setRoute('overview');setError('');await reloadMe();};
 if(!me&&publicView==='home'&&error!==SESSION_ENDED)return <Landing lang={lang} onLang={changeLang} theme={theme} onTheme={cycleTheme} demo={demo} LangToggle={LangToggle} onSignIn={()=>showPublic('signin')} onSignUp={choice=>{setChosenPlan(choice?.planId?choice:null);showPublic('signup');}}/>;
 if(!me&&publicView==='signup')return whole(<SignupPage plan={chosenPlan} onCancel={()=>showPublic('signin')} onDone={enterApp}/>);
 if(!me)return <><ConnectionBanner/><Login onHome={()=>{setError('');showPublic('home');}} onSignup={()=>showPublic('signup')} demo={demo} lang={lang} onLang={changeLang} organizationName={organizationName} notice={error===SESSION_ENDED?t(SESSION_ENDED):''} onLogin={async()=>{if(/^#(signin|login|home)?$/.test(window.location.hash))history.replaceState(null,'','#overview');setRoute(readRoute());setError('');setMe(await loadMe());}}/>{error&&error!==SESSION_ENDED&&<div role="alert" className="connection-error">{error}<button className="secondary" onClick={()=>window.location.reload()}>{t('Retry')}</button></div>}</>;

 const counts=Object.fromEntries(stages.map(s=>[s,orders.filter(o=>o.status===s).length]));
 const query=search.trim().toLowerCase();
 const newestFirst=[...orders].reverse();
 const filteredOrders=newestFirst.filter(o=>(filter==='All'||o.status===filter)&&(!query||(o.patientName+' '+o.number+' '+o.tests.map(tx=>tx.name).join(' ')).toLowerCase().includes(query)));
 const reportOrders=filteredOrders.filter(o=>['Review','Verified'].includes(o.status));
 const doctorName=id=>doctors.find(d=>d.id===id)?.name;
 const activePatients=patients.filter(p=>!p.archived);
 const archivedCount=patients.length-activePatients.length;
 const matchingPatients=[...(showArchived?patients.filter(p=>p.archived):activePatients)].reverse().filter(p=>(!doctorFilter||(doctorFilter==='none'?!p.doctorId:p.doctorId===doctorFilter))&&[p.name,p.mrn,p.phone,p.cnic,doctorName(p.doctorId)].filter(Boolean).join(' ').toLowerCase().includes(query));
 const lowStock=medicines.filter(isLowStock);
 const today=todayISO(),registeredToday=activePatients.filter(p=>String(p.createdAt).slice(0,10)===today).length;
 const openOrder=o=>{setDetailTab(null);setDetail(o);};
 const openReport=preset=>{setReportPreset({...preset,key:Date.now()});go('lab/report');};
 const newOrder=patientId=>setOrderForm({presetPatient:patientId});
 const viewPatient=id=>go('patients/view/'+id);
 const orderFromSuggestion=(s,onDone)=>setOrderForm({presetPatient:s.patientId,presetTests:s.tests.map(x=>x.id),suggestion:s,onDone});
 const sellFor=({patientId,suggestion})=>{setSalePatient(patientId);setSaleSuggestion(suggestion||null);go('pharmacy/sell');};
 const openOrderById=async id=>{let o=orders.find(x=>x.id===id);if(!o){try{const latest=await api('orders');resources.replace('orders',latest);o=latest.find(x=>x.id===id);}catch(e){setError(e.message);return;}}if(o)openOrder(o);else setError(t('This order is not available to you.'));};
 const openNotification=n=>{
  const from=n.branchId||MAIN;
  // Stock and suggestions are those of the branch the notice came from.
  if((n.type==='stock.low'||n.type.startsWith('suggestion.'))&&!every&&from!==me.branch&&me.branches.some(b=>b.id===from&&b.mine)){if(hasActiveDraft()){setNextBranch(from);return;}switchBranch(from);}
  if((n.type==='results.review'||n.type==='results.verified')&&n.orderId)openOrderById(n.orderId);
  else if(n.type==='suggestion.tests')go(can('orders.create')?'lab/suggested':'patients/view/'+n.patientId);
  else if(n.type==='suggestion.medicines')go(can('sales.create')?'pharmacy/suggested':'patients/view/'+n.patientId);
  else if(n.type==='stock.low')go('pharmacy/stock');
  else if(n.patientId)viewPatient(n.patientId);
 };
 const restorePatient=async p=>{try{const u=await api(`patients/${p.id}/restore`,{});upsert(setPatients)(u);if(archivedCount<=1)setShowArchived(false);notify(t('{name} restored.',{name:u.name}));}catch(e){setError(e.message);}};
 const orderEmpty=filtered=><Empty icon={filtered?'search':'lab'} title={filtered?t('No matching orders'):t('No lab orders yet')} detail={filtered?t('Try another search or stage.'):can('orders.create')?t('Create an order to start sample collection.'):t('Lab orders appear here.')} action={filtered?t('Clear filters'):can('orders.create')?t('New lab order'):undefined} onAction={filtered?()=>{setSearch('');setFilter('All');}:()=>newOrder()}/>;
 const orderNoMatch=title=><NoMatch title={title} query={search.trim()} filtered={filter!=='All'} onClear={()=>{setSearch('');setFilter('All');}}/>;
 // A number only once its list has really loaded; never a false zero.
 const num=(k,v)=>isReady(lists[k])?v:isFailed(lists[k])?<span title={lists[k].error.trim()}>—<span className="sr-only">{t('Not loaded')}</span></span>:<span className="sk" role="status" aria-label={t('Loading…')}/>;
 const small=(k,text)=>isFailed(lists[k])?t('Could not be loaded'):text;
 const [section,sub]=[route.split('/')[0],route.split('/').slice(1).join('/')];
 const allowed=ROUTE_CAP[route]?canAll(has,ROUTE_CAP[route]):route.startsWith('patients/edit/')?can('patients.edit'):route.startsWith('patients/view/')?can('patients.view'):true;

 // Each workspace shows its own name (sidebar, overview and printed reports).
 const workspaceName=me.organization?.name||organizationName;
 // Pages offered by the top-bar search: the same ones the sidebar shows for this role.
 const searchPages=NAV.flatMap(n=>n.items?n.items.filter(([,,c])=>canAll(has,c)).map(([r,l])=>({route:r,label:l,group:n.label})):[{route:n.route,label:n.label}]);
 return <CanContext.Provider value={can}><div className="shell">
  <Sidebar route={route} go={go} organizationName={workspaceName} logo={orgLogo(me.organization)} counts={counts} lowStock={lowStock.length} onSignOut={askSignOut} onChangePassword={()=>setChangingPassword(true)} onDesktop={()=>{setMobile(false);setDesktopOpen(true);}} open={mobile} can={has} me={me}/>
  {mobile&&<button className="scrim" aria-label={t('Close navigation')} onClick={()=>setMobile(false)}/>}
  <div className="main">
   <header className="topbar">
    <button className="ghost icon menu-toggle" aria-label={t('Open navigation')} aria-expanded={mobile} onClick={()=>setMobile(!mobile)}><Icon name="menu"/></button>
    <nav className="breadcrumb" aria-label={t('Breadcrumb')}>{groupOf(route)&&<><span>{t(groupOf(route))}</span><Icon name="chevron" size={12}/></>}<strong>{TITLES[route]?t(TITLES[route]):route.startsWith('patients/edit/')?t('Edit patient'):route.startsWith('patients/view/')?t('Patient record'):''}</strong></nav>
    <GlobalSearch pages={searchPages} patients={can('patients.view')?patients:[]} orders={can('orders.view')?orders:[]} onGo={go} onPatient={id=>go('patients/view/'+id)} onOrder={openOrder} missing={['patients','orders'].filter(k=>!isReady(lists[k])).map(k=>t(lists[k].label))}/>
    <div className="topbar-right">
     <BranchSwitch me={me} onChange={chooseBranch}/>
     {demo&&<span className="badge badge-warning" title={t('Fictional data that resets on restart')}>{t('Demo data')}</span>}
     <span className="topbar-date">{new Date().toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'})}</span>
     <button className="ghost icon" title={t('Refresh')} aria-label={t('Refresh data')} disabled={loading} onClick={refresh}><Icon name="refresh" size={18}/></button>
     <LangToggle lang={lang} onChange={changeLang}/>
     <button className="ghost icon" onClick={cycleTheme} title={t(theme==='dark'?'Dark theme':theme==='light'?'Light theme':'System theme')} aria-label={t('Theme: {name}. Change theme',{name:t(theme==='dark'?'Dark':theme==='light'?'Light':'System')})}><Icon name={theme==='dark'?'moon':theme==='light'?'sun':'monitor'} size={18}/></button>
     <NotificationBell onOpen={openNotification}/>
     {!inDesktopApp&&<button className="secondary get-app" aria-haspopup="dialog" title={t('Download the desktop app')} aria-label={t('Download the desktop app')} onClick={()=>setDesktopOpen(true)}><Icon name="download" size={16}/><span>{t('Desktop app')}</span></button>}
     <button className="secondary signout" onClick={askSignOut}><Icon name="logout" size={16}/><span>{t('Sign out')}</span></button>
    </div>
   </header>
   <main className="content" id="content" key={me.branch}>
    <ConnectionBanner onReconnect={refresh}/>
    <SessionWarning endsAt={endsAt} onSignIn={signInAgain}/>
    {error&&<div role="alert" className="error banner">{error}<button className="secondary small" onClick={refresh}>{t('Refresh')}</button><button className="ghost icon" aria-label={t('Dismiss')} onClick={()=>setError('')}><Icon name="close" size={14}/></button></div>}
    {loading&&<div role="status" className="loading-bar" aria-label={t('Loading')}/>}
    {blocked&&<div className="callout warn banner-callout" role="alert"><strong>{me.organization.status==='suspended'?t('Your subscription is suspended. Please pay your dues.'):t('Your free trial has ended.')}</strong>{me.organization.suspendReason&&<> {me.organization.suspendReason}</>} {me.role==='admin'?<>{(me.organization.status==='suspended'?t('Everything is read-only until your payment is approved.'):t('Everything is read-only until your payment is sent.'))} {route!=='settings'&&<button className="link strong" onClick={()=>go('settings')}>{t('Pay dues in Settings')}</button>}</>:t('Everything is read-only. Ask your administrator to pay the dues.')}</div>}
    {!blocked&&me.organization?.status==='trial'&&me.role==='admin'&&route!=='settings'&&<div className="callout trial-callout"><span>{t('Free trial: {n} days left.',{n:me.organization.daysLeft})}</span><button className="link strong" onClick={()=>go('settings')}>{t('Choose a plan')}</button></div>}
    <ErrorBoundary resetKey={route}><Suspense fallback={<section className="card"><Skeleton/></section>}>
    {blocked&&route==='settings'&&<SettingsPage me={me} onMeChanged={reloadMe} notify={notify}/>}
    {/* A blocked workspace shows every page with its buttons and fields disabled; the server refuses changes too. */}
    {!(blocked&&route==='settings')&&<fieldset className="readonly-area" disabled={blocked} aria-disabled={blocked||undefined}>
    {allowed&&every&&ONE_BRANCH.includes(route)&&<ChooseBranch me={me} onChange={chooseBranch}/>}
    {!allowed&&<Empty icon="shield" title={t('Not available for your role')} detail={t('Ask an administrator if you need access to this page.')} action={t('Go to overview')} onAction={()=>go('overview')}/>}

    {allowed&&route==='overview'&&<>
     <PageHeader title={t('Welcome, {name}',{name:me.name})} description={`${workspaceName} · ${t(me.roleLabel)}`}>{can('patients.edit')&&<button className="secondary" onClick={()=>go('patients/new')}><Icon name="users" size={16}/>{t('Register patient')}</button>}{can('orders.create')&&<button className="primary" onClick={()=>newOrder()}><Icon name="plus" size={16}/>{t('New lab order')}</button>}</PageHeader>
     <div className="kpis">
      {can('orders.view')&&[['Awaiting collection',counts.Ordered,'Ordered'],['In processing',counts.Collected+counts.Processing,'Processing'],['Awaiting review',counts.Review,'Review'],['Verified reports',counts.Verified,'Verified']].map(([tx,v,s])=><button key={tx} className="kpi clickable" onClick={()=>queue(s)}><span>{t(tx)}</span><strong>{num('orders',v)}</strong><small>{small('orders',t('View in worklist'))}</small></button>)}
      {can('patients.view')&&<button className="kpi clickable" onClick={()=>go('patients')}><span>{me.role==='doctor'?t('My patients'):t('Patients')}</span><strong>{num('patients',activePatients.length)}</strong><small>{small('patients',isReady(lists.patients)?t('{n} registered today',{n:registeredToday}):'')}</small></button>}
      {can('medicines.view')&&<button className={'kpi clickable'+(lowStock.length?' warn':'')} onClick={()=>go('pharmacy/stock')}><span>{t('Low stock')}</span><strong>{num('medicines',lowStock.length)}</strong><small>{small('medicines',t('At or below reorder level'))}</small></button>}
      {can('accounting.view')&&<button className="kpi clickable" onClick={()=>go('accounting/summary')}><span>{t('Accounting')}</span><strong>{t('Summary')}</strong><small>{t('Billing, payments and expenses')}</small></button>}
     </div>
     <DashboardCharts refreshKey={refreshed}/>
     <div className="grid-2-1">
      {can('orders.view')&&<section className="card"><div className="card-head"><h2 className="card-title">{t('Recent lab orders')}</h2><button className="ghost strong" onClick={()=>go('lab/orders')}>{t('View all')}</button></div>{gate(['orders'],[],<OrderTable orders={newestFirst.slice(0,6)} onOpen={openOrder} empty={orderEmpty(false)}/>,{card:false})}</section>}
      {can('medicines.view')&&<section className="card"><div className="card-head"><h2 className="card-title">{t('Low stock')}</h2><button className="ghost strong" onClick={()=>go('pharmacy/stock')}>{t('Pharmacy')}</button></div>
       {gate(['medicines'],[],!lowStock.length?<p className="table-empty">{t('No medicines at or below their reorder level.')}</p>:<ul className="simple-list">{lowStock.slice(0,8).map(m=><li key={m.id}><span><strong>{m.name}</strong>{m.strength&&<span className="sub">{m.strength} · {m.form}</span>}</span><span className="stock-low">{t('{n} left',{n:m.stock})}</span></li>)}</ul>,{card:false})}
      </section>}
     </div>
    </>}

    {allowed&&route==='patients'&&<>
     <PageHeader title={me.role==='doctor'?t('My patients'):t('All patients')} description={isReady(lists.patients)?t('{n} active',{n:activePatients.length})+(archivedCount?' · '+t('{n} archived',{n:archivedCount}):''):''}>{can('patients.edit')&&<button className="primary" onClick={()=>go('patients/new')}><Icon name="plus" size={16}/>{t('Register patient')}</button>}</PageHeader>
     {gate(['patients'],['doctors'],<section className="card">
      <div className="toolbar">
       <SearchField label={t('Search patients')} placeholder={t('Name, MR number, phone, CNIC or doctor')} value={search} onChange={setSearch}/>
       {me.role!=='doctor'&&<label className="inline-select">{t('Doctor')}<select value={doctorFilter} onChange={e=>setDoctorFilter(e.target.value)}><option value="">{t('All doctors')}</option><option value="none">{t('Not assigned')}</option>{doctors.map(d=><option key={d.id} value={d.id}>{d.name}{d.active?'':' (inactive)'}</option>)}</select></label>}
       {(archivedCount>0||showArchived)&&<div className="segmented" role="group" aria-label={t('Patient status')}><button aria-pressed={!showArchived} className={!showArchived?'active':''} onClick={()=>setShowArchived(false)}>{t('Active')}</button><button aria-pressed={showArchived} className={showArchived?'active':''} onClick={()=>setShowArchived(true)}>{t('Archived')}<span className="count">{archivedCount}</span></button></div>}
      </div>
      {!matchingPatients.length&&(query||doctorFilter)?<NoMatch title={t('No matching patients')} query={search.trim()} filtered={!!doctorFilter} hint={t('Search by name, MR number, phone or CNIC.')} onClear={()=>{setSearch('');setDoctorFilter('');}}/>
      :!matchingPatients.length?<Empty icon="users" title={showArchived?t('No archived patients'):me.role==='doctor'?t('No patients assigned to you'):t('No patients yet')} detail={me.role==='doctor'?t('Patients assigned to you at registration appear here.'):t('Register a patient to create their record.')} action={can('patients.edit')&&!showArchived?t('Register patient'):undefined} onAction={()=>go('patients/new')}/>
      :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Patient')}</th><th>{t('MR number')}</th><th>{t('Age / gender')}</th><th>{t('Phone')}</th><th>{t('Doctor')}</th><th>{t('Registered')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
       <tbody>{matchingPatients.map(p=><tr key={p.id} className={p.archived?'inactive':''}>
        <td><div className="person"><span className="avatar small" aria-hidden="true">{initials(p.name)}</span><span><button className="link strong" onClick={()=>viewPatient(p.id)}>{p.name}</button>{p.archived?<span className="sub">{t('Archived')}{p.archiveReason?` · ${p.archiveReason}`:''}</span>:p.guardianName&&<span className="sub">{p.guardianName}</span>}</span></div></td>
        <td className="mono">{p.mrn}</td><td className="nowrap">{ageText(p)} / {t(p.sex)}</td><td className="nowrap">{p.phone||<span className="muted">—</span>}</td>
        <td>{p.doctorId?doctorName(p.doctorId)||t('Unknown'):<span className="muted">{t('Not assigned')}</span>}</td>
        <td className="nowrap">{date(p.createdAt)}</td>
        <td className="row-actions">
         {p.archived?(can('patients.delete')&&<IconButton icon="restore" tone="primary" label={t('Restore {name}',{name:p.name})} onClick={()=>restorePatient(p)}/>):<>
          {can('orders.create')&&<button className="ghost strong" onClick={()=>newOrder(p.id)}>{t('Lab order')}</button>}
          <IconButton icon="eye" label={t('Open record of {name}',{name:p.name})} onClick={()=>viewPatient(p.id)}/>
          {can('patients.edit')&&<IconButton icon="edit" label={t('Edit {name}',{name:p.name})} onClick={()=>go('patients/edit/'+p.id)}/>}
          {can('patients.edit')&&<IconButton icon="doctor" label={p.doctorId?t('Change doctor'):t('Assign doctor')} onClick={()=>setAssigning(p)}/>}
          {can('patients.edit')&&can('payments.view')&&p.doctorId&&<IconButton icon="print" label={t('Doctor fee slip for {name}',{name:p.name})} onClick={()=>setSlipFor(p)}/>}
          {can('patients.delete')&&<IconButton icon="trash" tone="danger" label={t('Delete or archive {name}',{name:p.name})} onClick={()=>setRemoving(p)}/>}
         </>}
        </td>
       </tr>)}</tbody></table></div>}
     </section>)}
    </>}
    {allowed&&route==='patients/new'&&!every&&gate([],['patients','doctors'],<RegisterPatientPage patients={activePatients} doctors={doctors} organization={workspaceName} notify={notify} onAddDoctor={can('doctors.manage')?()=>go('clinic/doctors/new'):undefined} onRegistered={p=>{upsert(setPatients)(p);notify(t('{name} registered ({mrn}).',{name:p.name,mrn:p.mrn}));}} onNewOrder={id=>{go('lab/orders');newOrder(id);}} onSell={id=>{setSalePatient(id);go('pharmacy/sell');}} onViewAll={()=>go('patients')}/>)}
    {allowed&&route.startsWith('patients/edit/')&&gate(['patients'],['doctors'],(()=>{const p=patients.find(x=>x.id===route.slice('patients/edit/'.length));return p?<RegisterPatientPage key={p.id} patient={p} patients={activePatients} doctors={doctors} onUpdated={u=>{upsert(setPatients)(u);notify(t('{name} updated.',{name:u.name}));go('patients');}} onViewAll={()=>go('patients')}/>:<Empty icon="users" title={t('Patient not found')} detail={t('This patient may not exist in this workspace.')} action={t('All patients')} onAction={()=>go('patients')}/>;})())}
    {allowed&&route.startsWith('patients/view/')&&gate([],['doctors','catalog','medicines'],<PatientProfile key={route} role={me.role} patientId={route.slice('patients/view/'.length)} doctors={doctors} catalog={catalog} medicines={medicines} go={go} notify={notify} onOpenOrder={openOrder} onNewOrder={o=>setOrderForm(o)} onSell={sellFor}/>)}
    {allowed&&route==='patients/suggestions'&&<SuggestionsPage key={route} title={t('My suggestions')} description={t('Tests and medicines you suggested, and whether the laboratory and pharmacy have completed them.')} refreshKey={suggestKey} notify={notify} onOpenPatient={viewPatient} onOrder={orderFromSuggestion} onDispense={s=>sellFor({patientId:s.patientId,suggestion:s})}/>}
    {allowed&&route==='lab/suggested'&&<SuggestionsPage key={route} type="tests" title={t('Suggested tests')} description={t('Tests suggested by doctors. Create the lab order from a suggestion to mark it done.')} refreshKey={suggestKey} notify={notify} onOpenPatient={viewPatient} onOrder={orderFromSuggestion} onDispense={()=>{}}/>}
    {allowed&&route==='pharmacy/suggested'&&<SuggestionsPage key={route} type="medicines" title={t('Suggested medicines')} description={t('Medicines suggested by doctors. Dispense from a suggestion to mark it done.')} refreshKey={suggestKey} notify={notify} onOpenPatient={viewPatient} onOrder={()=>{}} onDispense={s=>sellFor({patientId:s.patientId,suggestion:s})}/>}
    {allowed&&route==='patients/analytics'&&gate(['patients'],['doctors'],<PatientAnalytics patients={activePatients} doctors={doctors}/>)}

    {allowed&&section==='clinic'&&gate(['doctors'],['patients'],<DoctorsPage key={route} doctors={doctors} patients={activePatients} adding={!blocked&&sub==='doctors/new'} onAddClosed={()=>go('clinic/doctors',true)} onSaved={(d,m)=>{upsert(setDoctors)(d);notify(m);}} onViewPatients={id=>{setDoctorFilter(id);go('patients');}}/>)}

    {allowed&&(route==='lab/orders'||(route==='lab/new'&&!every))&&<>
     <PageHeader title={t('Lab orders')} description={t('Sample collection, results and verification.')}>{can('orders.create')&&<button className="primary" onClick={()=>newOrder()}><Icon name="plus" size={16}/>{t('New lab order')}</button>}</PageHeader>
     {can('samples.collect')&&<SampleLookup onFound={async({order:found})=>{let full=orders.find(o=>o.id===found.id);if(!full){const latest=await api('orders');resources.replace('orders',latest);full=latest.find(o=>o.id===found.id);}if(!full)throw new Error(t('The order for this sample could not be loaded. Refresh and try again.'));setDetailTab('Samples');setDetail(full);}}/>}
     {gate(['orders'],[],<section className="card">
      <div className="toolbar">
       <div className="segmented scroll" role="group" aria-label={t('Filter by stage')}>{['All',...stages].map(s=><button key={s} aria-pressed={filter===s} className={filter===s?'active':''} onClick={()=>setFilter(s)}>{s==='Ordered'?t('Collection'):t(s)}<span className="count">{s==='All'?orders.length:counts[s]}</span></button>)}</div>
       <SearchField label={t('Search orders')} placeholder={t('Patient, order or test')} value={search} onChange={setSearch}/>
      </div>
      <OrderTable orders={filteredOrders} onOpen={openOrder} empty={query||filter!=='All'?orderNoMatch(t('No matching orders')):orderEmpty(false)}/>
     </section>)}
    </>}
    {allowed&&(route==='dental/treatments'||route==='dental/treatments/new')&&gate(['treatments'],[],<DentalPage treatments={treatments} startAdding={!blocked&&route==='dental/treatments/new'} onAddClosed={()=>go('dental/treatments',true)} onSell={can('sales.create')?()=>go('pharmacy/sell'):undefined} onSaved={(x,m)=>{setTreatments(l=>l.some(y=>y.id===x.id)?l.map(y=>y.id===x.id?x:y):[...l,x]);notify(m);}}/>)}
    {allowed&&route==='lab/report'&&!every&&gate(['patients','catalog','packages'],['doctors'],<LabReportPage key={reportPreset?.key||'report'} preset={reportPreset} patients={activePatients} doctors={doctors} catalog={catalog} packages={packages} organizationName={workspaceName} demo={demo} notify={notify} onSaved={o=>setOrders(list=>list.some(x=>x.id===o.id)?list:[...list,o])} onOpenOrder={openOrder}/>)}
    {allowed&&route==='lab/tests'&&<>
     <PageHeader title={t('Manage tests')} description={t('Investigations, sample types, turnaround and prices for new lab orders.')}/>
     {gate(['catalog'],[],<CatalogAdmin onReport={openReport} catalog={catalog} search={search} setSearch={setSearch} onSaved={(test,message)=>{setCatalog(c=>c.some(x=>x.id===test.id)?c.map(x=>x.id===test.id?test:x):[...c,test].sort((a,b)=>a.name.localeCompare(b.name)));notify(message);}}/>,{kind:'cards'})}
    </>}
    {allowed&&route==='lab/packages'&&<>
     <PageHeader title={t('Test packages')} description={t('Groups of tests ordered together at one price.')}/>
     {gate(['packages'],['catalog'],<PackagesAdmin testsReady={isReady(lists.catalog)} onReport={openReport} packages={packages} catalog={catalog} onSaved={(p,message)=>{setPackages(list=>(list.some(x=>x.id===p.id)?list.map(x=>x.id===p.id?p:x):[...list,p]).sort((a,b)=>a.name.localeCompare(b.name)));notify(message);}}/>,{kind:'cards'})}
    </>}
    {allowed&&route==='lab/reports'&&<>
     <PageHeader title={t('Reports')} description={t('Results awaiting review and verified reports.')}/>
     {gate(['orders'],[],<section className="card">
      <div className="toolbar">
       <div className="segmented scroll" role="group" aria-label={t('Filter reports')}>{['All','Review','Verified'].map(s=><button key={s} aria-pressed={filter===s} className={filter===s?'active':''} onClick={()=>setFilter(s)}>{s==='Review'?t('Awaiting review'):t(s)}<span className="count">{s==='All'?counts.Review+counts.Verified:counts[s]}</span></button>)}</div>
       <SearchField label={t('Search reports')} placeholder={t('Patient, order or test')} value={search} onChange={setSearch}/>
      </div>
      <OrderTable orders={reportOrders} onOpen={openOrder} empty={query||filter!=='All'?orderNoMatch(t('No matching reports')):<Empty icon="report" title={t('No reports yet')} detail={t('Submitted and verified results appear here.')}/>}/>
     </section>)}
    </>}

    {allowed&&section==='pharmacy'&&route!=='pharmacy/suggested'&&!(every&&ONE_BRANCH.includes(route))&&<PharmacyPage gate={gate} ready={isReady(lists.medicines)} refreshKey={refreshed} doctors={doctors} treatments={treatments} organization={workspaceName} tab={blocked&&sub==='import'?'stock':sub} suggestion={saleSuggestion} onSuggestionDone={()=>{setSaleSuggestion(null);setSuggestKey(k=>k+1);}} onTab={tx=>go('pharmacy/'+tx)} presetPatient={salePatient} medicines={medicines} patients={activePatients} notify={notify} onReload={()=>['medicines','orders'].forEach(k=>!lists[k].denied&&resources.load(k))} onMedicineSaved={(m,msg)=>{upsert(setMedicines)(m);notify(msg);}}/>}
    {allowed&&section==='accounting'&&<AccountingPage refreshKey={refreshed} tab={sub} onTab={tx=>go('accounting/'+tx)} notify={notify}/>}
    {allowed&&route==='settings'&&<SettingsPage me={me} onMeChanged={reloadMe} notify={notify}/>}
    {allowed&&section==='admin'&&<UsersPage key={route} ownerEmail={me.owner?me.email:''} notify={notify} onDoctorsChanged={reloadDoctors} startAdding={!blocked&&route==='admin/users/new'} onAddClosed={()=>go('admin/users',true)}/>}
    </fieldset>}
    </Suspense></ErrorBoundary>
   </main>
  </div>
  {/* Dialogs that change records never open for a suspended or expired workspace. */}
  <ErrorBoundary resetKey={[detail?.id,slipFor?.id,changingPassword].join()}><Suspense fallback={<div role="status" className="loading-bar" aria-label={t('Loading')}/>}>
  {!blocked&&orderForm&&(!['patients','catalog','packages'].every(k=>isReady(lists[k]))?<Dialog title={t('New lab order')} onClose={()=>setOrderForm(null)} wide>{gate(['patients','catalog','packages'],[],null,{card:false})}</Dialog>:<OrderForm notice={gate(['patients','catalog','packages'],[],null)} packages={packages} presetPatient={orderForm.presetPatient} presetTests={orderForm.presetTests} suggestion={orderForm.suggestion} patients={activePatients} catalog={catalog} onClose={()=>setOrderForm(null)} onSaved={data=>{setOrders(o=>[...o,data]);if(orderForm.suggestion){setSuggestKey(k=>k+1);orderForm.onDone?.();}setOrderForm(null);if(route!=='lab/orders')go('lab/orders');setDetailTab(null);setDetail(data);notify(t('Lab order created. Ready for sample collection.'));}}/>)}
  {!blocked&&assigning&&<AssignDoctorDialog patient={assigning} doctors={doctors} onClose={()=>setAssigning(null)} onSaved={p=>{setAssigning(null);upsert(setPatients)(p);notify(p.doctorId?t('{name} assigned to {doctor}.',{name:p.name,doctor:doctorName(p.doctorId)}):t('Doctor removed from {name}.',{name:p.name}));}}/>}
  {!blocked&&removing&&<RemovePatientDialog patient={removing} orderCount={orders.filter(o=>o.patientId===removing.id).length} onClose={()=>setRemoving(null)} onDeleted={()=>{setPatients(ps=>ps.filter(x=>x.id!==removing.id));notify(t('{name} deleted.',{name:removing.name}));setRemoving(null);}} onArchived={p=>{upsert(setPatients)(p);notify(t('{name} archived.',{name:p.name}));setRemoving(null);}}/>}
  {desktopOpen&&<DesktopDialog onClose={()=>setDesktopOpen(false)}/>}
  {changingPassword&&<ChangePasswordDialog onClose={()=>setChangingPassword(false)} onSaved={()=>{setChangingPassword(false);notify(t('Password changed.'));}}/>}
  {slipFor&&<VisitSlipDialog patient={slipFor} doctors={doctors} organization={workspaceName} notify={notify} onClose={()=>setSlipFor(null)}/>}
  {/* Result fields and reference values come from the test list, so results are never entered without it. */}
  {!blocked&&detail&&(!isReady(lists.catalog)?<Dialog title={t('Order {number}',{number:detail.number})} onClose={()=>setDetail(null)}>{gate(['catalog'],[],null,{card:false})}</Dialog>:<OrderDetail key={detail.id} doctors={doctors} catalog={catalog} organizationName={workspaceName} initialTab={detailTab} order={detail} patient={patients.find(p=>p.id===detail.patientId)} demo={demo} onClose={()=>setDetail(null)} onChanged={onChanged}/>)}
  </Suspense></ErrorBoundary>
  {nextBranch&&<Dialog title={t('Change branch?')} description={t('You have an unfinished form. Changing the branch deletes it.')} onClose={()=>setNextBranch('')}><div className="form"><div className="form-actions"><button type="button" className="secondary" onClick={()=>setNextBranch('')}>{t('Keep working')}</button><button type="button" className="danger" onClick={()=>switchBranch(nextBranch)}>{t('Change branch and delete it')}</button></div></div></Dialog>}
  {confirmOut&&<Dialog title={t('Sign out?')} description={t('You have an unfinished form. Signing out deletes it.')} onClose={()=>setConfirmOut(false)}><div className="form"><div className="form-actions"><button type="button" className="secondary" onClick={()=>setConfirmOut(false)}>{t('Keep working')}</button><button type="button" className="danger" onClick={signOut}>{t('Sign out and delete it')}</button></div></div></Dialog>}
  {toast&&<div className="toast" role="status"><Icon name="check" size={18}/><span>{toast}</span><button className="ghost icon" aria-label={t('Dismiss notification')} onClick={()=>setToast('')}><Icon name="close" size={14}/></button></div>}
 </div></CanContext.Provider>;
}
