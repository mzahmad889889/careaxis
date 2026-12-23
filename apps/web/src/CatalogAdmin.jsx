import React,{useState} from 'react';
import {IconButton,api,Icon,Dialog,Empty,money,date} from './ui.jsx';
import {t} from './i18n.js';
import {SearchField,NoMatch} from './states.jsx';

const MAX_PRICE=1000000;
const filters=['Active','Inactive','All'];
const priced=x=>Number.isInteger(x.price);

// Sets a price straight from the card (tests and packages from the starter list start without one).
export function QuickPrice({path,name,onSaved}){
 const [value,setValue]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{
  e.preventDefault();const price=Number(value);
  if(!Number.isInteger(price)||price<1||price>MAX_PRICE){setError(t('Price must be a whole number of rupees from 1 to 1,000,000.'));return;}
  setBusy(true);setError('');
  try{onSaved(await api(path,{price},'PATCH'),t('Price set for {name}.',{name}));setValue('');}catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <form className="quick-price" onSubmit={submit}><span className="soft-chip warn-chip">{t('Price not set')}</span><input type="number" min={1} max={MAX_PRICE} step={1} inputMode="numeric" required aria-label={t('Price for {name} (Rs.)',{name})} placeholder={t('Price (Rs.)')} value={value} onChange={e=>setValue(e.target.value)}/><button className="secondary small" disabled={busy}>{busy?t('Saving…'):t('Save')}</button>{error&&<small className="error-text" role="alert">{error}</small>}</form>;
}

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
   <div className="formrow"><label>{t('Turnaround time')}<input name="tat" defaultValue={test?.tat} required maxLength={40} placeholder={t('e.g. 6 hours')}/></label><label>{t('Price (Rs.)')}<input name="price" type="number" defaultValue={test?.price??''} required min={1} max={MAX_PRICE} step={1} inputMode="numeric"/></label></div>
   <div className="form-hint"><Icon name="shield" size={17}/>{t('Existing orders keep the test name, sample and price recorded when they were created. Price changes are logged with your account.')}</div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="dialog-actions"><span>{t('All fields are required.')}</span><button className="primary" disabled={busy}>{busy?t('Saving…'):editing?t('Save changes'):t('Add test')}<Icon name="arrow" size={16}/></button></div>
  </form>
 </Dialog>;
}

