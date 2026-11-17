import React,{useEffect,useMemo,useState} from 'react';
import {IconButton,api,Icon,Dialog,Empty,PageHeader,Tabs,money,date,useCan} from './ui.jsx';
import {t,plural} from './i18n.js';

const FORMS=['Tablet','Capsule','Syrup','Suspension','Injection','Infusion','Cream','Ointment','Gel','Drops','Inhaler','Sachet','Suppository','Other'];
const ADJUST_REASONS=['Physical count','New stock received','Damaged or expired removed','Returned to supplier','Correction'];
const PAYMENT_METHODS=['Cash','Card','Bank transfer','Mobile wallet','Other'];
const label=m=>[m.name,m.strength,m.form].filter(Boolean).join(' · ');
const isLow=m=>m.active&&m.stock<=m.reorderLevel;

// --- CSV import -------------------------------------------------------------------------------
/** Minimal RFC 4180 CSV parser: quoted fields, escaped quotes, CRLF and a leading BOM. */
export function parseCsv(text){
 const rows=[];let row=[],field='',quoted=false;
 const src=text.replace(/^﻿/,'');
 for(let i=0;i<src.length;i++){
  const c=src[i];
  if(quoted){if(c==='"'){if(src[i+1]==='"'){field+='"';i++;}else quoted=false;}else field+=c;}
  else if(c==='"')quoted=true;
  else if(c===','){row.push(field);field='';}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&src[i+1]==='\n')i++;row.push(field);rows.push(row);row=[];field='';}
  else field+=c;
 }
 if(field!==''||row.length){row.push(field);rows.push(row);}
 return rows.filter(r=>r.some(x=>x.trim()!==''));
}
const HEADERS={name:['name','medicine','medicine name','product','item','item name','product name'],strength:['strength','dose','potency'],form:['form','dosage form','type'],price:['price','unit price','sale price','price (rs)','mrp','t.price','trade price'],discount:['discount','discount %','disc','disc %','dis%','dis %','percent','%'],stock:['stock','quantity','qty','opening stock'],reorderLevel:['reorder level','reorder_level','reorderlevel','minimum stock','min stock'],expiry:['expiry','expiry month','expiry date','exp'],check:['check','note','review']};
/** Maps CSV rows to medicine objects; returns the mapping problems separately. */
export function mapCsv(rows){
 if(rows.length<2)return {items:[],problems:[t('The file needs a header row and at least one medicine.')]};
 const header=rows[0].map(h=>h.trim().toLowerCase());
 const index=Object.fromEntries(Object.entries(HEADERS).map(([k,names])=>[k,header.findIndex(h=>names.includes(h))]));
 const missing=['name','form','price','stock'].filter(k=>index[k]<0);
 if(missing.length)return {items:[],problems:[t('Missing columns: {columns}. Expected columns: name, strength, form, price, discount, stock, reorder level, expiry.',{columns:missing.join(', ')})]};
 const num=v=>{const tx=String(v??'').replace(/,/g,'').replace(/%$/,'').trim();return tx===''?undefined:Number(tx);};
 const items=rows.slice(1).map(r=>{const get=k=>index[k]>=0?(r[index[k]]??'').trim():'';return {name:get('name'),strength:get('strength'),form:get('form'),price:num(get('price')),discount:num(get('discount')),stock:num(get('stock')),reorderLevel:num(get('reorderLevel')),expiry:get('expiry'),check:get('check')};});
 return {items,problems:[]};
}
// What is sent to the server for one preview row (the review note stays in the browser).
const toRow=({check,key,...m})=>Object.fromEntries(Object.entries(m).filter(([,v])=>v!==undefined&&v!==''&&!(typeof v==='number'&&Number.isNaN(v))));
const rowProblem=m=>!m.name||m.name.trim().length<2?'name':!m.form||m.form.trim().length<2?'form':!(m.price>0)?'price':m.discount!==undefined&&!(m.discount>=0&&m.discount<=100)?'discount':!(Number.isInteger(m.stock)&&m.stock>=0)?'stock':'';

