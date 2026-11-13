import React,{useState} from 'react';
import {api,Icon,Dialog,Empty,money,date} from './ui.jsx';
import {t} from './i18n.js';

const MAX_PRICE=1000000;
const filters=['Active','Inactive','All'];

function TestForm({test,onClose,onSaved}){
 const editing=!!test,[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const submit=async e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.currentTarget)),price=Number(f.price);
  if(!Number.isInteger(price)||price<1||price>MAX_PRICE){setError(t('Price must be a whole number of rupees from 1 to 1,000,000.'));return;}
  const fields={name:f.name,department:f.department,sample:f.sample,tat:f.tat,price};
  setBusy(true);setError('');
  try{
   const saved=editing?await api('catalog/'+test.id,fields,'PATCH'):await api('catalog',{code:f.code,...fields});
   onSaved(saved,editing?t('Test updated. New orders will use these details.'):t('Test added to the catalog.'));
  }catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?t('Edit {name}',{name:test.name}):t('Add a test')} description={editing?t('Changes apply to new orders only.'):t('Add an investigation your laboratory offers.')} onClose={onClose} dirty={dirty} busy={busy}>
  <form className="creation-form" onChange={()=>setDirty(true)} onSubmit={submit}>
   <label>{t('Test code')} {editing?<em>{t('Cannot be changed')}</em>:<em>{t('Required')}</em>}<input name="code" defaultValue={test?.id} disabled={editing} required={!editing} minLength={2} maxLength={40} pattern="[A-Za-z0-9][A-Za-z0-9\-]{1,39}" placeholder={t('e.g. lipid-profile')} autoComplete="off" autoFocus={!editing}/>{!editing&&<small>{t('Letters, numbers and hyphens. Stored in lowercase and permanent, so past orders always point to the same test.')}</small>}</label>
   <label>{t('Test name')}<input name="name" defaultValue={test?.name} required minLength={2} maxLength={100} autoComplete="off" autoFocus={editing}/></label>
   <div className="formrow"><label>{t('Department')}<input name="department" defaultValue={test?.department} required minLength={2} maxLength={60}/></label><label>{t('Sample type')}<input name="sample" defaultValue={test?.sample} required minLength={2} maxLength={60}/></label></div>
   <div className="formrow"><label>{t('Turnaround time')}<input name="tat" defaultValue={test?.tat} required maxLength={40} placeholder={t('e.g. 6 hours')}/></label><label>{t('Price (Rs.)')}<input name="price" type="number" defaultValue={test?.price} required min={1} max={MAX_PRICE} step={1} inputMode="numeric"/></label></div>
   <div className="form-hint"><Icon name="shield" size={17}/>{t('Existing orders keep the test name, sample and price recorded when they were created. Price changes are logged with your account.')}</div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="dialog-actions"><span>{t('All fields are required.')}</span><button className="primary" disabled={busy}>{busy?t('Saving…'):editing?t('Save changes'):t('Add test')}<Icon name="arrow" size={16}/></button></div>
  </form>
 </Dialog>;
}

function ConfirmDeactivate({test,onClose,onSaved}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 return <Dialog title={t('Deactivate {name}?',{name:test.name})} description={t('Inactive tests can\'t be added to new orders.')} onClose={onClose} busy={busy}>
  <div className="review-confirm"><p>{t('Orders already created keep their recorded test details and price, and can still be collected, processed, reported and verified. You can reactivate this test at any time.')}</p>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>{t('Keep active')}</button><button type="button" className="danger" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{onSaved(await api('catalog/'+test.id,{active:false},'PATCH'),t('{name} deactivated.',{name:test.name}));}catch(e){setError(e.message);setBusy(false);}}}>{busy?t('Deactivating…'):t('Deactivate test')}</button></div>
  </div>
 </Dialog>;
}

