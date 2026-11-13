import React,{useCallback,useEffect,useState} from 'react';
import {api,Icon,Dialog,Empty,Badge,PageHeader,money,date,stages,todayISO,ageText,CanContext} from './ui.jsx';
import OrderDetail from './OrderDetail.jsx';
import CatalogAdmin from './CatalogAdmin.jsx';
import {SampleLookup} from './SampleSection.jsx';
import DoctorsPage from './DoctorsPage.jsx';
import PharmacyPage from './PharmacyPage.jsx';
import AccountingPage from './AccountingPage.jsx';
import UsersPage,{ChangePasswordDialog} from './UsersPage.jsx';
import {RegisterPatientPage,PatientAnalytics} from './PatientPages.jsx';

// Sidebar: single links and expandable groups. Each link is a route in the URL hash and needs a
// permission; links the signed-in user cannot use are hidden (the server enforces the same rules).
const NAV=[
 {route:'overview',label:'Overview',icon:'dashboard'},
 {label:'Patients',icon:'users',items:[['patients','All patients','patients.view'],['patients/new','Register patient','patients.edit'],['patients/analytics','Patient analytics','patients.view']]},
 {label:'Clinic',icon:'doctor',items:[['clinic/doctors','All doctors','doctors.view'],['clinic/doctors/new','Add doctor','doctors.manage']]},
 {label:'Laboratory',icon:'lab',items:[['lab/orders','Lab orders','orders.view'],['lab/new','New lab order','orders.create'],['lab/reports','Reports','orders.view'],['lab/tests','Manage tests','catalog.manage']]},
 {label:'Pharmacy',icon:'pill',items:[['pharmacy/stock','Medicine stock','medicines.view'],['pharmacy/sell','Sell medicines','sales.create'],['pharmacy/sales','Sales history','sales.view'],['pharmacy/import','Import medicines','medicines.manage']]},
 {label:'Accounting',icon:'wallet',items:[['accounting/summary','Summary','accounting.view'],['accounting/payments','Payments','payments.view'],['accounting/expenses','Expenses','expenses.manage']]},
 {label:'Administration',icon:'shield',items:[['admin/users','Users','users.manage'],['admin/users/new','Add user','users.manage']]},
];
const ROUTES=NAV.flatMap(n=>n.items?n.items.map(([r])=>r):[n.route]);
const TITLES=Object.fromEntries(NAV.flatMap(n=>n.items?n.items.map(([r,l])=>[r,l]):[[n.route,n.label]]));
const ROUTE_CAP=Object.fromEntries(NAV.flatMap(n=>n.items?n.items.map(([r,,c])=>[r,c]):[]));
// Older links keep working.
const LEGACY={patients:'patients',doctors:'clinic/doctors','lab-orders':'lab/orders','test-catalog':'lab/tests',reports:'lab/reports',pharmacy:'pharmacy/stock',accounting:'accounting/summary'};
const readRoute=()=>{const h=window.location.hash.replace(/^#\/?/,'');return ROUTES.includes(h)||/^patients\/edit\/[\w-]+$/.test(h)?h:LEGACY[h]||'overview';};
const groupOf=route=>route.startsWith('patients/edit/')?'Patients':NAV.find(n=>n.items?.some(([r])=>r===route))?.label;
const initials=name=>name.split(' ').filter(Boolean).map(s=>s[0]).slice(0,2).join('').toUpperCase();
const isLowStock=m=>m.active&&m.stock<=m.reorderLevel;

function Login({demo,organizationName,onLogin,notice}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[show,setShow]=useState(false);
 const signIn=async body=>{setBusy(true);setError('');try{await api('login',body);await onLogin();}catch(e){setError(e.message);}finally{setBusy(false);}};
 return <main className="login">
  <div className="login-card">
   <div className="login-brand"><span className="logo" aria-hidden="true">+</span><div><strong>CareAxis</strong><span>{organizationName}</span></div></div>
   <h1>Sign in</h1>
   {notice&&<div role="status" className="callout">{notice}</div>}
   <form className="form" onSubmit={e=>{e.preventDefault();signIn(Object.fromEntries(new FormData(e.currentTarget)));}}>
    <label>Email<input name="email" type="email" required autoComplete="username" autoFocus/></label>
    <label>Password<div className="password-field"><input name="password" type={show?'text':'password'} required autoComplete="current-password"/><button type="button" className="ghost" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(!show)}>{show?'Hide':'Show'}</button></div></label>
    {error&&<div role="alert" className="error">{error}</div>}
    <button className="primary block" disabled={busy}>{busy?'Signing in…':'Sign in'}</button>
   </form>
   {demo&&<div className="callout demo"><strong>Demo workspace</strong><p>Fictional records that reset when the server restarts.</p><button type="button" className="secondary block" disabled={busy} onClick={()=>signIn({email:'demo@careaxis.local',password:'CareAxis-demo-2026'})}>Open demo</button></div>}
  </div>
 </main>;
}

function OrderForm({patients,catalog,presetPatient,onClose,onSaved}){
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState([]),[query,setQuery]=useState('');
 const activeTests=catalog.filter(t=>t.active);
 const submit=async e=>{
  e.preventDefault();const f=Object.fromEntries(new FormData(e.currentTarget));
  setBusy(true);setError('');
  try{onSaved(await api('orders',{patientId:f.patientId,testIds:selected}));}catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title="New lab order" onClose={onClose} dirty={dirty} busy={busy} wide>
  <form className="form" onChange={()=>setDirty(true)} onSubmit={submit}>
   <label>Patient<select name="patientId" required defaultValue={presetPatient||''}><option value="" disabled>Choose a registered patient</option>{[...patients].reverse().map(p=><option key={p.id} value={p.id}>{p.name} · {p.mrn}</option>)}</select></label>
   {!patients.length&&<div className="callout">Register a patient first.</div>}
   <div className="picker-head"><strong>Investigations</strong><span className="muted">{selected.length} selected</span></div>
   <div className="search"><Icon name="search" size={16}/><input aria-label="Search investigations" placeholder="Search tests or departments" value={query} onChange={e=>setQuery(e.target.value)}/></div>
   {!activeTests.length?<div className="callout">No active tests. An administrator adds them under Laboratory → Manage tests.</div>
   :<div className="choice-list">{activeTests.filter(t=>(t.name+' '+t.department).toLowerCase().includes(query.toLowerCase())).map(t=><label key={t.id} className={'choice'+(selected.includes(t.id)?' chosen':'')}><input type="checkbox" checked={selected.includes(t.id)} onChange={e=>setSelected(e.target.checked?[...selected,t.id]:selected.filter(id=>id!==t.id))}/><span><strong>{t.name}</strong><small>{t.department} · {t.sample} · {t.tat}</small></span><b>{money(t.price)}</b></label>)}</div>}
   <div className="sale-total"><span>Order total</span><strong>{money(catalog.filter(t=>selected.includes(t.id)).reduce((n,t)=>n+t.price,0))}</strong></div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="primary" disabled={busy||!selected.length||!patients.length}>{busy?'Saving…':'Create order'}</button></div>
  </form>
 </Dialog>;
}

function AssignDoctorDialog({patient,doctors,onClose,onSaved}){
 const [doctorId,setDoctorId]=useState(patient.doctorId||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const current=doctors.find(d=>d.id===patient.doctorId);
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{onSaved(await api('patients/'+patient.id,{doctorId:doctorId||null},'PATCH'));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title="Assigned doctor" description={`${patient.name} · ${patient.mrn}`} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <label>Doctor<select value={doctorId} onChange={e=>setDoctorId(e.target.value)}><option value="">Not assigned</option>{current&&!current.active&&<option value={current.id} disabled>{current.name} (inactive)</option>}{doctors.filter(d=>d.active).map(d=><option key={d.id} value={d.id}>{d.name}{d.specialty?` · ${d.specialty}`:''}</option>)}</select></label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="primary" disabled={busy||doctorId===(patient.doctorId||'')}>{busy?'Saving…':'Save'}</button></div>
  </form>
 </Dialog>;
}

// Delete is permanent and only possible without lab orders, sales or payments; otherwise archive.
function RemovePatientDialog({patient,orderCount,onClose,onDeleted,onArchived}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[mustArchive,setMustArchive]=useState(orderCount>0),[reason,setReason]=useState(''),[confirmText,setConfirmText]=useState('');
 const del=async()=>{setBusy(true);setError('');try{await api('patients/'+patient.id,undefined,'DELETE');onDeleted();}catch(e){if(e.status===409){setMustArchive(true);setError(e.message);}else setError(e.message);}finally{setBusy(false);}};
 const archive=async()=>{setBusy(true);setError('');try{onArchived(await api(`patients/${patient.id}/archive`,{reason}));}catch(e){setError(e.message);}finally{setBusy(false);}};
 return <Dialog title={mustArchive?'Archive patient':'Delete patient'} description={`${patient.name} · ${patient.mrn}`} onClose={onClose} busy={busy}>
  <div className="form">
   {mustArchive?<>
    <p>This patient has lab or pharmacy records, so the record is kept. Archiving hides the patient from lists and blocks new lab orders and sales. It can be restored at any time.</p>
    <label>Reason <span className="optional">Optional</span><input maxLength={200} value={reason} onChange={e=>setReason(e.target.value)} placeholder="e.g. Duplicate registration"/></label>
   </>:<>
    <p>This permanently deletes the patient record. It cannot be undone. Use it only for registrations made by mistake.</p>
    <label>Type the MR number <strong className="mono">{patient.mrn}</strong> to confirm<input value={confirmText} onChange={e=>setConfirmText(e.target.value)} autoComplete="off"/></label>
   </>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions">
    <button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
    {!mustArchive&&<button type="button" className="secondary" onClick={()=>{setMustArchive(true);setError('');}} disabled={busy}>Archive instead</button>}
    {mustArchive?<button type="button" className="primary" onClick={archive} disabled={busy}>{busy?'Archiving…':'Archive patient'}</button>
    :<button type="button" className="danger" onClick={del} disabled={busy||confirmText.trim().toUpperCase()!==patient.mrn}>{busy?'Deleting…':'Delete permanently'}</button>}
   </div>
  </div>
 </Dialog>;
}

function OrderTable({orders,onOpen,empty}){
 if(!orders.length)return empty;
 return <div className="tablewrap"><table className="table"><thead><tr><th>Patient</th><th>Order</th><th>Investigations</th><th>Created</th><th>Status</th><th className="num">Amount</th><th><span className="sr-only">Action</span></th></tr></thead>
  <tbody>{orders.map(o=><tr key={o.id}>
   <td><button className="link strong" onClick={()=>onOpen(o)}>{o.patientName}</button></td>
   <td className="mono">{o.number}</td>
   <td>{o.tests[0]?.name}{o.tests.length>1&&<span className="sub">+{o.tests.length-1} more</span>}</td>
   <td className="nowrap">{date(o.createdAt)}</td><td><Badge status={o.status}/></td><td className="num">{money(o.total)}</td>
   <td className="row-actions"><button className="ghost strong" aria-label={`Open order ${o.number}`} onClick={()=>onOpen(o)}>{o.status==='Ordered'?'Collect':o.status==='Processing'?'Enter results':o.status==='Review'?'Review':o.status==='Verified'?'Report':'Open'}</button></td>
  </tr>)}</tbody></table></div>;
}

function Sidebar({route,go,organizationName,counts,lowStock,onSignOut,onChangePassword,open,can,me}){
 const nav=NAV.map(n=>n.items?{...n,items:n.items.filter(([,,c])=>can(c))}:n).filter(n=>!n.items||n.items.length);
 const [expanded,setExpanded]=useState(()=>new Set([groupOf(route)].filter(Boolean)));
 useEffect(()=>{const g=groupOf(route);if(g)setExpanded(s=>s.has(g)?s:new Set([...s,g]));},[route]);
 const toggle=g=>setExpanded(s=>{const n=new Set(s);n.has(g)?n.delete(g):n.add(g);return n;});
 const badge=label=>label==='Laboratory'&&counts.Review>0?<em className="nav-count" aria-label={`${counts.Review} awaiting review`}>{counts.Review}</em>:label==='Pharmacy'&&lowStock>0?<em className="nav-count warn" aria-label={`${lowStock} low stock`}>{lowStock}</em>:null;
 return <aside className={'sidebar'+(open?' open':'')} aria-label="Sidebar">
  <div className="sidebar-brand"><span className="logo" aria-hidden="true">+</span><div><strong>CareAxis</strong><span className="organization-name">{organizationName}</span></div></div>
  <nav aria-label="Main navigation">{nav.map(n=>{
   if(!n.items)return <button key={n.label} className={'nav-item'+(route===n.route?' active':'')} aria-current={route===n.route?'page':undefined} onClick={()=>go(n.route)}><Icon name={n.icon} size={18}/><span>{n.label}</span></button>;
   const isOpen=expanded.has(n.label),inGroup=groupOf(route)===n.label,id='nav-'+n.label.toLowerCase();
   return <div className={'nav-group'+(inGroup?' current':'')} key={n.label}>
    <button className="nav-item nav-parent" aria-expanded={isOpen} aria-controls={id} onClick={()=>toggle(n.label)}><Icon name={n.icon} size={18}/><span>{n.label}</span>{badge(n.label)}<Icon name="chevron" size={14} className={'chev'+(isOpen?' open':'')}/></button>
    {isOpen&&<div className="nav-sub" id={id}>{n.items.map(([r,l])=><button key={r} className={'nav-subitem'+(route===r?' active':'')} aria-current={route===r?'page':undefined} onClick={()=>go(r)}>{l}</button>)}</div>}
   </div>;
  })}</nav>
  <div className="sidebar-user"><span className="avatar" aria-hidden="true">{initials(me.name)||'U'}</span><div><strong>{me.name}</strong><span>{me.roleLabel}{!me.owner&&<> · <button className="link small-link" onClick={onChangePassword}>Change password</button></>}</span></div><button className="ghost icon" onClick={onSignOut} aria-label="Sign out" title="Sign out"><Icon name="logout" size={18}/></button></div>
 </aside>;
}

export default function App(){
 const [me,setMe]=useState(null),[boot,setBoot]=useState(true),[demo,setDemo]=useState(false),[organizationName,setOrganizationName]=useState('CareAxis Laboratory');
 const [route,setRoute]=useState(readRoute),[patients,setPatients]=useState([]),[orders,setOrders]=useState([]),[catalog,setCatalog]=useState([]),[doctors,setDoctors]=useState([]),[medicines,setMedicines]=useState([]);
 const [error,setError]=useState(''),[loading,setLoading]=useState(false),[orderForm,setOrderForm]=useState(null),[search,setSearch]=useState(''),[filter,setFilter]=useState('All'),[doctorFilter,setDoctorFilter]=useState(''),[showArchived,setShowArchived]=useState(false);
 const [detail,setDetail]=useState(null),[detailTab,setDetailTab]=useState(null),[assigning,setAssigning]=useState(null),[removing,setRemoving]=useState(null),[salePatient,setSalePatient]=useState(''),[changingPassword,setChangingPassword]=useState(false),[toast,setToast]=useState(''),[mobile,setMobile]=useState(false);
 const can=useCallback(cap=>!!me?.capabilities?.includes(cap),[me]);

 useEffect(()=>{let alive=true;Promise.all([api('config').then(c=>{if(alive){setDemo(c.demo);setOrganizationName(typeof c.organizationName==='string'&&c.organizationName.trim()?c.organizationName:'CareAxis Laboratory');}}),api('me').then(u=>{if(alive)setMe(u);}).catch(e=>{if(e.status!==401)throw e;})]).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setBoot(false);});return()=>{alive=false;};},[]);
 const clear=()=>{setPatients([]);setOrders([]);setDoctors([]);setMedicines([]);setCatalog([]);setDetail(null);setOrderForm(null);setAssigning(null);setRemoving(null);};
 useEffect(()=>{const expired=()=>{setMe(null);clear();setError('Your session has ended. Please sign in again.');};window.addEventListener('careaxis:session-expired',expired);return()=>window.removeEventListener('careaxis:session-expired',expired);},[]);
 useEffect(()=>{const fn=()=>{setRoute(readRoute());setSearch('');setFilter('All');setMobile(false);};window.addEventListener('hashchange',fn);return()=>window.removeEventListener('hashchange',fn);},[]);
 useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),5000);return()=>clearTimeout(timer);},[toast]);
 // "New lab order" is a link that opens the order form over the lab worklist.
 useEffect(()=>{if(route==='lab/new'&&can('orders.create')){setOrderForm({});go('lab/orders',true);}},[route,can]);
 // Each role loads only the data it is allowed to see.
 const refresh=async()=>{
  if(!me)return;
  setLoading(true);setError('');
  const load=(cap,path)=>me.capabilities.includes(cap)?api(path):Promise.resolve([]);
  try{const [p,o,c,d,m]=await Promise.all([load('patients.view','patients'),load('orders.view','orders'),load('catalog.view','catalog'),load('doctors.view','doctors'),load('medicines.view','medicines')]);setPatients(p);setOrders(o);setCatalog(c);setDoctors(d);setMedicines(m);}
  catch(e){if(e.status===401){setMe(null);clear();}setError(e.message);}
  finally{setLoading(false);}
 };
 useEffect(()=>{refresh();},[me]);
 const notify=useCallback(m=>setToast(m),[]);
 function go(r,replace=false){
  if(replace)history.replaceState(null,'','#'+r);else window.location.hash=r;
  setRoute(r);setSearch('');setFilter('All');setMobile(false);
 }
 const queue=status=>{go('lab/orders');setTimeout(()=>setFilter(status),0);};
 const signOut=async()=>{try{await api('logout',{});setMe(null);clear();}catch(e){setError(e.message);}};
 const onChanged=(updated,message)=>{setOrders(prev=>prev.map(o=>o.id===updated.id?updated:o));setDetail(updated);setToast(message);};
 const upsert=setter=>item=>setter(list=>list.some(x=>x.id===item.id)?list.map(x=>x.id===item.id?item:x):[...list,item]);
 const reloadDoctors=()=>{if(can('doctors.view'))api('doctors').then(setDoctors).catch(()=>{});};

 if(boot)return <div className="boot-screen" role="status"><span className="logo" aria-hidden="true">+</span><p>Loading CareAxis…</p></div>;
 if(!me)return <><Login demo={demo} organizationName={organizationName} notice={error.includes('session has')?error:''} onLogin={async()=>{setError('');setMe(await api('me'));}}/>{error&&!error.includes('session has')&&<div role="alert" className="connection-error">{error}<button className="secondary" onClick={()=>window.location.reload()}>Retry</button></div>}</>;

 const counts=Object.fromEntries(stages.map(s=>[s,orders.filter(o=>o.status===s).length]));
 const query=search.trim().toLowerCase();
 const newestFirst=[...orders].reverse();
 const filteredOrders=newestFirst.filter(o=>(filter==='All'||o.status===filter)&&(!query||(o.patientName+' '+o.number+' '+o.tests.map(t=>t.name).join(' ')).toLowerCase().includes(query)));
 const reportOrders=filteredOrders.filter(o=>['Review','Verified'].includes(o.status));
 const doctorName=id=>doctors.find(d=>d.id===id)?.name;
 const activePatients=patients.filter(p=>!p.archived);
 const archivedCount=patients.length-activePatients.length;
 const matchingPatients=[...(showArchived?patients.filter(p=>p.archived):activePatients)].reverse().filter(p=>(!doctorFilter||(doctorFilter==='none'?!p.doctorId:p.doctorId===doctorFilter))&&[p.name,p.mrn,p.phone,p.cnic,doctorName(p.doctorId)].filter(Boolean).join(' ').toLowerCase().includes(query));
 const lowStock=medicines.filter(isLowStock);
 const today=todayISO(),registeredToday=activePatients.filter(p=>String(p.createdAt).slice(0,10)===today).length;
 const openOrder=o=>{setDetailTab(null);setDetail(o);};
 const newOrder=patientId=>setOrderForm({presetPatient:patientId});
 const restorePatient=async p=>{try{const u=await api(`patients/${p.id}/restore`,{});upsert(setPatients)(u);if(archivedCount<=1)setShowArchived(false);notify(`${u.name} restored.`);}catch(e){setError(e.message);}};
 const orderEmpty=filtered=><Empty icon={filtered?'search':'lab'} title={filtered?'No matching orders':'No lab orders yet'} detail={filtered?'Try another search or stage.':can('orders.create')?'Create an order to start sample collection.':'Lab orders appear here.'} action={filtered?'Clear filters':can('orders.create')?'New lab order':undefined} onAction={filtered?()=>{setSearch('');setFilter('All');}:()=>newOrder()}/>;
 const [section,sub]=[route.split('/')[0],route.split('/').slice(1).join('/')];
 const allowed=ROUTE_CAP[route]?can(ROUTE_CAP[route]):route.startsWith('patients/edit/')?can('patients.edit'):true;

 return <CanContext.Provider value={can}><div className="shell">
  <Sidebar route={route} go={go} organizationName={organizationName} counts={counts} lowStock={lowStock.length} onSignOut={signOut} onChangePassword={()=>setChangingPassword(true)} open={mobile} can={can} me={me}/>
  {mobile&&<button className="scrim" aria-label="Close navigation" onClick={()=>setMobile(false)}/>}
  <div className="main">
   <header className="topbar">
    <button className="ghost icon menu-toggle" aria-label="Open navigation" aria-expanded={mobile} onClick={()=>setMobile(!mobile)}><Icon name="menu"/></button>
    <nav className="breadcrumb" aria-label="Breadcrumb">{groupOf(route)&&<><span>{groupOf(route)}</span><Icon name="chevron" size={12}/></>}<strong>{TITLES[route]||(route.startsWith('patients/edit/')?'Edit patient':'')}</strong></nav>
    <div className="topbar-right">
     {demo&&<span className="badge badge-warning" title="Fictional data that resets on restart">Demo data</span>}
     <span className="topbar-date">{new Date().toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'})}</span>
     <button className="ghost icon" title="Refresh" aria-label="Refresh data" disabled={loading} onClick={refresh}><Icon name="refresh" size={18}/></button>
     <button className="secondary signout" onClick={signOut}><Icon name="logout" size={16}/><span>Sign out</span></button>
    </div>
   </header>
   <main className="content" id="content">
    {error&&<div role="alert" className="error banner">{error}<button className="secondary small" onClick={refresh}>Retry</button></div>}
    {loading&&<div role="status" className="loading-bar" aria-label="Loading"/>}
    {!allowed&&<Empty icon="shield" title="Not available for your role" detail="Ask an administrator if you need access to this page." action="Go to overview" onAction={()=>go('overview')}/>}

    {allowed&&route==='overview'&&<>
     <PageHeader title={`Welcome, ${me.name}`} description={`${organizationName} · ${me.roleLabel}`}>{can('patients.edit')&&<button className="secondary" onClick={()=>go('patients/new')}><Icon name="users" size={16}/>Register patient</button>}{can('orders.create')&&<button className="primary" onClick={()=>newOrder()}><Icon name="plus" size={16}/>New lab order</button>}</PageHeader>
     <div className="kpis">
      {can('orders.view')&&[['Awaiting collection',counts.Ordered,'Ordered'],['In processing',counts.Collected+counts.Processing,'Processing'],['Awaiting review',counts.Review,'Review'],['Verified reports',counts.Verified,'Verified']].map(([t,v,s])=><button key={t} className="kpi clickable" onClick={()=>queue(s)}><span>{t}</span><strong>{v}</strong><small>View in worklist</small></button>)}
      {can('patients.view')&&<button className="kpi clickable" onClick={()=>go('patients')}><span>{me.role==='doctor'?'My patients':'Patients'}</span><strong>{activePatients.length}</strong><small>{registeredToday} registered today</small></button>}
      {can('medicines.view')&&<button className={'kpi clickable'+(lowStock.length?' warn':'')} onClick={()=>go('pharmacy/stock')}><span>Low stock</span><strong>{lowStock.length}</strong><small>At or below reorder level</small></button>}
      {can('accounting.view')&&<button className="kpi clickable" onClick={()=>go('accounting/summary')}><span>Accounting</span><strong>Summary</strong><small>Billing, payments and expenses</small></button>}
     </div>
     <div className="grid-2-1">
      {can('orders.view')&&<section className="card"><div className="card-head"><h2 className="card-title">Recent lab orders</h2><button className="ghost strong" onClick={()=>go('lab/orders')}>View all</button></div><OrderTable orders={newestFirst.slice(0,6)} onOpen={openOrder} empty={orderEmpty(false)}/></section>}
      {can('medicines.view')&&<section className="card"><div className="card-head"><h2 className="card-title">Low stock</h2><button className="ghost strong" onClick={()=>go('pharmacy/stock')}>Pharmacy</button></div>
       {!lowStock.length?<p className="table-empty">No medicines at or below their reorder level.</p>:<ul className="simple-list">{lowStock.slice(0,8).map(m=><li key={m.id}><span><strong>{m.name}</strong>{m.strength&&<span className="sub">{m.strength} · {m.form}</span>}</span><span className="stock-low">{m.stock} left</span></li>)}</ul>}
      </section>}
     </div>
    </>}

    {allowed&&route==='patients'&&<>
     <PageHeader title={me.role==='doctor'?'My patients':'All patients'} description={`${activePatients.length} active${archivedCount?` · ${archivedCount} archived`:''}`}>{can('patients.edit')&&<button className="primary" onClick={()=>go('patients/new')}><Icon name="plus" size={16}/>Register patient</button>}</PageHeader>
     <section className="card">
      <div className="toolbar">
       <div className="search"><Icon name="search" size={16}/><input aria-label="Search patients" placeholder="Name, MR number, phone, CNIC or doctor" value={search} onChange={e=>setSearch(e.target.value)}/></div>
       {me.role!=='doctor'&&<label className="inline-select">Doctor<select value={doctorFilter} onChange={e=>setDoctorFilter(e.target.value)}><option value="">All doctors</option><option value="none">Not assigned</option>{doctors.map(d=><option key={d.id} value={d.id}>{d.name}{d.active?'':' (inactive)'}</option>)}</select></label>}
       {(archivedCount>0||showArchived)&&<div className="segmented" role="group" aria-label="Patient status"><button aria-pressed={!showArchived} className={!showArchived?'active':''} onClick={()=>setShowArchived(false)}>Active</button><button aria-pressed={showArchived} className={showArchived?'active':''} onClick={()=>setShowArchived(true)}>Archived<span className="count">{archivedCount}</span></button></div>}
      </div>
      {!matchingPatients.length?<Empty icon="users" title={query||doctorFilter?'No matching patients':showArchived?'No archived patients':me.role==='doctor'?'No patients assigned to you':'No patients yet'} detail={query||doctorFilter?'Try another search or doctor.':me.role==='doctor'?'Patients assigned to you at registration appear here.':'Register a patient to create their record.'} action={query||doctorFilter?'Clear filters':can('patients.edit')&&!showArchived?'Register patient':undefined} onAction={()=>{if(query||doctorFilter){setSearch('');setDoctorFilter('');}else go('patients/new');}}/>
      :<div className="tablewrap"><table className="table"><thead><tr><th>Patient</th><th>MR number</th><th>Age / gender</th><th>Phone</th><th>Doctor</th><th>Registered</th><th><span className="sr-only">Actions</span></th></tr></thead>
       <tbody>{matchingPatients.map(p=><tr key={p.id} className={p.archived?'inactive':''}>
        <td><div className="person"><span className="avatar small" aria-hidden="true">{initials(p.name)}</span><span><strong>{p.name}</strong>{p.archived?<span className="sub">Archived{p.archiveReason?` · ${p.archiveReason}`:''}</span>:p.guardianName&&<span className="sub">{p.guardianName}</span>}</span></div></td>
        <td className="mono">{p.mrn}</td><td className="nowrap">{ageText(p)} / {p.sex}</td><td className="nowrap">{p.phone||<span className="muted">—</span>}</td>
        <td>{p.doctorId?doctorName(p.doctorId)||'Unknown':<span className="muted">Not assigned</span>}</td>
        <td className="nowrap">{date(p.createdAt)}</td>
        <td className="row-actions">
         {p.archived?(can('patients.delete')&&<button className="ghost strong" onClick={()=>restorePatient(p)}>Restore</button>):<>
          {can('patients.edit')&&<button className="ghost" onClick={()=>go('patients/edit/'+p.id)} aria-label={`Edit ${p.name}`}>Edit</button>}
          {can('patients.edit')&&<button className="ghost" onClick={()=>setAssigning(p)}>{p.doctorId?'Change doctor':'Assign doctor'}</button>}
          {can('orders.create')&&<button className="ghost strong" onClick={()=>newOrder(p.id)}>Lab order</button>}
          {can('patients.delete')&&<button className="ghost danger-text" onClick={()=>setRemoving(p)} aria-label={`Delete or archive ${p.name}`}>Delete</button>}
         </>}
        </td>
       </tr>)}</tbody></table></div>}
     </section>
    </>}
    {allowed&&route==='patients/new'&&<RegisterPatientPage patients={activePatients} doctors={doctors} onRegistered={p=>{upsert(setPatients)(p);notify(`${p.name} registered (${p.mrn}).`);}} onNewOrder={id=>{go('lab/orders');newOrder(id);}} onSell={id=>{setSalePatient(id);go('pharmacy/sell');}} onViewAll={()=>go('patients')}/>}
    {allowed&&route.startsWith('patients/edit/')&&(()=>{const p=patients.find(x=>x.id===route.slice('patients/edit/'.length));return p?<RegisterPatientPage key={p.id} patient={p} patients={activePatients} doctors={doctors} onUpdated={u=>{upsert(setPatients)(u);notify(`${u.name} updated.`);go('patients');}} onViewAll={()=>go('patients')}/>:loading?<p className="muted" role="status">Loading…</p>:<Empty icon="users" title="Patient not found" detail="This patient may not exist in this workspace." action="All patients" onAction={()=>go('patients')}/>;})()}
    {allowed&&route==='patients/analytics'&&<PatientAnalytics patients={activePatients} doctors={doctors}/>}

    {allowed&&section==='clinic'&&<DoctorsPage key={route} doctors={doctors} patients={activePatients} adding={sub==='doctors/new'} onAddClosed={()=>go('clinic/doctors',true)} onSaved={(d,m)=>{upsert(setDoctors)(d);notify(m);}} onViewPatients={id=>{setDoctorFilter(id);go('patients');}}/>}

    {allowed&&(route==='lab/orders'||route==='lab/new')&&<>
     <PageHeader title="Lab orders" description="Sample collection, results and verification.">{can('orders.create')&&<button className="primary" onClick={()=>newOrder()}><Icon name="plus" size={16}/>New lab order</button>}</PageHeader>
     {can('samples.collect')&&<SampleLookup onFound={async({order:found})=>{let full=orders.find(o=>o.id===found.id);if(!full){const latest=await api('orders');setOrders(latest);full=latest.find(o=>o.id===found.id);}if(!full)throw new Error('The order for this sample could not be loaded. Refresh and try again.');setDetailTab('Samples');setDetail(full);}}/>}
     <section className="card">
      <div className="toolbar">
       <div className="segmented scroll" role="group" aria-label="Filter by stage">{['All',...stages].map(s=><button key={s} aria-pressed={filter===s} className={filter===s?'active':''} onClick={()=>setFilter(s)}>{s==='Ordered'?'Collection':s}<span className="count">{s==='All'?orders.length:counts[s]}</span></button>)}</div>
       <div className="search"><Icon name="search" size={16}/><input aria-label="Search orders" placeholder="Patient, order or test" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      </div>
      <OrderTable orders={filteredOrders} onOpen={openOrder} empty={orderEmpty(!!query||filter!=='All')}/>
     </section>
    </>}
    {allowed&&route==='lab/tests'&&<>
     <PageHeader title="Manage tests" description="Investigations, sample types, turnaround and prices for new lab orders."/>
     <CatalogAdmin catalog={catalog} search={search} setSearch={setSearch} onSaved={(test,message)=>{setCatalog(c=>c.some(x=>x.id===test.id)?c.map(x=>x.id===test.id?test:x):[...c,test].sort((a,b)=>a.name.localeCompare(b.name)));notify(message);}}/>
    </>}
    {allowed&&route==='lab/reports'&&<>
     <PageHeader title="Reports" description="Results awaiting review and verified reports."/>
     <section className="card">
      <div className="toolbar">
       <div className="segmented" role="group" aria-label="Filter reports">{['All','Review','Verified'].map(s=><button key={s} aria-pressed={filter===s} className={filter===s?'active':''} onClick={()=>setFilter(s)}>{s==='Review'?'Awaiting review':s}<span className="count">{s==='All'?counts.Review+counts.Verified:counts[s]}</span></button>)}</div>
       <div className="search"><Icon name="search" size={16}/><input aria-label="Search reports" placeholder="Patient, order or test" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      </div>
      <OrderTable orders={reportOrders} onOpen={openOrder} empty={<Empty icon="report" title="No reports here" detail="Submitted and verified results appear here."/>}/>
     </section>
    </>}

    {allowed&&section==='pharmacy'&&<PharmacyPage tab={sub} onTab={t=>go('pharmacy/'+t)} presetPatient={salePatient} medicines={medicines} patients={activePatients} notify={notify} onReload={refresh} onMedicineSaved={(m,msg)=>{upsert(setMedicines)(m);notify(msg);}}/>}
    {allowed&&section==='accounting'&&<AccountingPage tab={sub} onTab={t=>go('accounting/'+t)} notify={notify}/>}
    {allowed&&section==='admin'&&<UsersPage key={route} ownerEmail={me.owner?me.email:''} notify={notify} onDoctorsChanged={reloadDoctors} startAdding={route==='admin/users/new'} onAddClosed={()=>go('admin/users',true)}/>}
   </main>
  </div>
  {orderForm&&<OrderForm presetPatient={orderForm.presetPatient} patients={activePatients} catalog={catalog} onClose={()=>setOrderForm(null)} onSaved={data=>{setOrders(o=>[...o,data]);setOrderForm(null);if(route!=='lab/orders')go('lab/orders');setDetailTab(null);setDetail(data);notify('Lab order created. Ready for sample collection.');}}/>}
  {assigning&&<AssignDoctorDialog patient={assigning} doctors={doctors} onClose={()=>setAssigning(null)} onSaved={p=>{setAssigning(null);upsert(setPatients)(p);notify(p.doctorId?`${p.name} assigned to ${doctorName(p.doctorId)}.`:`Doctor removed from ${p.name}.`);}}/>}
  {removing&&<RemovePatientDialog patient={removing} orderCount={orders.filter(o=>o.patientId===removing.id).length} onClose={()=>setRemoving(null)} onDeleted={()=>{setPatients(ps=>ps.filter(x=>x.id!==removing.id));notify(`${removing.name} deleted.`);setRemoving(null);}} onArchived={p=>{upsert(setPatients)(p);notify(`${p.name} archived.`);setRemoving(null);}}/>}
  {changingPassword&&<ChangePasswordDialog onClose={()=>setChangingPassword(false)} onSaved={()=>{setChangingPassword(false);notify('Password changed.');}}/>}
  {detail&&<OrderDetail key={detail.id} organizationName={organizationName} initialTab={detailTab} order={detail} patient={patients.find(p=>p.id===detail.patientId)} demo={demo} onClose={()=>setDetail(null)} onChanged={onChanged}/>}
  {toast&&<div className="toast" role="status"><Icon name="check" size={18}/><span>{toast}</span><button className="ghost icon" aria-label="Dismiss notification" onClick={()=>setToast('')}><Icon name="close" size={14}/></button></div>}
 </div></CanContext.Provider>;
}
