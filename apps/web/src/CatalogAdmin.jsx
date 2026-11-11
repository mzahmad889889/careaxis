import React,{useState} from 'react';
import {api,Icon,Dialog,Empty,money,date} from './ui.jsx';

const MAX_PRICE=1000000;
const filters=['Active','Inactive','All'];

function TestForm({test,onClose,onSaved}){
 const editing=!!test,[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const submit=async e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.currentTarget)),price=Number(f.price);
  if(!Number.isInteger(price)||price<1||price>MAX_PRICE){setError('Price must be a whole number of rupees from 1 to 1,000,000.');return;}
  const fields={name:f.name,department:f.department,sample:f.sample,tat:f.tat,price};
  setBusy(true);setError('');
  try{
   const saved=editing?await api('catalog/'+test.id,fields,'PATCH'):await api('catalog',{code:f.code,...fields});
   onSaved(saved,editing?'Test updated. New orders will use these details.':'Test added to the catalog.');
  }catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?`Edit ${test.name}`:'Add a test'} description={editing?'Changes apply to new orders only.':'Add an investigation your laboratory offers.'} onClose={onClose} dirty={dirty} busy={busy}>
  <form className="creation-form" onChange={()=>setDirty(true)} onSubmit={submit}>
   <label>Test code {editing?<em>Cannot be changed</em>:<em>Required</em>}<input name="code" defaultValue={test?.id} disabled={editing} required={!editing} minLength={2} maxLength={40} pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,39}" placeholder="e.g. lipid-profile" autoComplete="off" autoFocus={!editing}/>{!editing&&<small>Letters, numbers and hyphens. Stored in lowercase and permanent, so past orders always point to the same test.</small>}</label>
   <label>Test name<input name="name" defaultValue={test?.name} required minLength={2} maxLength={100} autoComplete="off" autoFocus={editing}/></label>
   <div className="formrow"><label>Department<input name="department" defaultValue={test?.department} required minLength={2} maxLength={60}/></label><label>Sample type<input name="sample" defaultValue={test?.sample} required minLength={2} maxLength={60}/></label></div>
   <div className="formrow"><label>Turnaround time<input name="tat" defaultValue={test?.tat} required maxLength={40} placeholder="e.g. 6 hours"/></label><label>Price (Rs.)<input name="price" type="number" defaultValue={test?.price} required min={1} max={MAX_PRICE} step={1} inputMode="numeric"/></label></div>
   <div className="form-hint"><Icon name="shield" size={17}/>Existing orders keep the test name, sample and price recorded when they were created. Price changes are logged with your account.</div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="dialog-actions"><span>All fields are required.</span><button className="primary" disabled={busy}>{busy?'Saving…':editing?'Save changes':'Add test'}<Icon name="arrow" size={16}/></button></div>
  </form>
 </Dialog>;
}

function ConfirmDeactivate({test,onClose,onSaved}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 return <Dialog title={`Deactivate ${test.name}?`} description="Inactive tests can't be added to new orders." onClose={onClose} busy={busy}>
  <div className="review-confirm"><p>Orders already created keep their recorded test details and price, and can still be collected, processed, reported and verified. You can reactivate this test at any time.</p>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Keep active</button><button type="button" className="danger" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{onSaved(await api('catalog/'+test.id,{active:false},'PATCH'),`${test.name} deactivated.`);}catch(e){setError(e.message);setBusy(false);}}}>{busy?'Deactivating…':'Deactivate test'}</button></div>
  </div>
 </Dialog>;
}

export default function CatalogAdmin({catalog,search,setSearch,onSaved}){
 const [filter,setFilter]=useState('Active'),[editing,setEditing]=useState(null),[deactivating,setDeactivating]=useState(null),[busyId,setBusyId]=useState(''),[error,setError]=useState('');
 const query=search.trim().toLowerCase();
 const counts={Active:catalog.filter(t=>t.active).length,Inactive:catalog.filter(t=>!t.active).length,All:catalog.length};
 const shown=catalog.filter(t=>(filter==='All'||(filter==='Active')===!!t.active)&&(t.name+' '+t.department+' '+t.id).toLowerCase().includes(query));
 const saved=(test,message)=>{setEditing(null);setDeactivating(null);setError('');onSaved(test,message);};
 const reactivate=async test=>{setBusyId(test.id);setError('');try{saved(await api('catalog/'+test.id,{active:true},'PATCH'),`${test.name} reactivated.`);}catch(e){setError(e.message);}finally{setBusyId('');}};
 return <>
  <section className="panel worklist" style={{marginBottom:20}}>
   <div className="worklist-toolbar">
    <div className="filter-tabs" aria-label="Filter tests">{filters.map(f=><button key={f} aria-pressed={filter===f} className={filter===f?'active':''} onClick={()=>setFilter(f)}>{f==='All'?'All tests':f}<span>{counts[f]}</span></button>)}</div>
    <div className="worklist-search"><div className="search-control"><Icon name="search" size={17}/><input aria-label="Search catalog" placeholder="Search tests, codes or departments" value={search} onChange={e=>setSearch(e.target.value)}/></div><button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>Add test</button></div>
   </div>
   <div className="table-footer"><Icon name="shield" size={14}/>Prices and details apply to new orders. Deactivate a test to stop ordering it; it is never deleted, so past orders and reports stay intact.</div>
  </section>
  {error&&<div className="error" role="alert">{error}</div>}
  {!catalog.length?<Empty icon="book" title="Your catalog is empty" detail="Add the investigations your laboratory offers, with sample type, turnaround and price." action="Add test" onAction={()=>setEditing('new')}/>
  :!shown.length?<Empty icon="search" title="No investigations found" detail={query?'Try a test name, code or department.':`No ${filter.toLowerCase()} tests.`} action={query?'Clear search':'Show all tests'} onAction={()=>query?setSearch(''):setFilter('All')}/>
  :<div className="catalog">{shown.map(t=><article className="panel testcard" key={t.id} style={t.active?undefined:{opacity:.72}}>
   <div className="catalog-icon"><Icon name="lab"/></div>
   <span className="eyebrow">{t.department} · <span className="mono">{t.id}</span></span>
   <h2>{t.name}{!t.active&&<span className="soft-chip" style={{marginLeft:10,verticalAlign:'middle'}}>Inactive</span>}</h2>
   <p>{t.sample}</p>
   <p className="muted" style={{fontSize:10,marginTop:6}}>Updated {date(t.updatedAt)}{t.updatedBy?` by ${t.updatedBy}`:''}</p>
   <div style={{display:'flex',gap:10,marginTop:16,flexWrap:'wrap'}}>
    <button className="secondary" onClick={()=>setEditing(t)} aria-label={`Edit ${t.name}`}>Edit</button>
    {t.active?<button className="secondary" onClick={()=>setDeactivating(t)} aria-label={`Deactivate ${t.name}`}>Deactivate</button>:<button className="secondary" disabled={busyId===t.id} onClick={()=>reactivate(t)} aria-label={`Reactivate ${t.name}`}>{busyId===t.id?'Reactivating…':'Reactivate'}</button>}
   </div>
   <div><span><Icon name="clock" size={15}/> {t.tat} turnaround</span><b>{money(t.price)}</b></div>
  </article>)}</div>}
  {editing&&<TestForm test={editing==='new'?null:editing} onClose={()=>setEditing(null)} onSaved={saved}/>}
  {deactivating&&<ConfirmDeactivate test={deactivating} onClose={()=>setDeactivating(null)} onSaved={saved}/>}
 </>;
}