export default function CatalogAdmin({catalog,search,setSearch,onSaved}){
 const [filter,setFilter]=useState('Active'),[editing,setEditing]=useState(null),[deactivating,setDeactivating]=useState(null),[busyId,setBusyId]=useState(''),[error,setError]=useState('');
 const query=search.trim().toLowerCase();
 const counts={Active:catalog.filter(tx=>tx.active).length,Inactive:catalog.filter(tx=>!tx.active).length,All:catalog.length};
 const shown=catalog.filter(tx=>(filter==='All'||(filter==='Active')===!!tx.active)&&(tx.name+' '+tx.department+' '+tx.id).toLowerCase().includes(query));
 const saved=(test,message)=>{setEditing(null);setDeactivating(null);setError('');onSaved(test,message);};
 const reactivate=async test=>{setBusyId(test.id);setError('');try{saved(await api('catalog/'+test.id,{active:true},'PATCH'),t('{name} reactivated.',{name:test.name}));}catch(e){setError(e.message);}finally{setBusyId('');}};
 return <>
  <section className="panel worklist" style={{marginBottom:20}}>
   <div className="worklist-toolbar">
    <div className="filter-tabs" aria-label={t('Filter tests')}>{filters.map(f=><button key={f} aria-pressed={filter===f} className={filter===f?'active':''} onClick={()=>setFilter(f)}>{f==='All'?t('All tests'):t(f)}<span>{counts[f]}</span></button>)}</div>
    <div className="worklist-search"><div className="search-control"><Icon name="search" size={17}/><input aria-label={t('Search catalog')} placeholder={t('Search tests, codes or departments')} value={search} onChange={e=>setSearch(e.target.value)}/></div><button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>{t('Add test')}</button></div>
   </div>
   <div className="table-footer"><Icon name="shield" size={14}/>{t('Prices and details apply to new orders. Deactivate a test to stop ordering it; it is never deleted, so past orders and reports stay intact.')}</div>
  </section>
  {error&&<div className="error" role="alert">{error}</div>}
  {!catalog.length?<Empty icon="book" title={t('Your catalog is empty')} detail={t('Add the investigations your laboratory offers, with sample type, turnaround and price.')} action={t('Add test')} onAction={()=>setEditing('new')}/>
  :!shown.length?<Empty icon="search" title={t('No investigations found')} detail={query?t('Try a test name, code or department.'):t(filter==='Active'?'No active tests.':'No inactive tests.')} action={query?t('Clear search'):t('Show all tests')} onAction={()=>query?setSearch(''):setFilter('All')}/>
  :<div className="catalog">{shown.map(tx=><article className="panel testcard" key={tx.id} style={tx.active?undefined:{opacity:.72}}>
   <div className="catalog-icon"><Icon name="lab"/></div>
   <span className="eyebrow">{tx.department} · <span className="mono">{tx.id}</span></span>
   <h2>{tx.name}{!tx.active&&<span className="soft-chip" style={{marginLeft:10,verticalAlign:'middle'}}>{t('Inactive')}</span>}</h2>
   <p>{tx.sample}</p>
   <p className="muted" style={{fontSize:10,marginTop:6}}>{tx.updatedBy?t('Updated {date} by {user}',{date:date(tx.updatedAt),user:tx.updatedBy}):t('Updated {date}',{date:date(tx.updatedAt)})}</p>
   <div style={{display:'flex',gap:10,marginTop:16,flexWrap:'wrap'}}>
    <button className="secondary" onClick={()=>setEditing(tx)} aria-label={t('Edit {name}',{name:tx.name})}>{t('Edit')}</button>
    {tx.active?<button className="secondary" onClick={()=>setDeactivating(tx)} aria-label={t('Deactivate {name}',{name:tx.name})}>{t('Deactivate')}</button>:<button className="secondary" disabled={busyId===tx.id} onClick={()=>reactivate(tx)} aria-label={t('Reactivate {name}',{name:tx.name})}>{busyId===tx.id?t('Reactivating…'):t('Reactivate')}</button>}
   </div>
   <div><span><Icon name="clock" size={15}/> {t('{tat} turnaround',{tat:tx.tat})}</span><b>{money(tx.price)}</b></div>
  </article>)}</div>}
  {editing&&<TestForm test={editing==='new'?null:editing} onClose={()=>setEditing(null)} onSaved={saved}/>}
  {deactivating&&<ConfirmDeactivate test={deactivating} onClose={()=>setDeactivating(null)} onSaved={saved}/>}
 </>;
}