// The report template: what the result entry and the printed report show for this test. Rows are kept
// flat here (each with its section) and grouped into sections on save.
const flatRows=tpl=>(tpl?.sections||[]).flatMap(s=>s.rows.map(r=>({key:Math.random(),section:s.name,parameter:r.parameter,reference:r.reference,unit:r.unit})));
const blankTemplateRow=section=>({key:Math.random(),section,parameter:'',reference:'',unit:''});
function TemplateForm({test,onClose,onSaved}){
 const [title,setTitle]=useState(test.template?.title||test.name),[rows,setRows]=useState(()=>test.template?flatRows(test.template):[blankTemplateRow('')]),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState(''),[removing,setRemoving]=useState(false);
 const set=(key,changes)=>{setDirty(true);setRows(rs=>rs.map(r=>r.key===key?{...r,...changes}:r));};
 const save=async template=>{setBusy(true);setError('');try{onSaved(await api('catalog/'+test.id,{template},'PATCH'),template?t('Report template saved for {name}. New orders will use it.',{name:test.name}):t('Report template removed from {name}.',{name:test.name}));}catch(err){setError(err.message);}finally{setBusy(false);}};
 const submit=e=>{
  e.preventDefault();
  // Rows with the same section name go under one heading, in the order the sections first appear.
  const sections=[];for(const r of rows){const name=r.section.trim(),same=sections.find(s=>s.name.toLowerCase()===name.toLowerCase()),row={parameter:r.parameter.trim(),reference:r.reference.trim(),unit:r.unit.trim()};if(same)same.rows.push(row);else sections.push({name,rows:[row]});}
  save({title:title.trim(),sections});
 };
 return <Dialog title={t('Report template · {name}',{name:test.name})} description={t('The rows staff fill in and the printed report shows. Orders already created keep the template they were made with.')} onClose={onClose} dirty={dirty} busy={busy} wide>
  <form className="form" onSubmit={submit}>
   <label>{t('Report title')}<input required minLength={2} maxLength={100} value={title} onChange={e=>{setDirty(true);setTitle(e.target.value);}}/></label>
   <div className="picker-head"><strong>{t('Rows')}</strong><span className="muted">{t('{n} rows',{n:rows.length})} · {t('Rows with the same section are printed under one heading.')}</span></div>
   {rows.map((r,i)=><div key={r.key} className="template-row">
    <label>{t('Section')} <span className="optional">{t('Optional')}</span><input maxLength={60} value={r.section} onChange={e=>set(r.key,{section:e.target.value})} placeholder={t('e.g. LIPID PROFILE')}/></label>
    <label>{t('Parameter')}<input required maxLength={80} value={r.parameter} onChange={e=>set(r.key,{parameter:e.target.value})}/></label>
    <label>{t('Reference value')} <span className="optional">{t('Optional')}</span><textarea rows={1} maxLength={200} value={r.reference} onChange={e=>set(r.key,{reference:e.target.value})} placeholder={t('e.g. 15 - 45 or M: 0.7 - 1.3 | F: 0.6 - 1.1')}/></label>
    <label>{t('Unit')} <span className="optional">{t('Optional')}</span><input maxLength={40} value={r.unit} onChange={e=>set(r.key,{unit:e.target.value})}/></label>
    <button type="button" className="ghost icon" aria-label={t('Remove row {n}',{n:i+1})} disabled={rows.length<=1} onClick={()=>{setDirty(true);setRows(rs=>rs.filter(x=>x.key!==r.key));}}><Icon name="close" size={14}/></button>
   </div>)}
   <div className="form-actions start"><button type="button" className="secondary small" disabled={rows.length>=100} onClick={()=>{setDirty(true);setRows(rs=>[...rs,blankTemplateRow(rs[rs.length-1]?.section||'')]);}}><Icon name="plus" size={14}/>{t('Add row')}</button></div>
   <p className="hint">{t('Results are flagged only from reference values written as a range (15 - 45), "Less than 200", "Up to 40", "> 40", or by sex as "M: … | F: …". Other text is printed as written.')}</p>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions">{test.template&&<button type="button" className="secondary danger-text" disabled={busy} onClick={()=>{if(removing)save(null);else setRemoving(true);}}>{removing?t('Confirm: remove template'):t('Remove template')}</button>}<button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy}>{busy?t('Saving…'):t('Save template')}</button></div>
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

export default function CatalogAdmin({catalog,search,setSearch,onSaved,onReport}){
 const [filter,setFilter]=useState('Active'),[editing,setEditing]=useState(null),[templating,setTemplating]=useState(null),[deactivating,setDeactivating]=useState(null),[busyId,setBusyId]=useState(''),[error,setError]=useState('');
 const query=search.trim().toLowerCase();
 const counts={Active:catalog.filter(tx=>tx.active).length,Inactive:catalog.filter(tx=>!tx.active).length,All:catalog.length};
 const shown=catalog.filter(tx=>(filter==='All'||(filter==='Active')===!!tx.active)&&(tx.name+' '+tx.department+' '+tx.id).toLowerCase().includes(query));
 const saved=(test,message)=>{setEditing(null);setTemplating(null);setDeactivating(null);setError('');onSaved(test,message);};
 const reactivate=async test=>{setBusyId(test.id);setError('');try{saved(await api('catalog/'+test.id,{active:true},'PATCH'),t('{name} reactivated.',{name:test.name}));}catch(e){setError(e.message);}finally{setBusyId('');}};
 return <>
  <section className="panel worklist" style={{marginBottom:20}}>
   <div className="worklist-toolbar">
    <div className="filter-tabs" role="group" aria-label={t('Filter tests')}>{filters.map(f=><button key={f} aria-pressed={filter===f} className={filter===f?'active':''} onClick={()=>setFilter(f)}>{f==='All'?t('All tests'):t(f)}<span>{counts[f]}</span></button>)}</div>
    <div className="worklist-search"><SearchField label={t('Search tests')} placeholder={t('Search tests, codes or departments')} value={search} onChange={setSearch}/><button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>{t('Add test')}</button></div>
   </div>
   <div className="table-footer"><Icon name="shield" size={14}/>{t('Prices and details apply to new orders. Deactivate a test to stop ordering it; it is never deleted, so past orders and reports stay intact.')}</div>
  </section>
  {catalog.some(x=>x.active&&!priced(x))&&<div className="callout warn" role="status">{t('{n} tests have no price yet. They can be ordered inside a package, but not on their own until you set a price.',{n:catalog.filter(x=>x.active&&!priced(x)).length})}</div>}
  {error&&<div className="error" role="alert">{error}</div>}
  {!catalog.length?<Empty icon="book" title={t('Your catalog is empty')} detail={t('Add the investigations your laboratory offers, with sample type, turnaround and price.')} action={t('Add test')} onAction={()=>setEditing('new')}/>
  :!shown.length?<section className="card"><NoMatch title={query?t('No tests found'):t(filter==='Active'?'No active tests.':'No inactive tests.')} query={search.trim()} filtered={filter!=='All'} hint={query?t('Try a test name, code or department.'):undefined} onClear={()=>{setSearch('');setFilter('All');}}/></section>
  :<div className="catalog">{shown.map(tx=><article className="panel testcard" key={tx.id} style={tx.active?undefined:{opacity:.72}}>
   <div className="catalog-icon"><Icon name="lab"/></div>
   <span className="eyebrow">{tx.department} · <span className="mono">{tx.id}</span></span>
   <h2>{tx.active?<button type="button" className="link strong test-link" onClick={()=>onReport({testId:tx.id})}>{tx.name}</button>:tx.name}{!tx.active&&<span className="soft-chip" style={{marginLeft:10,verticalAlign:'middle'}}>{t('Inactive')}</span>}</h2>
   <p>{tx.sample==='Not set'?<span className="muted">{t('Sample type not set')}</span>:tx.sample}</p>
   <p className="muted" style={{fontSize:10,marginTop:6}}>{tx.updatedBy?t('Updated {date} by {user}',{date:date(tx.updatedAt),user:tx.updatedBy}):t('Updated {date}',{date:date(tx.updatedAt)})}</p>
   <div style={{display:'flex',gap:10,marginTop:16,flexWrap:'wrap'}}>
    {tx.active&&<button type="button" className="secondary small" onClick={()=>onReport({testId:tx.id})}><Icon name="print" size={15}/>{t('Enter results')}</button>}
    <IconButton icon="edit" label={t('Edit {name}',{name:tx.name})} onClick={()=>setEditing(tx)}/>
    <IconButton icon="report" label={tx.template?t('Report template of {name}',{name:tx.name}):t('Add a report template to {name}',{name:tx.name})} onClick={()=>setTemplating(tx)}/>
    {tx.active?<IconButton icon="ban" tone="danger" label={t('Deactivate {name}',{name:tx.name})} onClick={()=>setDeactivating(tx)}/>:<IconButton icon="restore" tone="primary" label={t('Reactivate {name}',{name:tx.name})} disabled={busyId===tx.id} onClick={()=>reactivate(tx)}/>}
   </div>
   <div><span><Icon name="clock" size={15}/> {tx.tat==='Not set'?t('Turnaround not set'):t('{tat} turnaround',{tat:tx.tat})}</span>{priced(tx)?<b>{money(tx.price)}</b>:<QuickPrice path={'catalog/'+tx.id} name={tx.name} onSaved={saved}/>}</div>
  </article>)}</div>}
  {editing&&<TestForm test={editing==='new'?null:editing} onClose={()=>setEditing(null)} onSaved={saved}/>}
  {templating&&<TemplateForm test={templating} onClose={()=>setTemplating(null)} onSaved={saved}/>}
  {deactivating&&<ConfirmDeactivate test={deactivating} onClose={()=>setDeactivating(null)} onSaved={saved}/>}
 </>;
}

function PackageForm({pack,catalog,onClose,onSaved}){
 const editing=!!pack,[name,setName]=useState(pack?.name||''),[price,setPrice]=useState(pack?.price??''),[tests,setTests]=useState(pack?.testIds||[]),[query,setQuery]=useState(''),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const choices=catalog.filter(x=>(x.active||tests.includes(x.id))&&x.name.toLowerCase().includes(query.trim().toLowerCase()));
 const submit=async e=>{
  e.preventDefault();
  const p=price===''?null:Number(price);
  if(p!==null&&(!Number.isInteger(p)||p<1||p>MAX_PRICE)){setError(t('Price must be a whole number of rupees from 1 to 1,000,000.'));return;}
  if(!tests.length){setError(t('Choose at least one test.'));return;}
  setBusy(true);setError('');
  const body={name,price:p,testIds:tests};
  try{onSaved(editing?await api('lab-packages/'+pack.id,body,'PATCH'):await api('lab-packages',body),editing?t('Package updated. New orders will use it.'):t('Package added.'));}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 const sum=catalog.filter(x=>tests.includes(x.id)&&priced(x)).reduce((s,x)=>s+x.price,0);
 return <Dialog title={editing?t('Edit {name}',{name:pack.name}):t('Add a package')} description={t('A package groups tests at one price. Each test still gets its own sample and result.')} onClose={onClose} dirty={dirty} busy={busy} wide>
  <form className="form" onChange={()=>setDirty(true)} onSubmit={submit}>
   <div className="form-row"><label>{t('Package name')}<input required minLength={2} maxLength={100} value={name} onChange={e=>setName(e.target.value)} autoComplete="off"/></label>
    <label>{t('Package price (Rs.)')} <span className="optional">{t('Needed before ordering')}</span><input type="number" min={1} max={MAX_PRICE} step={1} inputMode="numeric" value={price} onChange={e=>setPrice(e.target.value)}/></label></div>
   <div className="picker-head"><strong>{t('Tests in this package')}</strong><span className="muted">{t('{n} selected',{n:tests.length})}{sum?' · '+t('separately {amount}',{amount:money(sum)}):''}</span></div>
   <SearchField label={t('Search tests')} placeholder={t('Search tests')} value={query} onChange={setQuery}/>
   {!choices.length&&(query.trim()?<NoMatch title={t('No tests found')} query={query.trim()} onClear={()=>setQuery('')}/>:<p className="hint">{t('No active tests. Add tests under Manage tests first.')}</p>)}
   <div className="choice-list">{choices.map(x=><label key={x.id} className={'choice'+(tests.includes(x.id)?' chosen':'')}><input type="checkbox" checked={tests.includes(x.id)} onChange={e=>setTests(e.target.checked?[...tests,x.id]:tests.filter(id=>id!==x.id))}/><span><strong>{x.name}</strong><small>{x.active?x.department:t('Inactive')}</small></span><b>{priced(x)?money(x.price):<span className="muted">{t('No price')}</span>}</b></label>)}</div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy}>{busy?t('Saving…'):editing?t('Save changes'):t('Add package')}</button></div>
  </form>
 </Dialog>;
}

// Without the tests list (testsReady false) packages can be read and searched, but not put together.
export function PackagesAdmin({packages,catalog,testsReady=true,onSaved,onReport}){
 const [editing,setEditing]=useState(null),[busyId,setBusyId]=useState(''),[error,setError]=useState(''),[query,setQuery]=useState('');
 const nameOf=id=>catalog.find(x=>x.id===id)?.name||id;
 const shown=packages.filter(p=>(p.name+' '+p.testIds.map(nameOf).join(' ')).toLowerCase().includes(query.trim().toLowerCase()));
 const saved=(p,message)=>{setEditing(null);setError('');onSaved(p,message);};
 const toggle=async p=>{setBusyId(p.id);setError('');try{saved(await api('lab-packages/'+p.id,{active:!p.active},'PATCH'),p.active?t('{name} deactivated.',{name:p.name}):t('{name} reactivated.',{name:p.name}));}catch(e){setError(e.message);}finally{setBusyId('');}};
 return <>
  <section className="panel worklist" style={{marginBottom:20}}>
   <div className="worklist-toolbar"><p className="muted">{t('Packages are ordered at their own price. Each test inside still gets its own sample, result and report line.')}</p><div className="worklist-search">{packages.length>0&&<SearchField label={t('Search packages')} placeholder={t('Search packages or tests')} value={query} onChange={setQuery}/>}<button className="primary" disabled={!testsReady} onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>{t('Add package')}</button></div></div>
  </section>
  {packages.some(p=>p.active&&!priced(p))&&<div className="callout warn" role="status">{t('{n} packages have no price yet and cannot be ordered until you set one.',{n:packages.filter(p=>p.active&&!priced(p)).length})}</div>}
  {error&&<div className="error" role="alert">{error}</div>}
  {!packages.length?<Empty icon="book" title={t('No packages yet')} detail={t('Group tests that are often ordered together, such as a liver or lipid profile.')} action={testsReady?t('Add package'):undefined} onAction={()=>setEditing('new')}/>
  :!shown.length?<section className="card"><NoMatch title={t('No packages found')} query={query.trim()} onClear={()=>setQuery('')}/></section>
  :<div className="catalog">{shown.map(p=><article className="panel testcard" key={p.id} style={p.active?undefined:{opacity:.72}}>
   <div className="catalog-icon"><Icon name="boxes"/></div>
   <span className="eyebrow">{t('Package')} · {t('{n} tests',{n:p.testIds.length})}</span>
   <h2>{p.name}{!p.active&&<span className="soft-chip" style={{marginLeft:10,verticalAlign:'middle'}}>{t('Inactive')}</span>}</h2>
   <ul className="package-tests">{p.testIds.map(id=><li key={id}>{nameOf(id)}</li>)}</ul>
   <div style={{display:'flex',gap:10,marginTop:16,flexWrap:'wrap'}}>
    {p.active&&<button type="button" className="secondary small" disabled={!testsReady} onClick={()=>onReport({packageId:p.id})}><Icon name="print" size={15}/>{t('Enter results')}</button>}
    <IconButton icon="edit" label={t('Edit {name}',{name:p.name})} disabled={!testsReady} onClick={()=>setEditing(p)}/>
    {p.active?<IconButton icon="ban" tone="danger" label={t('Deactivate {name}',{name:p.name})} disabled={busyId===p.id} onClick={()=>toggle(p)}/>:<IconButton icon="restore" tone="primary" label={t('Reactivate {name}',{name:p.name})} disabled={busyId===p.id} onClick={()=>toggle(p)}/>}
   </div>
   <div><span/>{priced(p)?<b>{money(p.price)}</b>:<QuickPrice path={'lab-packages/'+p.id} name={p.name} onSaved={saved}/>}</div>
  </article>)}</div>}
  {editing&&<PackageForm pack={editing==='new'?null:editing} catalog={catalog} onClose={()=>setEditing(null)} onSaved={saved}/>}
 </>;
}