/** Import with an editable preview: every row can be corrected or removed before anything is saved. */
function ImportDialog({onClose,onDone}){
 const [items,setItems]=useState(null),[problems,setProblems]=useState([]),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[result,setResult]=useState(null),[onlyCheck,setOnlyCheck]=useState(false),[existing,setExisting]=useState('add'),[dirty,setDirty]=useState(false);
 const read=async file=>{
  setResult(null);setProblems([]);setItems(null);
  if(!file)return;
  if(file.size>2_000_000){setProblems([t('The file is larger than 2 MB. Split it into smaller files.')]);return;}
  const {items:mapped,problems:p}=mapCsv(parseCsv(await file.text()));
  setItems(mapped.map((m,i)=>({...m,key:i+1})));setProblems(p);setOnlyCheck(mapped.some(m=>m.check));
 };
 const edit=(key,field,value)=>{setDirty(true);setItems(list=>list.map(m=>m.key!==key?m:{...m,[field]:['price','discount','stock'].includes(field)?(value===''?undefined:Number(value)):value}));};
 const remove=key=>{setDirty(true);setItems(list=>list.filter(m=>m.key!==key));};
 const toCheck=(items||[]).filter(m=>m.check||rowProblem(m));
 const shown=(items||[]).filter(m=>!onlyCheck||m.check||rowProblem(m));
 const run=async()=>{
  setBusy(true);const totals={created:0,updated:0,skipped:[],errors:[]};
  try{
   for(let start=0;start<items.length;start+=100){
    const batch=items.slice(start,start+100);
    const r=await api('medicines/import',{rows:batch.map(toRow),existing});
    totals.created+=r.created.length;totals.updated+=r.updated?.length||0;
    totals.skipped.push(...r.skipped.map(s=>({...s,row:batch[s.row-1].key})));
    totals.errors.push(...r.errors.map(e=>({...e,row:batch[e.row-1].key,name:batch[e.row-1].name})));
    setProgress(Math.min(items.length,start+100));
   }
   setResult(totals);onDone(totals.created+totals.updated);
  }catch(e){setProblems([e.message]);}
  finally{setBusy(false);}
 };
 return <Dialog title={t('Import medicines')} description={t('Upload your medicine list as a CSV file. In Excel use File → Save As → CSV.')} onClose={onClose} busy={busy} dirty={dirty&&!result} wide>
  <div className="form">
   {!items&&<div className="callout"><strong>{t('Columns:')}</strong> {t('name, strength, form, price, discount %, stock, reorder level, expiry (YYYY-MM). Name, form, price and stock are required. An optional “check” column marks rows to review.')}</div>}
   {!result&&<label>{t('CSV file')}<input type="file" accept=".csv,text/csv" onChange={e=>read(e.target.files?.[0])} disabled={busy}/></label>}
   {problems.map((p,i)=><div key={i} className="error" role="alert">{p}</div>)}
   {items&&!problems.length&&!result&&<>
    <div className="import-bar">
     <p className="muted">{plural(items.length,'{n} row found.','{n} rows found.')} {toCheck.length>0&&<strong className="warn-text">{plural(toCheck.length,'{n} row to check.','{n} rows to check.')}</strong>} {t('Correct any cell before importing.')}</p>
     <div className="segmented" role="group" aria-label={t('Rows shown')}><button type="button" aria-pressed={!onlyCheck} className={!onlyCheck?'active':''} onClick={()=>setOnlyCheck(false)}>{t('All rows')}</button><button type="button" aria-pressed={onlyCheck} className={onlyCheck?'active':''} onClick={()=>setOnlyCheck(true)}>{t('Rows to check')}<span className="count">{toCheck.length}</span></button></div>
    </div>
    <div className="tablewrap import-preview"><table className="table compact"><thead><tr><th>#</th><th>{t('Name')}</th><th>{t('Strength')}</th><th>{t('Form')}</th><th className="num">{t('Price')}</th><th className="num">{t('Disc %')}</th><th className="num">{t('Qty')}</th><th>{t('Check')}</th><th><span className="sr-only">{t('Remove')}</span></th></tr></thead>
     <tbody>{shown.map(m=>{const bad=rowProblem(m);return <tr key={m.key} className={m.check||bad?'row-check':''}>
      <td className="muted">{m.key}</td>
      <td><input aria-label={t('Name, row {n}',{n:m.key})} value={m.name} onChange={e=>edit(m.key,'name',e.target.value)} maxLength={120} className={bad==='name'?'invalid':''}/></td>
      <td><input aria-label={t('Strength, row {n}',{n:m.key})} value={m.strength} onChange={e=>edit(m.key,'strength',e.target.value)} maxLength={40} className="w-sm"/></td>
      <td><input aria-label={t('Form, row {n}',{n:m.key})} value={m.form} list="medicine-forms" onChange={e=>edit(m.key,'form',e.target.value)} maxLength={30} className={'w-sm '+(bad==='form'?'invalid':'')}/></td>
      <td className="num"><input aria-label={t('Price, row {n}',{n:m.key})} type="number" step="0.01" min="0.01" value={m.price??''} onChange={e=>edit(m.key,'price',e.target.value)} className={'w-num '+(bad==='price'?'invalid':'')}/></td>
      <td className="num"><input aria-label={t('Discount, row {n}',{n:m.key})} type="number" step="0.01" min="0" max="100" value={m.discount??''} onChange={e=>edit(m.key,'discount',e.target.value)} className={'w-xs '+(bad==='discount'?'invalid':'')}/></td>
      <td className="num"><input aria-label={t('Quantity, row {n}',{n:m.key})} type="number" step="1" min="0" value={m.stock??''} onChange={e=>edit(m.key,'stock',e.target.value)} className={'w-xs '+(bad==='stock'?'invalid':'')}/></td>
      <td className="check-note">{m.check?<span>{m.check}</span>:bad?<span>{t('Fix the highlighted cell')}</span>:<span className="muted">—</span>}{m.check&&<button type="button" className="link small-link" onClick={()=>{setDirty(true);setItems(list=>list.map(x=>x.key===m.key?{...x,check:''}:x));}}>{t('Mark checked')}</button>}</td>
      <td><button type="button" className="ghost icon" aria-label={t('Remove row {n}',{n:m.key})} onClick={()=>remove(m.key)}><Icon name="close" size={14}/></button></td>
     </tr>;})}</tbody></table>{!shown.length&&<p className="table-empty">{t('No rows left to check.')}</p>}</div>
    <datalist id="medicine-forms">{FORMS.map(f=><option key={f} value={f}/>)}</datalist>
    <fieldset className="role-picker"><legend>{t('Medicines already in stock (same name, strength and form)')}</legend>
     <label className={'role-option'+(existing==='add'?' chosen':'')}><input type="radio" name="existing" checked={existing==='add'} onChange={()=>setExisting('add')}/><span><strong>{t('Add the quantity and update price and discount')}</strong><small>{t('Recorded as new stock received.')}</small></span></label>
     <label className={'role-option'+(existing==='skip'?' chosen':'')}><input type="radio" name="existing" checked={existing==='skip'} onChange={()=>setExisting('skip')}/><span><strong>{t('Skip them')}</strong><small>{t('Only new medicines are added.')}</small></span></label>
    </fieldset>
   </>}
   {busy&&<p role="status" className="muted">{t('Importing… {n} of {total}',{n:progress,total:items.length})}</p>}
   {result&&<div className="result-box" role="status">
    <p>{t('{created} added · {updated} updated · {skipped} skipped · {errors} with errors',{created:result.created,updated:result.updated,skipped:result.skipped.length,errors:result.errors.length})}</p>
    {result.errors.length>0&&<ul className="error-list">{result.errors.slice(0,20).map(e=><li key={e.row}>{t('File row {n}',{n:e.row})} ({e.name}): {e.error}</li>)}{result.errors.length>20&&<li>{t('…and {n} more.',{n:result.errors.length-20})}</li>}</ul>}
   </div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{result?t('Close'):t('Cancel')}</button>{!result&&<button type="button" className="primary" disabled={busy||!items?.length||problems.length>0||toCheck.some(m=>rowProblem(m))} onClick={run}><Icon name="upload" size={16}/>{items?.length?plural(items.length,'Import {n} medicine','Import {n} medicines'):t('Import medicines')}</button>}</div>
  </div>
 </Dialog>;
}

// --- Stock ------------------------------------------------------------------------------------
function MedicineForm({medicine,onClose,onSaved}){
 const editing=!!medicine,[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const submit=async e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.currentTarget));
  const body={name:f.name,strength:f.strength,form:f.form,price:Number(f.price),discount:f.discount===''?0:Number(f.discount),reorderLevel:f.reorderLevel===''?0:Number(f.reorderLevel),expiry:f.expiry};
  if(!editing)body.stock=Number(f.stock);
  setBusy(true);setError('');
  try{onSaved(editing?await api('medicines/'+medicine.id,body,'PATCH'):await api('medicines',body),editing?t('Medicine updated.'):t('Medicine added to stock.'));}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?t('Edit medicine'):t('Add medicine')} onClose={onClose} dirty={dirty} busy={busy}>
  <form className="form" onChange={()=>setDirty(true)} onSubmit={submit}>
   <label>{t('Medicine name')}<input name="name" defaultValue={medicine?.name} required minLength={2} maxLength={120} autoFocus autoComplete="off"/></label>
   <div className="form-row">
    <label>{t('Strength')} <span className="optional">{t('Optional')}</span><input name="strength" defaultValue={medicine?.strength} maxLength={40} placeholder={t('e.g. 500 mg')}/></label>
    <label>{t('Form')}<input name="form" list="medicine-forms" defaultValue={medicine?.form} required minLength={2} maxLength={30}/></label>
   </div>
   <datalist id="medicine-forms">{FORMS.map(f=><option key={f} value={f}/>)}</datalist>
   <div className="form-row">
    <label>{t('Price per unit (Rs.)')}<input name="price" type="number" step="0.01" min="0.01" max="1000000" defaultValue={medicine?.price} required/></label>
    <label>{t('Discount %')} <span className="optional">{t('Optional')}</span><input name="discount" type="number" step="0.01" min="0" max="100" defaultValue={medicine?.discount||''} placeholder="0"/></label>
   </div>
   {!editing&&<label>{t('Opening stock')}<input name="stock" type="number" step="1" min="0" defaultValue="0" required/></label>}
   <p className="hint">{t('The discount is applied by default when this medicine is sold; it can be changed on each sale.')}</p>
   <div className="form-row">
    <label>{t('Reorder level')} <span className="optional">{t('Optional')}</span><input name="reorderLevel" type="number" step="1" min="0" defaultValue={medicine?.reorderLevel??''}/></label>
    <label>{t('Expiry month')} <span className="optional">{t('Optional')}</span><input name="expiry" type="month" defaultValue={medicine?.expiry}/></label>
   </div>
   {editing&&<p className="hint">{t('Change the quantity with “Set quantity” so each change is recorded with a reason.')}</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy}>{busy?t('Saving…'):editing?t('Save changes'):t('Add medicine')}</button></div>
  </form>
 </Dialog>;
}

function QuantityDialog({medicine,onClose,onSaved}){
 const [quantity,setQuantity]=useState(String(medicine.stock)),[reason,setReason]=useState(ADJUST_REASONS[0]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const n=Number(quantity),diff=Number.isInteger(n)?n-medicine.stock:0;
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  try{onSaved(await api(`medicines/${medicine.id}/stock`,{quantity:n,reason,expectedRev:medicine.rev||0},'PUT'),t('Quantity of {name} set to {n}.',{name:medicine.name,n}));}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={t('Set quantity')} description={label(medicine)} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <div className="form-row">
    <label>{t('Current')}<input value={medicine.stock} readOnly tabIndex={-1}/></label>
    <label>{t('New quantity')}<input type="number" min="0" step="1" required autoFocus value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
   </div>
   <label>{t('Reason')}<select value={reason} onChange={e=>setReason(e.target.value)}>{ADJUST_REASONS.map(r=><option key={r} value={r}>{t(r)}</option>)}</select></label>
   {Number.isInteger(n)&&diff!==0&&<p className="hint">{diff>0?plural(diff,'Adds {n} unit.','Adds {n} units.'):plural(-diff,'Removes {n} unit.','Removes {n} units.')}</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||!Number.isInteger(n)||n<0||diff===0}>{busy?t('Saving…'):t('Save quantity')}</button></div>
  </form>
 </Dialog>;
}

function MovementsDialog({medicine,onClose}){
 const [moves,setMoves]=useState(null),[error,setError]=useState('');
 useEffect(()=>{api(`medicines/${medicine.id}/movements`).then(setMoves).catch(e=>setError(e.message));},[medicine.id]);
 return <Dialog title={t('Stock history')} description={label(medicine)} onClose={onClose} wide>
  {error&&<div className="error" role="alert">{error}</div>}
  {!moves?<p className="muted" role="status">{t('Loading…')}</p>:<div className="tablewrap"><table className="table compact"><thead><tr><th>{t('When')}</th><th>{t('Type')}</th><th className="num">{t('Change')}</th><th className="num">{t('After')}</th><th>{t('Reason')}</th><th>{t('By')}</th></tr></thead>
   <tbody>{[...moves].reverse().map(m=><tr key={m.id}><td className="nowrap">{date(m.at)}</td><td>{m.type}</td><td className={'num '+(m.change<0?'neg':'pos')}>{m.change>0?'+':''}{m.change}</td><td className="num">{m.to}</td><td>{m.reason}</td><td className="muted">{m.actor}</td></tr>)}</tbody></table></div>}
 </Dialog>;
}

function StockTab({medicines,onSaved,onImported,startImport,onImportClosed}){
 const manage=useCan()('medicines.manage');
 const [query,setQuery]=useState(''),[filter,setFilter]=useState('all'),[editing,setEditing]=useState(null),[setting,setSetting]=useState(null),[history,setHistory]=useState(null),[importing,setImporting]=useState(!!startImport),[busyId,setBusyId]=useState(''),[error,setError]=useState('');
 const q=query.trim().toLowerCase();
 const shown=medicines.filter(m=>(filter==='all'?m.active:filter==='low'?isLow(m):!m.active)&&label(m).toLowerCase().includes(q));
 const low=medicines.filter(isLow).length;
 // Starter list from CareAxis: offered while this workspace is missing some of its medicines.
 const [starter,setStarter]=useState(null),[loadingStarter,setLoadingStarter]=useState(false);
 useEffect(()=>{if(manage)api('medicines/starter').then(setStarter).catch(()=>{});},[manage,medicines.length]);
 const loadStarter=async()=>{setLoadingStarter(true);setError('');try{const r=await api('medicines/starter/load',{});onImported(r.added);}catch(e){setError(e.message);}finally{setLoadingStarter(false);}};
 const toggle=async m=>{setBusyId(m.id);setError('');try{onSaved(await api('medicines/'+m.id,{active:!m.active},'PATCH'),m.active?t('{name} hidden from sales.',{name:m.name}):t('{name} available again.',{name:m.name}));}catch(e){setError(e.message);}finally{setBusyId('');}};
 return <>
  {manage&&<div className="page-subactions"><button className="secondary" onClick={()=>setImporting(true)}><Icon name="upload" size={16}/>{t('Import CSV')}</button><button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>{t('Add medicine')}</button></div>}
  {error&&<div className="error" role="alert">{error}</div>}
  {manage&&starter?.missing>0&&<div className="callout starter-callout"><span><strong>{t('Starter medicine list available')}</strong> {t('{n} medicines with prices and discounts are ready to add. They start with stock 0; medicines you already have are not changed.',{n:starter.missing})}</span><button className="primary small" disabled={loadingStarter} onClick={loadStarter}>{loadingStarter?t('Adding…'):t('Add {n} medicines',{n:starter.missing})}</button></div>}
  <section className="card">
   <div className="toolbar">
    <div className="search"><Icon name="search" size={16}/><input aria-label={t('Search medicines')} placeholder={t('Search by name, strength or form')} value={query} onChange={e=>setQuery(e.target.value)}/></div>
    <div className="segmented" role="group" aria-label={t('Filter medicines')}>{[['all',t('In use')],['low',t('Low stock ({n})',{n:low})],['inactive',t('Inactive')]].map(([k,tx])=><button key={k} aria-pressed={filter===k} className={filter===k?'active':''} onClick={()=>setFilter(k)}>{tx}</button>)}</div>
   </div>
   {!medicines.length?<Empty icon="pill" title={t('No medicines yet')} detail={manage?t('Import your pharmacy’s medicine list from a CSV file, or add medicines one by one.'):t('The pharmacist adds medicines to stock.')} action={manage?t('Import CSV'):undefined} onAction={()=>setImporting(true)}/>
   :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Medicine')}</th><th>{t('Form')}</th><th className="num">{t('Price')}</th><th className="num">{t('Disc %')}</th><th className="num">{t('In stock')}</th><th className="num">{t('Reorder at')}</th><th>{t('Expiry')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
    <tbody>{shown.map(m=><tr key={m.id} className={m.active?'':'inactive'}>
     <td><strong>{m.name}</strong>{m.strength&&<span className="sub">{m.strength}</span>}</td>
     <td>{t(m.form)}</td><td className="num">{money(m.price)}</td><td className="num">{m.discount?`${m.discount}%`:<span className="muted">—</span>}</td>
     <td className="num"><span className={isLow(m)?'stock-low':''}>{m.stock}</span>{isLow(m)&&<span className="badge badge-warning" style={{marginLeft:8}}>{t('Low')}</span>}</td>
     <td className="num muted">{m.reorderLevel||'—'}</td><td className="nowrap">{m.expiry||<span className="muted">—</span>}</td>
     <td className="row-actions">{manage&&<><IconButton icon="boxes" tone="primary" label={t('Set quantity of {name}',{name:m.name})} onClick={()=>setSetting(m)}/><IconButton icon="edit" label={t('Edit {name}',{name:m.name})} onClick={()=>setEditing(m)}/></>}<IconButton icon="clock" label={t('Stock history of {name}',{name:m.name})} onClick={()=>setHistory(m)}/>{manage&&(m.active?<IconButton icon="ban" tone="danger" label={t('Deactivate {name}',{name:m.name})} disabled={busyId===m.id} onClick={()=>toggle(m)}/>:<IconButton icon="restore" tone="primary" label={t('Reactivate {name}',{name:m.name})} disabled={busyId===m.id} onClick={()=>toggle(m)}/>)}</td>
    </tr>)}</tbody></table>{!shown.length&&<p className="table-empty">{t('No medicines in this view.')}</p>}</div>}
  </section>
  {editing&&<MedicineForm medicine={editing==='new'?null:editing} onClose={()=>setEditing(null)} onSaved={(m,msg)=>{setEditing(null);onSaved(m,msg);}}/>}
  {setting&&<QuantityDialog medicine={setting} onClose={()=>setSetting(null)} onSaved={(m,msg)=>{setSetting(null);onSaved(m,msg);}}/>}
  {history&&<MovementsDialog medicine={history} onClose={()=>setHistory(null)}/>}
  {importing&&manage&&<ImportDialog onClose={()=>{setImporting(false);onImportClosed?.();}} onDone={onImported}/>}
 </>;
}

// --- Sales ------------------------------------------------------------------------------------
function SellTab({medicines,patients,onSold,presetPatient,suggestion,onSuggestionDone}){
 const available=medicines.filter(m=>m.active&&m.stock>0);
 const blank=()=>({key:Math.random(),medicineId:'',quantity:'1',discount:''});
 // From a doctor's suggestion: medicines that are in stock start as sale lines with the suggested quantity.
 const fromSuggestion=()=>{const ls=(suggestion?.medicines||[]).filter(m=>m.medicineId&&available.some(a=>a.id===m.medicineId)).map(m=>({key:Math.random(),medicineId:m.medicineId,quantity:String(m.quantity||1),discount:String(available.find(a=>a.id===m.medicineId)?.discount||0)}));return ls.length?ls:[blank()];};
 const [patientId,setPatientId]=useState(suggestion?.patientId||presetPatient||''),[lines,setLines]=useState(fromSuggestion),[method,setMethod]=useState('Cash'),[paid,setPaid]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState(null);
 // Each line's discount starts at the medicine's default and can be changed. Amounts in paisa.
 const priced=lines.map(l=>{const m=medicines.find(x=>x.id===l.medicineId);const q=Number(l.quantity),d=l.discount===''?0:Number(l.discount);const okD=d>=0&&d<=100;return {...l,m,q,d,okD,line:m&&Number.isInteger(q)&&q>0&&okD?Math.round(Math.round(m.price*100)*q*(100-d)/100):0};});
 const totalPaisa=priced.reduce((s,l)=>s+l.line,0),total=totalPaisa/100;
 useEffect(()=>{setPaid(total?String(total):'');},[total]);
 const update=(key,changes)=>setLines(ls=>ls.map(l=>l.key===key?{...l,...changes}:l));
 const problems=priced.filter(l=>l.m&&(!(Number.isInteger(l.q)&&l.q>0)||l.q>l.m.stock||!l.okD));
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  try{
   const items=priced.filter(l=>l.m).map(l=>({medicineId:l.m.id,quantity:l.q,discount:l.d}));
   const sale=await api('pharmacy/sales',{patientId:patientId||null,items,...(suggestion?{suggestionId:suggestion.id}:{})});
   if(suggestion)onSuggestionDone?.();
   const amount=Number(paid);let payment=null;
   setReceipt({sale,payment:null});setLines([blank()]);setPatientId('');
   if(amount>0){
    // The sale is already saved; a failed payment is reported separately and can be recorded in Accounting.
    try{payment=await api('payments',{sourceType:'sale',sourceId:sale.id,amount,method});setReceipt({sale,payment});}
    catch(err){setError(t('Sale {number} was recorded, but the payment was not: {error} Record it from Accounting → Amounts due.',{number:sale.number,error:err.message}));}
   }
   onSold(payment?t('Sale {number} recorded · {amount} received.',{number:sale.number,amount:money(payment.amount)}):t('Sale {number} recorded.',{number:sale.number}));
  }catch(err){setError(err.message);}finally{setBusy(false);}
 };
 if(!medicines.length)return <section className="card"><Empty icon="pill" title={t('No medicines in stock')} detail={t('Add or import medicines on the Stock tab before selling.')}/></section>;
 return <div className="grid-2-1">
  <form className="card form pad" onSubmit={submit}>
   <h2 className="card-title">{t('New sale')}</h2>
   {suggestion&&<div className="callout suggestion-callout"><strong>{t('From the suggestion by {name}',{name:suggestion.createdByName})}</strong><ul className="plain">{suggestion.medicines.map(m=><li key={m.id}>{[m.name,m.strength].filter(Boolean).join(' ')}{m.quantity?` · ${t('Qty {n}',{n:m.quantity})}`:''}{m.instructions&&<span className="sub">{m.instructions}</span>}{(!m.medicineId||!available.some(a=>a.id===m.medicineId))&&<span className="badge badge-warning">{m.medicineId?t('Out of stock'):t('Not in stock list')}</span>}</li>)}</ul>{suggestion.note&&<p>{suggestion.note}</p>}</div>}
   <label>{t('Patient')} <span className="optional">{t('Optional — leave empty for a walk-in sale')}</span>
    <select value={patientId} disabled={!!suggestion} onChange={e=>setPatientId(e.target.value)}><option value="">{t('Walk-in customer')}</option>{patients.map(p=><option key={p.id} value={p.id}>{p.name} · {p.mrn}</option>)}</select></label>
   <div className="tablewrap"><table className="table compact sale-lines"><thead><tr><th>{t('Medicine')}</th><th className="num">{t('Qty')}</th><th className="num">{t('Disc %')}</th><th className="num">{t('Amount')}</th><th><span className="sr-only">{t('Remove')}</span></th></tr></thead>
    <tbody>{priced.map((l,i)=><tr key={l.key}>
     <td><select aria-label={t('Medicine {n}',{n:i+1})} value={l.medicineId} required onChange={e=>{const m=medicines.find(x=>x.id===e.target.value);update(l.key,{medicineId:e.target.value,discount:m?.discount?String(m.discount):''});}}><option value="" disabled>{t('Choose medicine')}</option>{available.filter(m=>m.id===l.medicineId||!lines.some(x=>x.medicineId===m.id)).map(m=><option key={m.id} value={m.id}>{label(m)} — {money(m.price)} ({t('{n} left',{n:m.stock})})</option>)}</select>
      {l.m&&l.q>l.m.stock&&<span className="field-error">{t('Only {n} in stock',{n:l.m.stock})}</span>}</td>
     <td className="num"><input aria-label={t('Quantity {n}',{n:i+1})} className="qty" type="number" min="1" step="1" required value={l.quantity} onChange={e=>update(l.key,{quantity:e.target.value})}/></td>
     <td className="num"><input aria-label={t('Discount {n}',{n:i+1})} className="qty" type="number" min="0" max="100" step="0.01" placeholder="0" value={l.discount} onChange={e=>update(l.key,{discount:e.target.value})}/></td>
     <td className="num">{money(l.line/100)}</td>
     <td>{lines.length>1&&<button type="button" className="ghost" aria-label={t('Remove line {n}',{n:i+1})} onClick={()=>setLines(ls=>ls.filter(x=>x.key!==l.key))}><Icon name="close" size={14}/></button>}</td>
    </tr>)}</tbody></table></div>
   <button type="button" className="secondary small" disabled={lines.length>=50||lines.length>=available.length} onClick={()=>setLines(ls=>[...ls,blank()])}><Icon name="plus" size={14}/>{t('Add medicine')}</button>
   <div className="sale-total"><span>{t('Total')}</span><strong>{money(total)}</strong></div>
   <div className="form-row">
    <label>{t('Amount received now (Rs.)')}<input type="number" min="0" step="0.01" max={total||undefined} value={paid} onChange={e=>setPaid(e.target.value)}/></label>
    <label>{t('Payment method')}<select value={method} onChange={e=>setMethod(e.target.value)}>{PAYMENT_METHODS.map(m=><option key={m} value={m}>{t(m)}</option>)}</select></label>
   </div>
   {Number(paid)<total&&total>0&&<p className="hint">{t('{amount} will show as due in Accounting.',{amount:money(total-Number(paid||0))})}</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button className="primary" disabled={busy||!total||problems.length>0||Number(paid)>total}>{busy?t('Saving…'):t('Complete sale')}</button></div>
  </form>
  <aside className="card pad" aria-live="polite">
   <h2 className="card-title">{t('Last sale')}</h2>
   {!receipt?<p className="muted">{t('The receipt summary appears here after a sale.')}</p>:<div className="receipt">
    <p><strong>{receipt.sale.number}</strong> · {date(receipt.sale.createdAt)}</p>
    <p className="muted">{receipt.sale.patientName||t('Walk-in customer')}</p>
    <ul>{receipt.sale.items.map(i=><li key={i.medicineId}><span>{i.quantity} × {i.name}{i.strength?' '+i.strength:''}{i.discount?` (−${i.discount}%)`:''}</span><span>{money(i.lineTotal)}</span></li>)}</ul>
    <p className="receipt-total"><span>{t('Total')}</span><strong>{money(receipt.sale.total)}</strong></p>
    <p className="muted">{receipt.payment?t('{amount} received by {method}',{amount:money(receipt.payment.amount),method:t(receipt.payment.method)}):t('No payment recorded yet')}</p>
   </div>}
  </aside>
 </div>;
}

function SalesTab({refreshKey}){
 const [sales,setSales]=useState(null),[error,setError]=useState('');
 useEffect(()=>{api('pharmacy/sales').then(setSales).catch(e=>setError(e.message));},[refreshKey]);
 return <section className="card">
  {error&&<div className="error" role="alert">{error}</div>}
  {!sales?<p className="muted pad" role="status">{t('Loading sales…')}</p>:!sales.length?<Empty icon="cart" title={t('No sales yet')} detail={t('Completed sales appear here.')}/>
  :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Sale')}</th><th>{t('Date')}</th><th>{t('Customer')}</th><th>{t('Items')}</th><th className="num">{t('Total')}</th><th>{t('By')}</th></tr></thead>
   <tbody>{sales.map(s=><tr key={s.id}><td><strong className="mono">{s.number}</strong></td><td className="nowrap">{date(s.createdAt)}</td><td>{s.patientName||<span className="muted">{t('Walk-in')}</span>}</td><td>{s.items.map(i=>`${i.quantity} × ${i.name}`).join(', ')}</td><td className="num">{money(s.total)}</td><td className="muted">{s.actor}</td></tr>)}</tbody></table></div>}
 </section>;
}

export default function PharmacyPage({medicines,patients,onMedicineSaved,onReload,notify,tab:routeTab='stock',onTab,presetPatient,suggestion,onSuggestionDone}){
 const can=useCan(),[salesKey,setSalesKey]=useState(0);
 const tabs=[can('medicines.view')&&['stock','Stock'],can('sales.create')&&['sell','Sell'],can('sales.view')&&['sales','Sales history']].filter(Boolean);
 const wanted=routeTab==='import'?'stock':routeTab,tab=tabs.some(([k])=>k===wanted)?wanted:tabs[0]?.[0],setTab=onTab;
 const low=useMemo(()=>medicines.filter(isLow).length,[medicines]);
 return <>
  <PageHeader title={t('Pharmacy')} description={t('{n} medicines in use',{n:medicines.filter(m=>m.active).length})+(low?' · '+t('{n} at or below reorder level',{n:low}):'')}/>
  <Tabs label={t('Pharmacy sections')} value={tab} onChange={setTab} tabs={tabs.map(([k,l])=>[k,t(l)])}/>
  {tab==='stock'&&<StockTab key={routeTab} startImport={routeTab==='import'} onImportClosed={()=>onTab('stock')} medicines={medicines} onSaved={onMedicineSaved} onImported={n=>{onReload();if(n)notify(plural(n,'{n} medicine imported.','{n} medicines imported.'));}}/>}
  {tab==='sell'&&<SellTab key={suggestion?.id||presetPatient||'sell'} presetPatient={presetPatient} suggestion={suggestion} onSuggestionDone={onSuggestionDone} medicines={medicines} patients={patients} onSold={msg=>{onReload();setSalesKey(k=>k+1);notify(msg);}}/>}
  {tab==='sales'&&<SalesTab refreshKey={salesKey}/>}
 </>;
}
