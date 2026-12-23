import React,{useEffect,useMemo,useState} from 'react';
import {IconButton,api,Icon,Dialog,Empty,PageHeader,Tabs,TabPanel,money,date,useCan} from './ui.jsx';
import {activeBranch,branches,inAllBranches,printBranch} from './branch.js';
import {BranchTag} from './branches.jsx';
import {t,plural} from './i18n.js';
import {useLoad} from './resources.js';
import {LoadGate,SearchField,NoMatch,useDraft,useFormDraft,useResume,DraftNote,DraftStatus} from './states.jsx';
import {printReceipt,printCheckout} from './receipt.js';
import {isDentist} from './doctorCategories.jsx';
import {teethFrom} from './DentalChart.jsx';

const FORMS=['Tablet','Capsule','Syrup','Suspension','Injection','Infusion','Cream','Ointment','Gel','Drops','Inhaler','Sachet','Suppository','Other'];
const ADJUST_REASONS=['Physical count','New stock received','Damaged or expired removed','Returned to supplier','Correction'];
const PAYMENT_METHODS=['Cash','Card','Bank transfer','Mobile wallet','Other'];
const label=m=>[m.name,m.strength,m.form].filter(Boolean).join(' · ');
const isLow=m=>m.low??(m.active&&m.stock<=m.reorderLevel);
/** Price charged at the counter: own sell price, or retail price + markup % (same rule as the server). */
export const sellOf=(m,markup)=>m.sellPrice??Math.round(m.price*(100+(markup||0)))/100;
// Scanners type the code then Enter; inside forms Enter must not submit, so it moves to the next field.
const nextOnEnter=e=>{if(e.key==='Enter'){e.preventDefault();const f=e.currentTarget.form;const els=[...f.elements].filter(x=>!x.disabled&&x.type!=='hidden');els[els.indexOf(e.currentTarget)+1]?.focus();}};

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
const HEADERS={sellPrice:['sell price','selling price','sale price (sell)','sp'],barcode:['barcode','bar code','ean','upc','code'],name:['name','medicine','medicine name','product','item','item name','product name'],strength:['strength','dose','potency'],form:['form','dosage form','type'],price:['price','unit price','sale price','price (rs)','mrp','t.price','trade price'],discount:['discount','discount %','disc','disc %','dis%','dis %','percent','%'],stock:['stock','quantity','qty','opening stock'],reorderLevel:['reorder level','reorder_level','reorderlevel','minimum stock','min stock'],expiry:['expiry','expiry month','expiry date','exp'],check:['check','note','review']};
/** Maps CSV rows to medicine objects; returns the mapping problems separately. */
export function mapCsv(rows){
 if(rows.length<2)return {items:[],problems:[t('The file needs a header row and at least one medicine.')]};
 const header=rows[0].map(h=>h.trim().toLowerCase());
 const index=Object.fromEntries(Object.entries(HEADERS).map(([k,names])=>[k,header.findIndex(h=>names.includes(h))]));
 const missing=['name','form','price','stock'].filter(k=>index[k]<0);
 if(missing.length)return {items:[],problems:[t('Missing columns: {columns}. Expected columns: name, strength, form, price, discount, stock, reorder level, expiry.',{columns:missing.join(', ')})]};
 const num=v=>{const tx=String(v??'').replace(/,/g,'').replace(/%$/,'').trim();return tx===''?undefined:Number(tx);};
 const items=rows.slice(1).map(r=>{const get=k=>index[k]>=0?(r[index[k]]??'').trim():'';return {name:get('name'),strength:get('strength'),form:get('form'),price:num(get('price')),sellPrice:num(get('sellPrice')),barcode:get('barcode'),discount:num(get('discount')),stock:num(get('stock')),reorderLevel:num(get('reorderLevel')),expiry:get('expiry'),check:get('check')};});
 return {items,problems:[]};
}
// What is sent to the server for one preview row (the review note stays in the browser).
const toRow=({check,key,...m})=>Object.fromEntries(Object.entries(m).filter(([,v])=>v!==undefined&&v!==''&&!(typeof v==='number'&&Number.isNaN(v))));
const rowProblem=m=>!m.name||m.name.trim().length<2?'name':!m.form||m.form.trim().length<2?'form':!(m.price>0)?'price':m.discount!==undefined&&!(m.discount>=0&&m.discount<=100)?'discount':!(Number.isInteger(m.stock)&&m.stock>=0)?'stock':'';

/** Import with an editable preview: every row can be corrected or removed before anything is saved. */
function ImportDialog({onClose,onDone}){
 const [items,setItems]=useState(null),[problems,setProblems]=useState([]),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[result,setResult]=useState(null),[onlyCheck,setOnlyCheck]=useState(false),[existing,setExisting]=useState('add'),[dirty,setDirty]=useState(false);
 // Totals of batches already saved, and whether the last batch's answer was lost: then its rows must be sent again unchanged.
 const [done,setDone]=useState(null),[waiting,setWaiting]=useState(false);
 const read=async file=>{
  setResult(null);setProblems([]);setItems(null);setDone(null);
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
  setBusy(true);setProblems([]);let totals=done||{created:0,updated:0,skipped:[],errors:[]},left=items;
  try{
   while(left.length){
    const batch=left.slice(0,100);
    const r=await api('medicines/import',{rows:batch.map(toRow),existing});
    totals={created:totals.created+r.created.length,updated:totals.updated+(r.updated?.length||0),
     skipped:[...totals.skipped,...r.skipped.map(s=>({...s,row:batch[s.row-1].key}))],
     errors:[...totals.errors,...r.errors.map(e=>({...e,row:batch[e.row-1].key,name:batch[e.row-1].name}))]};
    // Saved rows leave the list at once, so trying again after an interruption never adds them twice.
    left=left.slice(100);setItems(left);setDone(totals);setWaiting(false);setProgress(p=>p+batch.length);
   }
   setResult(totals);onDone(totals.created+totals.updated);
  }catch(e){setProblems([e.message]);setWaiting(!!e.unconfirmed);if(totals.created+totals.updated)onDone(0);}
  finally{setBusy(false);}
 };
 return <Dialog title={t('Import medicines')} description={t('Upload your medicine list as a CSV file. In Excel use File → Save As → CSV.')} onClose={onClose} busy={busy} dirty={dirty&&!result} wide>
  <div className="form">
   {!items&&<div className="callout"><strong>{t('Columns:')}</strong> {t('name, strength, form, price, discount %, stock, reorder level, expiry (YYYY-MM). Name, form, price and stock are required. An optional “check” column marks rows to review.')}</div>}
   {!result&&<label>{t('CSV file')}<input type="file" accept=".csv,text/csv" onChange={e=>read(e.target.files?.[0])} disabled={busy||waiting}/></label>}
   {problems.map((p,i)=><div key={i} className="error" role="alert">{p}</div>)}
   {done&&!result&&!busy&&<div className="callout warn" role="status">{t('{n} medicines from this file are already saved. Only the rows below are still to be imported.',{n:done.created+done.updated})}</div>}
   {items&&(done||waiting||!problems.length)&&!result&&<fieldset className="plain-fieldset" disabled={busy||waiting}>
    <div className="import-bar">
     <p className="muted">{plural(items.length,'{n} row found.','{n} rows found.')} {toCheck.length>0&&<strong className="warn-text">{plural(toCheck.length,'{n} row to check.','{n} rows to check.')}</strong>} {t('Correct any cell before importing.')}</p>
     <div className="segmented scroll" role="group" aria-label={t('Rows shown')}><button type="button" aria-pressed={!onlyCheck} className={!onlyCheck?'active':''} onClick={()=>setOnlyCheck(false)}>{t('All rows')}</button><button type="button" aria-pressed={onlyCheck} className={onlyCheck?'active':''} onClick={()=>setOnlyCheck(true)}>{t('Rows to check')}<span className="count">{toCheck.length}</span></button></div>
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
   </fieldset>}
   {busy&&<p role="status" className="muted">{t('Importing… {n} of {total}',{n:progress,total:progress+items.length})}</p>}
   {result&&<div className="result-box" role="status">
    <p>{t('{created} added · {updated} updated · {skipped} skipped · {errors} with errors',{created:result.created,updated:result.updated,skipped:result.skipped.length,errors:result.errors.length})}</p>
    {result.errors.length>0&&<ul className="error-list">{result.errors.slice(0,20).map(e=><li key={e.row}>{t('File row {n}',{n:e.row})} ({e.name}): {e.error}</li>)}{result.errors.length>20&&<li>{t('…and {n} more.',{n:result.errors.length-20})}</li>}</ul>}
   </div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{result?t('Close'):t('Cancel')}</button>{!result&&<button type="button" className="primary" disabled={busy||!items?.length||(problems.length>0&&!done&&!waiting)||toCheck.some(m=>rowProblem(m))} onClick={run}><Icon name="upload" size={16}/>{items?.length?plural(items.length,'Import {n} medicine','Import {n} medicines'):t('Import medicines')}</button>}</div>
  </div>
 </Dialog>;
}

// --- Stock ------------------------------------------------------------------------------------
function MedicineForm({medicine,markup,onClose,onSaved}){
 const editing=!!medicine,[busy,setBusy]=useState(false),[error,setError]=useState('');
 const form=useFormDraft(editing?`medicine:edit:${medicine.id}:${medicine.rev||0}`:'medicine:new'),{draft}=form,src=form.saved||medicine;
 const [retail,setRetail]=useState(medicine?.price??'');
 useEffect(()=>{if(form.key)setRetail(src?.price??'');},[form.key]);
 const close=()=>{draft.done();onClose();};
 const submit=async e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.currentTarget));
  const body={name:f.name,strength:f.strength,form:f.form,price:Number(f.price),sellPrice:f.sellPrice===''?null:Number(f.sellPrice),barcode:f.barcode.trim(),discount:f.discount===''?0:Number(f.discount),reorderLevel:f.reorderLevel===''?0:Number(f.reorderLevel),expiry:f.expiry};
  if(!editing)body.stock=Number(f.stock);
  setBusy(true);setError('');
  try{const m=editing?await api('medicines/'+medicine.id,body,'PATCH'):await api('medicines',body);draft.done();onSaved(m,editing?t('Medicine updated.'):t('Medicine added to stock.'));}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?t('Edit medicine'):t('Add medicine')} onClose={close} dirty={form.dirty} busy={busy}>
  <form key={form.key} className="form" onChange={form.capture} onSubmit={submit}>
   <DraftNote draft={draft} onDiscard={form.discard}/>
   <label>{t('Medicine name')}<input name="name" defaultValue={src?.name} required minLength={2} maxLength={120} autoFocus autoComplete="off"/></label>
   <div className="form-row">
    <label>{t('Strength')} <span className="optional">{t('Optional')}</span><input name="strength" defaultValue={src?.strength} maxLength={40} placeholder={t('e.g. 500 mg')}/></label>
    <label>{t('Form')}<input name="form" list="medicine-forms" defaultValue={src?.form} required minLength={2} maxLength={30}/></label>
   </div>
   <datalist id="medicine-forms">{FORMS.map(f=><option key={f} value={f}/>)}</datalist>
   <div className="form-row">
    <label>{t('Retail price (Rs.)')}<input name="price" type="number" step="0.01" min="0.01" max="1000000" value={retail} onChange={e=>setRetail(e.target.value)} required/></label>
    <label>{t('Sell price (Rs.)')} <span className="optional">{t('Optional')}</span><input name="sellPrice" type="number" step="0.01" min="0.01" max="1000000" defaultValue={src?.sellPrice??''} placeholder={Number(retail)>0?String(sellOf({price:Number(retail)},markup)):''}/><small className="hint">{t('Empty = retail price + {n}% markup',{n:markup})}</small></label>
   </div>
   <div className="form-row">
    <label>{t('Barcode')} <span className="optional">{t('Optional')}</span><input name="barcode" maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9.\-]{2,63}" defaultValue={src?.barcode} onKeyDown={nextOnEnter} placeholder={t('Scan or type')} autoComplete="off"/></label>
    <label>{t('Discount %')} <span className="optional">{t('Optional')}</span><input name="discount" type="number" step="0.01" min="0" max="100" defaultValue={src?.discount||''} placeholder="0"/></label>
   </div>
   {!editing&&<label>{t('Opening stock')}<input name="stock" type="number" step="1" min="0" defaultValue={src?.stock??'0'} required/></label>}
   <p className="hint">{t('The discount is applied by default when this medicine is sold; it can be changed on each sale.')}</p>
   <div className="form-row">
    <label>{t('Reorder level')} <span className="optional">{t('Optional')}</span><input name="reorderLevel" type="number" step="1" min="0" defaultValue={src?.reorderLevel??''}/></label>
    <label>{t('Expiry month')} <span className="optional">{t('Optional')}</span><input name="expiry" type="month" defaultValue={src?.expiry}/></label>
   </div>
   {editing&&<p className="hint">{t('Change the quantity with “Set quantity” so each change is recorded with a reason.')}</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><DraftStatus draft={draft}/><button type="button" className="secondary" onClick={close} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy}>{busy?t('Saving…'):editing?t('Save changes'):t('Add medicine')}</button></div>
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

/** Sends stock from the open branch to another one; both keep a record. */
function TransferDialog({medicine,onClose,onSaved}){
 const others=branches().filter(b=>b.id!==activeBranch());
 const [toBranchId,setTo]=useState(others.length===1?others[0].id:''),[quantity,setQuantity]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const n=Number(quantity),ok=quantity!==''&&Number.isInteger(n)&&n>0&&n<=medicine.stock;
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  try{onSaved(await api(`medicines/${medicine.id}/transfer`,{toBranchId,quantity:n,note}),t('{n} of {name} sent to {branch}.',{n,name:medicine.name,branch:others.find(b=>b.id===toBranchId)?.name}));}
  catch(err){setError(err.message);setBusy(false);}
 };
 return <Dialog title={t('Send to another branch')} description={label(medicine)} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <label>{t('Branch')}<select required value={toBranchId} onChange={e=>setTo(e.target.value)}><option value="" disabled>{t('Choose')}</option>{others.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
   <div className="form-row">
    <label>{t('In stock here')}<input value={medicine.stock} readOnly tabIndex={-1}/></label>
    <label>{t('Quantity to send')}<input type="number" min="1" max={medicine.stock} step="1" required value={quantity} onChange={e=>setQuantity(e.target.value)}/>{n>medicine.stock&&<span className="field-error">{t('Only {n} in stock',{n:medicine.stock})}</span>}</label>
   </div>
   <label>{t('Note')} <span className="optional">{t('Optional')}</span><input maxLength={200} value={note} onChange={e=>setNote(e.target.value)}/></label>
   <p className="hint">{t('The quantity moves at once. Both branches see it in the stock history.')}</p>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||!ok||!toBranchId}>{busy?t('Saving…'):t('Send')}</button></div>
  </form>
 </Dialog>;
}

function MovementsDialog({medicine,onClose}){
 const load=useLoad(()=>api(`medicines/${medicine.id}/movements`),[medicine.id]),moves=load.data;
 return <Dialog title={t('Stock history')} description={label(medicine)} onClose={onClose} wide>
  <LoadGate load={load} card={false} title={t('The stock history could not be loaded')}>{()=>!moves.length?<p className="table-empty">{t('No stock changes recorded yet.')}</p>:<div className="tablewrap"><table className="table compact"><thead><tr><th>{t('When')}</th><th>{t('Type')}</th><th className="num">{t('Change')}</th><th className="num">{t('After')}</th><th>{t('Reason')}</th><th>{t('By')}</th></tr></thead>
   <tbody>{[...moves].reverse().map(m=><tr key={m.id}><td className="nowrap">{date(m.at)}<BranchTag record={m}/></td><td>{m.type}</td><td className={'num '+(m.change<0?'neg':'pos')}>{m.change>0?'+':''}{m.change}</td><td className="num">{m.to}</td><td>{m.reason}</td><td className="muted">{m.actor}</td></tr>)}</tbody></table></div>}</LoadGate>
 </Dialog>;
}

function PricingDialog({markup,onClose,onSaved}){
 const [value,setValue]=useState(String(markup)),[reset,setReset]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const n=Number(value),ok=value!==''&&n>=0&&n<=500;
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{const r=await api('pharmacy/settings',{markup:n,resetCustom:reset},'PUT');onSaved(r,r.reset?t('Markup set to {n}%. {count} hand-set sell prices now follow it.',{n:r.markup,count:r.reset}):t('Markup set to {n}%.',{n:r.markup}));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title={t('Pricing')} description={t('Sell price = retail price + markup %, unless a medicine has its own sell price.')} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <label>{t('Markup %')}<input type="number" min="0" max="500" step="0.01" required value={value} onChange={e=>setValue(e.target.value)}/></label>
   {ok&&<p className="hint">{t('Example: retail Rs. 100 sells for {price}.',{price:money(sellOf({price:100},n))})}</p>}
   <label className="check-row"><input type="checkbox" checked={reset} onChange={e=>setReset(e.target.checked)}/>{t('Also replace sell prices set by hand')}</label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||!ok}>{busy?t('Saving…'):t('Save')}</button></div>
  </form>
 </Dialog>;
}

function StockTab({medicines,markup,onMarkup,onSaved,onImported,startImport,onImportClosed}){
 const manage=useCan()('medicines.manage');
 const [sending,setSending]=useState(null),several=branches().length>1&&!inAllBranches(),nameOf=id=>branches().find(b=>b.id===id)?.name;
 const [query,setQuery]=useState(''),[filter,setFilter]=useState('all'),[editing,setEditing]=useState(null),[setting,setSetting]=useState(null),[history,setHistory]=useState(null),[importing,setImporting]=useState(!!startImport),[busyId,setBusyId]=useState(''),[error,setError]=useState('');
 const q=query.trim().toLowerCase();
 const shown=medicines.filter(m=>(filter==='all'?m.active:filter==='low'?isLow(m):!m.active)&&(label(m).toLowerCase().includes(q)||(m.barcode&&m.barcode.toLowerCase()===q)));
 const [pricing,setPricing]=useState(false);
 const low=medicines.filter(isLow).length;
 // Starter list from CareAxis: offered while this workspace is missing some of its medicines.
 const [starter,setStarter]=useState(null),[loadingStarter,setLoadingStarter]=useState(false);
 useEffect(()=>{if(manage)api('medicines/starter').then(setStarter).catch(()=>{});},[manage,medicines.length]);
 const loadStarter=async()=>{setLoadingStarter(true);setError('');try{const r=await api('medicines/starter/load',{});onImported(r.added);}catch(e){setError(e.message);}finally{setLoadingStarter(false);}};
 useResume('medicine:new',()=>manage&&setEditing('new'));
 useResume('medicine:edit:',rest=>{const m=medicines.find(x=>rest.startsWith(x.id+':'));if(manage&&m)setEditing(m);});
 const toggle=async m=>{setBusyId(m.id);setError('');try{onSaved(await api('medicines/'+m.id,{active:!m.active},'PATCH'),m.active?t('{name} hidden from sales.',{name:m.name}):t('{name} available again.',{name:m.name}));}catch(e){setError(e.message);}finally{setBusyId('');}};
 return <>
  {manage&&<div className="page-subactions"><button className="secondary" onClick={()=>setPricing(true)}><Icon name="wallet" size={16}/>{t('Pricing: +{n}%',{n:markup})}</button><button className="secondary" onClick={()=>setImporting(true)}><Icon name="upload" size={16}/>{t('Import CSV')}</button><button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>{t('Add medicine')}</button></div>}
  {error&&<div className="error" role="alert">{error}</div>}
  {manage&&starter?.missing>0&&<div className="callout starter-callout"><span><strong>{t('Starter medicine list available')}</strong> {t('{n} medicines with prices and discounts are ready to add. They start with stock 0; medicines you already have are not changed.',{n:starter.missing})}</span><button className="primary small" disabled={loadingStarter} onClick={loadStarter}>{loadingStarter?t('Adding…'):t('Add {n} medicines',{n:starter.missing})}</button></div>}
  <section className="card">
   <div className="toolbar">
    <SearchField label={t('Search medicines')} placeholder={t('Name, strength, form or barcode')} value={query} onChange={setQuery}/>
    <div className="segmented scroll" role="group" aria-label={t('Filter medicines')}>{[['all',t('In use')],['low',t('Low stock ({n})',{n:low})],['inactive',t('Inactive')]].map(([k,tx])=><button key={k} aria-pressed={filter===k} className={filter===k?'active':''} onClick={()=>setFilter(k)}>{tx}</button>)}</div>
   </div>
   {!medicines.length?<Empty icon="pill" title={t('No medicines yet')} detail={manage?t('Import your pharmacy’s medicine list from a CSV file, or add medicines one by one.'):t('The pharmacist adds medicines to stock.')} action={manage?t('Import CSV'):undefined} onAction={()=>setImporting(true)}/>
   :!shown.length?q||filter==='all'?<NoMatch title={t('No medicines found')} query={query.trim()} filtered={filter!=='all'} hint={filter!=='all'?t('Only medicines in the chosen filter were searched.'):t('Try part of the name, the strength or the full barcode.')} onClear={()=>{setQuery('');setFilter('all');}}/>:<Empty icon="check" title={filter==='low'?t('No medicines are low'):t('No inactive medicines')} detail={filter==='low'?t('Every medicine in use is above its reorder level.'):t('Medicines you deactivate are listed here.')} action={t('Show medicines in use')} onAction={()=>setFilter('all')}/>
   :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Medicine')}</th><th>{t('Form')}</th><th className="num">{t('Retail price')}</th><th className="num">{t('Sell price')}</th><th className="num">{t('Disc %')}</th><th className="num">{t('In stock')}</th><th className="num">{t('Reorder at')}</th><th>{t('Expiry')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
    <tbody>{shown.map(m=><tr key={m.id} className={m.active?'':'inactive'}>
     <td><strong>{m.name}</strong>{m.strength&&<span className="sub">{m.strength}</span>}{m.barcode&&<span className="sub mono">{m.barcode}</span>}</td>
     <td>{t(m.form)}</td><td className="num">{money(m.price)}</td><td className="num"><strong>{money(sellOf(m,markup))}</strong>{m.sellPrice!=null&&<span className="sub">{t('Set by hand')}</span>}</td><td className="num">{m.discount?`${m.discount}%`:<span className="muted">—</span>}</td>
     <td className="num"><span className={isLow(m)?'stock-low':''}>{m.stock}</span>{isLow(m)&&<span className="badge badge-warning" style={{marginLeft:8}}>{t('Low')}</span>}{m.stocks?.length>1&&<span className="sub">{m.stocks.map(s=>`${nameOf(s.branchId)}: ${s.stock}`).join(' · ')}</span>}</td>
     <td className="num muted">{m.reorderLevel||'—'}</td><td className="nowrap">{m.expiry||<span className="muted">—</span>}</td>
     <td className="row-actions">{manage&&<><IconButton icon="boxes" tone="primary" label={t('Set quantity of {name}',{name:m.name})} onClick={()=>setSetting(m)}/>{several&&m.active&&m.stock>0&&<IconButton icon="arrow" label={t('Send {name} to another branch',{name:m.name})} onClick={()=>setSending(m)}/>}<IconButton icon="edit" label={t('Edit {name}',{name:m.name})} onClick={()=>setEditing(m)}/></>}<IconButton icon="clock" label={t('Stock history of {name}',{name:m.name})} onClick={()=>setHistory(m)}/>{manage&&(m.active?<IconButton icon="ban" tone="danger" label={t('Deactivate {name}',{name:m.name})} disabled={busyId===m.id} onClick={()=>toggle(m)}/>:<IconButton icon="restore" tone="primary" label={t('Reactivate {name}',{name:m.name})} disabled={busyId===m.id} onClick={()=>toggle(m)}/>)}</td>
    </tr>)}</tbody></table></div>}
  </section>
  {pricing&&<PricingDialog markup={markup} onClose={()=>setPricing(false)} onSaved={(v,msg)=>{setPricing(false);onMarkup(v,msg);}}/>}
  {editing&&<MedicineForm markup={markup} medicine={editing==='new'?null:editing} onClose={()=>setEditing(null)} onSaved={(m,msg)=>{setEditing(null);onSaved(m,msg);}}/>}
  {setting&&<QuantityDialog medicine={setting} onClose={()=>setSetting(null)} onSaved={(m,msg)=>{setSetting(null);onSaved(m,msg);}}/>}
  {sending&&<TransferDialog medicine={sending} onClose={()=>setSending(null)} onSaved={(m,msg)=>{setSending(null);onSaved(m,msg);}}/>}
  {history&&<MovementsDialog medicine={history} onClose={()=>setHistory(null)}/>}
  {importing&&manage&&<ImportDialog onClose={()=>{setImporting(false);onImportClosed?.();}} onDone={onImported}/>}
 </>;
}

// --- Sales ------------------------------------------------------------------------------------
// Paisa left after a percent or rupee discount (same rule as the server); null when the discount is invalid.
const afterOff=(grossPaisa,type,raw)=>{
 if(raw===''||raw===undefined)return grossPaisa;
 const v=Number(raw);if(!Number.isFinite(v)||v<0||Math.abs(v*100-Math.round(v*100))>1e-6)return null;
 if(type==='percent'){if(v>100)return null;return Math.round(grossPaisa*(100-v)/100);}
 const net=grossPaisa-Math.round(v*100);return net<0?null:net;
};
function DiscountInput({label,type,value,onType,onValue,max}){
 return <div className="disc-input"><input aria-label={label} type="number" min="0" max={type==='percent'?100:max} step="0.01" placeholder="0" value={value} onChange={e=>onValue(e.target.value)}/><select aria-label={t('Discount type')} value={type} onChange={e=>onType(e.target.value)}><option value="percent">%</option><option value="amount">{t('Rs.')}</option></select></div>;
}

const d0Hint=lines=>lines.some(d=>!d.ok)?<p className="hint">{t('Choose each treatment, its option or price within the range, and the quantity.')}</p>:null;

function SellTab({medicines,markup,organization,patients,doctors=[],treatments=[],onSold,presetPatient,suggestion,onSuggestionDone}){
 const can=useCan(),showBills=can('payments.view')&&can('payments.record');
 const available=medicines.filter(m=>m.active&&m.stock>0);
 const blank=()=>({key:Math.random(),medicineId:'',quantity:'1',discount:'',discountType:'percent'});
 // From a doctor's suggestion: medicines that are in stock start as sale lines with the suggested quantity.
 const fromSuggestion=()=>{const ls=(suggestion?.medicines||[]).filter(m=>m.medicineId&&available.some(a=>a.id===m.medicineId)).map(m=>({key:Math.random(),medicineId:m.medicineId,quantity:String(m.quantity||1),discount:String(available.find(a=>a.id===m.medicineId)?.discount||0),discountType:'percent'}));return ls.length?ls:[blank()];};
 const [startLines]=useState(fromSuggestion),[patientId,setPatientId]=useState(suggestion?.patientId||presetPatient||''),[lines,setLines]=useState(startLines),[method,setMethod]=useState('Cash'),[paid,setPaid]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState(null);
 const [bills,setBills]=useState([]),[billsError,setBillsError]=useState(''),[billsKey,setBillsKey]=useState(0),[billsLoading,setBillsLoading]=useState(false);
 // Charges typed in by staff (for example Nursing). None are added until staff add one.
 const [charges,setCharges]=useState([]);
 // Dental treatments, only for a patient whose doctor is a dentist.
 const [dental,setDental]=useState([]);
 const addDental=()=>setDental(ds=>[...ds,{key:Math.random(),treatmentId:'',optionId:'',price:'',quantity:'1',teeth:'',discount:'',discountType:'percent'}]);
 const updateDental=(key,changes)=>setDental(ds=>ds.map(d=>d.key===key?{...d,...changes}:d));
 // Treatments belong to the chosen patient (but a restored draft brings its own).
 const keepDental=React.useRef(false);
 useEffect(()=>{if(keepDental.current){keepDental.current=false;return;}setDental([]);},[patientId]);
 const saleDirty=lines.some((l,i)=>l.medicineId&&l.medicineId!==startLines[i]?.medicineId)||lines.length>startLines.length||charges.length>0||dental.length>0||(!suggestion&&!!patientId&&patientId!==presetPatient);
 const draft=useDraft('sale:'+(suggestion?'s-'+suggestion.id:presetPatient?'p-'+presetPatient:''),{patientId,lines,charges,dental,method,suggestion:suggestion||null},saleDirty,d=>{if(d.patientId!==patientId&&d.dental.length)keepDental.current=true;setPatientId(d.patientId);setLines(d.lines);setCharges(d.charges);setDental(d.dental);setMethod(d.method);});
 const startAgain=()=>{draft.again();setLines(fromSuggestion());setCharges([]);setDental([]);if(!suggestion)setPatientId(presetPatient||'');};
 const addCharge=()=>setCharges(cs=>[...cs,{key:Math.random(),description:'',amount:'',discount:'',discountType:'percent'}]);
 const updateCharge=(key,changes)=>setCharges(cs=>cs.map(c=>c.key===key?{...c,...changes}:c));
 // The patient's unpaid doctor fee and lab bills, ticked by default. The assigned doctor's fee for a new
 // visit (no fee bill in the last 12 hours) is offered unticked, so it is only charged when staff tick it.
 useEffect(()=>{
  setBills([]);setBillsError('');
  if(!patientId||!showBills)return;
  let alive=true;setBillsLoading(true);
  api(`patients/${patientId}/bills`).then(list=>{if(alive)setBills(list.map(b=>({...b,earlierDiscount:b.discount,pick:!b.proposed,discount:'',discountType:'percent'})));}).catch(e=>{if(alive)setBillsError(e.message);}).finally(()=>{if(alive)setBillsLoading(false);});
  return()=>{alive=false;setBillsLoading(false);};
 },[patientId,showBills,billsKey]);
 const patient=patients.find(p=>p.id===patientId),doctor=patient?.doctorId?doctors.find(d=>d.id===patient.doctorId):null;
 // Each line's discount starts at the medicine's default (percent) and can be changed to percent or rupees. Amounts in paisa.
 const priced=lines.map(l=>{const m=medicines.find(x=>x.id===l.medicineId);const q=Number(l.quantity);const gross=m&&Number.isInteger(q)&&q>0?Math.round(sellOf(m,markup)*100)*q:0;const net=afterOff(gross,l.discountType,l.discount);return {...l,m,q,okD:net!==null,unit:m?sellOf(m,markup):0,gross,line:net??0};});
 // A bill discount applies to the bill's original amount and replaces any earlier discount on it.
 const billLines=bills.map(b=>{
  if(b.discount==='')return {...b,due:Math.round(b.due*100),ok:true};
  const after=afterOff(Math.round(b.total*100),b.discountType,b.discount),due=after===null?null:after-Math.round(b.paid*100);
  return {...b,due,ok:due!==null&&due>=0};
 });
 // Barcode scanner: adds the medicine, or one more of it if it is already on the sale.
 const [scan,setScan]=useState(''),[scanMsg,setScanMsg]=useState('');
 const scanRef=React.useRef(null);
 // Ready to scan at once, except for someone moving through the tabs with the keyboard.
 useEffect(()=>{if(!document.activeElement?.matches('[role=tab]:focus-visible'))scanRef.current?.focus();},[]);
 const onScan=e=>{
  e.preventDefault();const code=scan.trim();if(!code)return;
  const m=medicines.find(x=>x.barcode&&x.barcode===code);
  setScan('');
  if(!m){setScanMsg(t('No medicine has barcode {code}. Add it to the medicine under Edit.',{code}));return;}
  if(!m.active||m.stock<=0){setScanMsg(t('{name} is not available for sale (inactive or out of stock).',{name:m.name}));return;}
  setScanMsg(t('Added {name}.',{name:m.name}));
  setLines(ls=>{const hit=ls.find(l=>l.medicineId===m.id);if(hit)return ls.map(l=>l.key===hit.key?{...l,quantity:String((Number(l.quantity)||0)+1)}:l);const empty=ls.find(l=>!l.medicineId);const line={key:Math.random(),medicineId:m.id,quantity:'1',discount:m.discount?String(m.discount):'',discountType:'percent'};return empty?ls.map(l=>l.key===empty.key?line:l):[...ls,line];});
 };
 const chargeLines=charges.map(c=>{const a=Number(c.amount),okA=c.amount!==''&&Number.isFinite(a)&&a>0&&a<=1000000&&Math.abs(a*100-Math.round(a*100))<1e-6,gross=okA?Math.round(a*100):0,net=okA?afterOff(gross,c.discountType,c.discount):null,desc=c.description.trim();return {...c,okA,gross,line:net??0,ok:okA&&net!==null&&desc.length>=2&&desc.length<=80};});
 const dentist=isDentist(doctor)?doctor:null,activeTreatments=treatments.filter(x=>x.active);
 const dentalLines=!dentist?[]:dental.map(d=>{
  const tr=treatments.find(x=>x.id===d.treatmentId);if(!tr)return {...d,tr:null,line:0,gross:0,saving:0,ok:false};
  let unit=null,orig=null;
  if(tr.options?.length){const o=tr.options.find(x=>x.id===d.optionId);unit=o?o.price:null;orig=o?.originalPrice??null;}
  else if(tr.minPrice!=null){const p=Number(d.price);unit=d.price!==''&&Number.isInteger(p)&&p>=tr.minPrice&&p<=tr.maxPrice?p:null;}
  else{unit=tr.price;orig=tr.originalPrice??null;}
  const teeth=teethFrom(d.teeth),q=Number(d.quantity),okQ=Number.isInteger(q)&&q>=1&&q<=(tr.perUnit?32:10),gross=unit!==null&&okQ?Math.round(unit*100)*q:0,net=afterOff(gross,d.discountType,d.discount);
  return {...d,tr,unit,orig,gross,line:net??0,saving:(orig!==null&&unit!==null&&okQ?(orig-unit)*q*100:0)+(net!==null?gross-net:0),teethList:teeth,ok:unit!==null&&okQ&&net!==null&&teeth!==null};
 });
 const picked=billLines.filter(b=>b.pick);
 const medicinesPaisa=priced.reduce((s,l)=>s+l.line,0),billsPaisa=picked.reduce((s,b)=>s+(b.ok?b.due:0),0),chargesPaisa=chargeLines.reduce((s,c)=>s+c.line,0),dentalPaisa=dentalLines.reduce((s,d)=>s+d.line,0);
 const total=(medicinesPaisa+billsPaisa+chargesPaisa+dentalPaisa)/100;
 useEffect(()=>{setPaid(total?String(total):'');},[total]);
 const update=(key,changes)=>setLines(ls=>ls.map(l=>l.key===key?{...l,...changes}:l));
 const updateBill=(key,changes)=>setBills(bs=>bs.map(b=>b.sourceType+b.id===key?{...b,...changes}:b));
 const chosen=priced.filter(l=>l.m);
 const problems=[...priced.filter(l=>l.m&&(!(Number.isInteger(l.q)&&l.q>0)||l.q>l.m.stock||!l.okD)),...picked.filter(b=>!b.ok),...chargeLines.filter(c=>!c.ok),...dentalLines.filter(d=>!d.ok)];
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  try{
   const items=chosen.map(l=>({medicineId:l.m.id,quantity:l.q,discount:l.discount===''?0:Number(l.discount),discountType:l.discountType}));
   const billsSent=picked.map(b=>({sourceType:b.sourceType,id:b.id,...(b.discount!==''?{discountType:b.discountType,discount:Number(b.discount)}:{})}));
   const chargesSent=chargeLines.map(c=>({description:c.description.trim(),amount:Number(c.amount),...(c.discount!==''?{discountType:c.discountType,discount:Number(c.discount)}:{})}));
   const dentalSent=dentalLines.map(d=>({treatmentId:d.tr.id,quantity:Number(d.quantity),...(d.tr.options?.length?{optionId:d.optionId}:{}),...(d.tr.minPrice!=null?{price:Number(d.price)}:{}),...(d.teethList?.length?{teeth:d.teethList}:{}),...(d.discount!==''?{discountType:d.discountType,discount:Number(d.discount)}:{})}));
   const amount=Number(paid)||0;
   const c=await api('checkout',{patientId:patientId||null,items,bills:billsSent,charges:chargesSent,dental:dentalSent,amount,...(amount>0?{method}:{}),...(suggestion&&items.length?{suggestionId:suggestion.id}:{})});
   draft.again();
   if(suggestion&&c.sale)onSuggestionDone?.();
   setReceipt(c);setLines([blank()]);setCharges([]);setDental([]);setPatientId('');setBillsKey(k=>k+1);
   onSold(c.received?t('Receipt {number} · {amount} received.',{number:c.number,amount:money(c.received)}):t('Receipt {number} saved.',{number:c.number}));
  }catch(err){
   setError(err.message);
   // After a lost answer the sale stays exactly as it was, so CareAxis can recognise it when it is sent again.
   if(err.savedEarlier){setReceipt(err.savedEarlier);onSold(t('Receipt {number} saved.',{number:err.savedEarlier.number}));}
   if(!err.network)setBillsKey(k=>k+1);
  }finally{setBusy(false);}
 };
 if(!medicines.length&&!showBills)return <section className="card"><Empty icon="pill" title={t('No medicines in stock')} detail={t('Add or import medicines on the Stock tab before selling.')}/></section>;
 return <div className="grid-2-1">
  <form className="card form pad" onSubmit={submit}>
   <h2 className="card-title">{t('New sale')}</h2>
   <DraftNote draft={draft} onDiscard={startAgain}/>
   <div className="scan-box"><Icon name="search" size={16}/><input ref={scanRef} aria-label={t('Scan a barcode')} placeholder={t('Scan a barcode to add a medicine')} value={scan} onChange={e=>setScan(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')onScan(e);}} autoComplete="off" maxLength={64}/></div>
   {scanMsg&&<p className="hint" role="status">{scanMsg}</p>}
   {suggestion&&<div className="callout suggestion-callout"><strong>{t('From the suggestion by {name}',{name:suggestion.createdByName})}</strong><ul className="plain">{suggestion.medicines.map(m=><li key={m.id}>{[m.name,m.strength].filter(Boolean).join(' ')}{m.quantity?` · ${t('Qty {n}',{n:m.quantity})}`:''}{m.instructions&&<span className="sub">{m.instructions}</span>}{(!m.medicineId||!available.some(a=>a.id===m.medicineId))&&<span className="badge badge-warning">{m.medicineId?t('Out of stock'):t('Not in stock list')}</span>}</li>)}</ul>{suggestion.note&&<p>{suggestion.note}</p>}</div>}
   <label>{t('Patient')} <span className="optional">{showBills?t('Choose a patient to also take their doctor fee and lab bills'):t('Optional — leave empty for a walk-in sale')}</span>
    <select value={patientId} disabled={!!suggestion} onChange={e=>setPatientId(e.target.value)}><option value="">{t('Walk-in customer')}</option>{patients.map(p=><option key={p.id} value={p.id}>{p.name} · {p.mrn}</option>)}</select></label>
   {billsError&&<div className="error with-action" role="alert"><span>{t('The doctor fee and lab bills could not be loaded, so they are not part of this total.')} {billsError}</span><button type="button" className="secondary small" onClick={()=>setBillsKey(k=>k+1)}>{t('Try again')}</button></div>}
   {showBills&&!billsError&&<div className="bill-block">
    <div className="picker-head"><strong>{t('Doctor fee and lab bills')}</strong><span className="muted">{!patientId?'':billsLoading?t('Loading…'):bills.some(b=>!b.proposed)?t('{n} unpaid',{n:bills.filter(b=>!b.proposed).length}):t('Nothing unpaid')}</span></div>
    {!patientId?<p className="hint">{t('Choose a patient above to see their doctor fee and laboratory tests with prices.')}</p>
    :!billsLoading&&<>
     <p className="hint">{!patient?.doctorId?t('No doctor is assigned to this patient, so there is no doctor fee.'):!doctor?t('Assigned doctor'):!doctor.active?t('Assigned doctor: {name} (inactive, no new fee).',{name:doctor.name}):doctor.fee>0?t('Assigned doctor: {name} · fee {amount}',{name:doctor.name,amount:money(doctor.fee)}):t('Assigned doctor: {name}. No fee is set; add it under Clinic → All doctors.',{name:doctor.name})}</p>
     {!bills.some(b=>b.sourceType==='visit')&&doctor?.active&&doctor.fee>0&&<p className="hint">{t('The doctor fee is already paid.')}</p>}
     {!bills.some(b=>b.sourceType==='order')&&<p className="hint">{t('No unpaid laboratory tests for this patient.')}</p>}
    </>}
    {bills.length>0&&<div className="tablewrap"><table className="table compact sale-lines"><thead><tr><th>{t('Bill')}</th><th className="num">{t('Amount')}</th><th className="num">{t('Discount')}</th><th className="num">{t('To pay')}</th></tr></thead>
     <tbody>{billLines.map(b=><tr key={b.sourceType+b.id} className={b.pick?'':'inactive'}>
      <td><label className="check-label"><input type="checkbox" aria-label={b.proposed?t('Charge the doctor fee for a new visit'):t('Pay {number}',{number:b.number})} checked={b.pick} onChange={e=>updateBill(b.sourceType+b.id,{pick:e.target.checked})}/><span><strong>{t(b.label)}</strong> {b.proposed?<span className="badge badge-warning">{t('New visit')}</span>:<span className="mono muted">{b.number}</span>}{b.lines?.length>0?b.lines.map((l,i)=><span key={i} className="sub">{l.name} · {money(l.price)}{l.includes?.length>0&&` (${l.includes.join(', ')})`}</span>):b.detail&&<span className="sub">{b.detail}</span>}{b.proposed&&<span className="sub">{t('Assigned doctor. No fee bill in the last 12 hours — tick to charge it.')}</span>}{b.paid>0&&<span className="sub">{t('Paid earlier {amount}',{amount:money(b.paid)})}</span>}{b.earlierDiscount>0&&<span className="sub">{t('Discount given earlier {amount}',{amount:money(b.earlierDiscount)})}</span>}</span></label></td>
      <td className="num">{money(b.total)}</td>
      <td className="num"><DiscountInput label={t('Discount on {number}',{number:b.number||t('Doctor fee')})} type={b.discountType} value={b.discount} max={b.total} onType={v=>updateBill(b.sourceType+b.id,{discountType:v})} onValue={v=>updateBill(b.sourceType+b.id,{discount:v})}/>{!b.ok&&<span className="field-error">{t('More than the amount due')}</span>}</td>
      <td className="num">{b.ok?money(b.due/100):'—'}</td>
     </tr>)}</tbody></table></div>}
   </div>}
   {dentist&&<div className="bill-block dental-block">
    <div className="picker-head"><strong>{t('Dental treatments')}</strong><span className="muted">{t('Dentist: {name}',{name:dentist.name})}</span></div>
    {dentalLines.length>0&&<div className="tablewrap"><table className="table compact sale-lines"><thead><tr><th>{t('Treatment')}</th><th className="num">{t('Price')}</th><th className="num">{t('Qty')}</th><th className="num">{t('Discount')}</th><th className="num">{t('Amount')}</th><th><span className="sr-only">{t('Remove')}</span></th></tr></thead>
     <tbody>{dentalLines.map((d,i)=><tr key={d.key}>
      <td><select aria-label={t('Treatment {n}',{n:i+1})} required value={d.treatmentId} onChange={e=>updateDental(d.key,{treatmentId:e.target.value,optionId:'',price:'',quantity:'1'})}><option value="" disabled>{t('Choose treatment')}</option>{[['treatment','Treatments'],['package','Packages']].map(([k,l])=><optgroup key={k} label={t(l)}>{activeTreatments.filter(x=>x.kind===k).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}</select>
       {d.tr?.options?.length>0&&<select aria-label={t('Option for treatment {n}',{n:i+1})} required value={d.optionId} onChange={e=>updateDental(d.key,{optionId:e.target.value})}><option value="" disabled>{t('Choose')}</option>{d.tr.options.map(o=><option key={o.id} value={o.id}>{o.name} — {money(o.price)}</option>)}</select>}
       <input aria-label={t('Teeth for treatment {n}',{n:i+1})} className="teeth-input" placeholder={t('Teeth, e.g. 36, 37')} value={d.teeth} onChange={e=>updateDental(d.key,{teeth:e.target.value})}/>{d.tr&&d.teethList===null&&<span className="field-error">{t('Teeth must be FDI numbers such as 36, 37.')}</span>}
       {d.saving>0&&<span className="sub save-text">{t('Saves {amount}',{amount:money(d.saving/100)})}</span>}</td>
      <td className="num">{d.tr?.minPrice!=null?<input aria-label={t('Price for treatment {n}',{n:i+1})} className="qty" type="number" min={d.tr.minPrice} max={d.tr.maxPrice} step="1" required placeholder={`${d.tr.minPrice}–${d.tr.maxPrice}`} value={d.price} onChange={e=>updateDental(d.key,{price:e.target.value})}/>:d.unit!==null&&d.unit!==undefined?<>{d.orig?<s className="muted small">{money(d.orig)}</s>:null} {d.unit===0?t('Free'):money(d.unit)}</>:'—'}</td>
      <td className="num">{d.tr?.perUnit||!d.tr?<input aria-label={t('Quantity for treatment {n}',{n:i+1})} className="qty" type="number" min="1" max={d.tr?.perUnit?32:10} step="1" required value={d.quantity} onChange={e=>updateDental(d.key,{quantity:e.target.value})}/>:'1'}</td>
      <td className="num"><DiscountInput label={t('Discount on treatment {n}',{n:i+1})} type={d.discountType} value={d.discount} max={d.gross/100||undefined} onType={v=>updateDental(d.key,{discountType:v})} onValue={v=>updateDental(d.key,{discount:v})}/></td>
      <td className="num">{d.ok?money(d.line/100):'—'}</td>
      <td><button type="button" className="ghost" aria-label={t('Remove treatment {n}',{n:i+1})} onClick={()=>setDental(ds=>ds.filter(x=>x.key!==d.key))}><Icon name="close" size={14}/></button></td>
     </tr>)}</tbody></table></div>}
    {d0Hint(dentalLines)}
    <button type="button" className="secondary small" disabled={dental.length>=20||!activeTreatments.length} onClick={addDental}><Icon name="plus" size={14}/>{t('Add treatment')}</button>
    {!activeTreatments.length&&<p className="hint">{t('No dental treatments yet. Add them under Dental.')}</p>}
   </div>}
   <div className="picker-head"><strong>{t('Medicines')}</strong>{showBills&&<span className="muted">{t('Optional when paying bills')}</span>}</div>
   {!medicines.length&&<p className="hint">{t('No medicines in stock')}. {t('Add or import medicines on the Stock tab before selling.')}</p>}
   <div className="tablewrap"><table className="table compact sale-lines"><thead><tr><th>{t('Medicine')}</th><th className="num">{t('Qty')}</th><th className="num">{t('Discount')}</th><th className="num">{t('Amount')}</th><th><span className="sr-only">{t('Remove')}</span></th></tr></thead>
    <tbody>{priced.map((l,i)=><tr key={l.key}>
     <td><select aria-label={t('Medicine {n}',{n:i+1})} value={l.medicineId} required={!picked.length&&!charges.length&&!dentalLines.length&&i===0} onChange={e=>{const m=medicines.find(x=>x.id===e.target.value);update(l.key,{medicineId:e.target.value,discount:m?.discount?String(m.discount):'',discountType:'percent'});}}><option value="" disabled>{t('Choose medicine')}</option>{available.filter(m=>m.id===l.medicineId||!lines.some(x=>x.medicineId===m.id)).map(m=><option key={m.id} value={m.id}>{label(m)} — {money(sellOf(m,markup))} ({t('{n} left',{n:m.stock})})</option>)}</select>
      {l.m&&l.q>l.m.stock&&<span className="field-error">{t('Only {n} in stock',{n:l.m.stock})}</span>}</td>
     <td className="num"><input aria-label={t('Quantity {n}',{n:i+1})} className="qty" type="number" min="1" step="1" required={!!l.m} value={l.quantity} onChange={e=>update(l.key,{quantity:e.target.value})}/></td>
     <td className="num"><DiscountInput label={t('Discount {n}',{n:i+1})} type={l.discountType} value={l.discount} max={l.gross/100||undefined} onType={v=>update(l.key,{discountType:v})} onValue={v=>update(l.key,{discount:v})}/>{l.m&&!l.okD&&<span className="field-error">{t('More than the amount due')}</span>}</td>
     <td className="num">{money(l.line/100)}</td>
     <td>{lines.length>1&&<button type="button" className="ghost" aria-label={t('Remove line {n}',{n:i+1})} onClick={()=>setLines(ls=>ls.filter(x=>x.key!==l.key))}><Icon name="close" size={14}/></button>}</td>
    </tr>)}</tbody></table></div>
   <button type="button" className="secondary small" disabled={lines.length>=50||lines.length>=available.length} onClick={()=>setLines(ls=>[...ls,blank()])}><Icon name="plus" size={14}/>{t('Add medicine')}</button>
   <div className="picker-head"><strong>{t('Other charges')}</strong><span className="muted">{t('For example nursing, injection or dressing')}</span></div>
   {chargeLines.length>0&&<div className="tablewrap"><table className="table compact sale-lines"><thead><tr><th>{t('Charge')}</th><th className="num">{t('Amount (Rs.)')}</th><th className="num">{t('Discount')}</th><th className="num">{t('To pay')}</th><th><span className="sr-only">{t('Remove')}</span></th></tr></thead>
    <tbody>{chargeLines.map((c,i)=><tr key={c.key}>
     <td><input aria-label={t('Charge {n}',{n:i+1})} list="charge-names" required minLength={2} maxLength={80} placeholder={t('e.g. Nursing')} value={c.description} onChange={e=>updateCharge(c.key,{description:e.target.value})}/></td>
     <td className="num"><input aria-label={t('Charge amount {n}',{n:i+1})} className="qty" type="number" min="0.01" max="1000000" step="0.01" required value={c.amount} onChange={e=>updateCharge(c.key,{amount:e.target.value})}/></td>
     <td className="num"><DiscountInput label={t('Charge discount {n}',{n:i+1})} type={c.discountType} value={c.discount} max={c.gross/100||undefined} onType={v=>updateCharge(c.key,{discountType:v})} onValue={v=>updateCharge(c.key,{discount:v})}/>{c.okA&&!c.ok&&c.description.trim().length>=2&&<span className="field-error">{t('More than the amount due')}</span>}</td>
     <td className="num">{money(c.line/100)}</td>
     <td><button type="button" className="ghost" aria-label={t('Remove charge {n}',{n:i+1})} onClick={()=>setCharges(cs=>cs.filter(x=>x.key!==c.key))}><Icon name="close" size={14}/></button></td>
    </tr>)}</tbody></table></div>}
   <datalist id="charge-names">{['Nursing','Nursing care','Injection','Dressing','Drip / infusion','Vitals check','Nebulization'].map(n=><option key={n} value={t(n)}/>)}</datalist>
   <button type="button" className="secondary small" disabled={charges.length>=20} onClick={addCharge}><Icon name="plus" size={14}/>{t('Add charge')}</button>
   {(picked.length>0||chargeLines.length>0||dentalLines.length>0)&&<dl className="breakdown sale-breakdown">{dentalLines.length>0&&<div><dt>{t('Dental treatments')}</dt><dd>{money(dentalPaisa/100)}</dd></div>}{picked.length>0&&<div><dt>{t('Doctor fee and lab bills')}</dt><dd>{money(billsPaisa/100)}</dd></div>}{chargeLines.length>0&&<div><dt>{t('Other charges')}</dt><dd>{money(chargesPaisa/100)}</dd></div>}<div><dt>{t('Medicines')}</dt><dd>{money(medicinesPaisa/100)}</dd></div></dl>}
   <div className="sale-total"><span>{t('Total')}</span><strong>{money(total)}</strong></div>
   <div className="form-row">
    <label>{t('Amount received now (Rs.)')}<input type="number" min="0" step="0.01" max={total||undefined} value={paid} onChange={e=>setPaid(e.target.value)}/></label>
    <label>{t('Payment method')}<select value={method} onChange={e=>setMethod(e.target.value)}>{PAYMENT_METHODS.map(m=><option key={m} value={m}>{t(m)}</option>)}</select></label>
   </div>
   {Number(paid)<total&&total>0&&<p className="hint">{t('{amount} will show as due in Accounting.',{amount:money(total-Number(paid||0))})}</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><DraftStatus draft={draft}/><button className="primary" disabled={busy||!(chosen.length||picked.length||chargeLines.length||dentalLines.length)||problems.length>0||Number(paid)>total}>{busy?t('Saving…'):picked.length||chargeLines.length||dentalLines.length?t('Complete payment'):t('Complete sale')}</button></div>
  </form>
  <aside className="card pad" aria-live="polite">
   <div className="card-head-inline"><h2 className="card-title">{t('Last receipt')}</h2>{receipt&&<button type="button" className="secondary small" onClick={()=>printCheckout({organization,branch:printBranch(),checkout:receipt})}><Icon name="print" size={15}/>{t('Print receipt')}</button>}</div>
   {!receipt?<p className="muted">{t('The receipt summary appears here after a sale.')}</p>:<div className="receipt">
    <p><strong>{receipt.number}</strong> · {date(receipt.createdAt)}</p>
    <p className="muted">{receipt.patientName||t('Walk-in customer')}</p>
    <ul>{receipt.bills.map(b=><li key={b.id}><span>{t(b.label)} · {b.number}{b.discount>0?` (−${money(b.discount)})`:''}</span><span>{money(b.due)}</span></li>)}
     {receipt.dental?.items.map((x,i)=><li key={'d'+i}><span>{[x.name,x.option].filter(Boolean).join(' · ')}{x.teeth?.length?` (${t('Teeth {list}',{list:x.teeth.join(', ')})})`:''}{x.quantity>1?` × ${x.quantity}`:''}{x.discount?x.discountType==='amount'?` (−${money(x.discount)})`:` (−${x.discount}%)`:''}</span><span>{money(x.lineTotal)}</span></li>)}
     {receipt.charges?.items.map((c,i)=><li key={'c'+i}><span>{c.description}{c.discount?c.discountType==='amount'?` (−${money(c.discount)})`:` (−${c.discount}%)`:''}</span><span>{money(c.lineTotal)}</span></li>)}
     {receipt.sale?.items.map(i=><li key={i.medicineId}><span>{i.quantity} × {i.name}{i.strength?' '+i.strength:''}{i.discount?i.discountType==='amount'?` (−${money(i.discount)})`:` (−${i.discount}%)`:''}</span><span>{money(i.lineTotal)}</span></li>)}</ul>
    <p className="receipt-total"><span>{t('Total')}</span><strong>{money(receipt.total)}</strong></p>
    <p className="muted">{receipt.received?t('{amount} received by {method}',{amount:money(receipt.received),method:t(receipt.method)}):t('No payment recorded yet')}</p>
   </div>}
  </aside>
 </div>;
}

function SalesTab({refreshKey,organization}){
 const load=useLoad(()=>api('pharmacy/sales'),[],refreshKey),sales=load.data,[query,setQuery]=useState('');
 const q=query.trim().toLowerCase(),shown=(sales||[]).filter(s=>[s.number,s.patientName||t('Walk-in'),s.actor,...s.items.map(i=>i.name)].join(' ').toLowerCase().includes(q));
 return <section className="card">
  {sales?.length>0&&<div className="toolbar"><SearchField label={t('Search sales')} placeholder={t('Sale number, customer or medicine')} value={query} onChange={setQuery}/></div>}
  <LoadGate load={load} card={false} title={t('Sales could not be loaded')}>{()=>!sales.length?<Empty icon="cart" title={t('No sales yet')} detail={t('Completed sales appear here.')}/>
  :!shown.length?<NoMatch title={t('No sales found')} query={query.trim()} onClear={()=>setQuery('')}/>
  :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Sale')}</th><th>{t('Date')}</th><th>{t('Customer')}</th><th>{t('Items')}</th><th className="num">{t('Total')}</th><th>{t('By')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
   <tbody>{shown.map(s=><tr key={s.id}><td><strong className="mono">{s.number}</strong><BranchTag record={s}/></td><td className="nowrap">{date(s.createdAt)}</td><td>{s.patientName||<span className="muted">{t('Walk-in')}</span>}</td><td>{s.items.map(i=>`${i.quantity} × ${i.name}`).join(', ')}</td><td className="num">{money(s.total)}</td><td className="muted">{s.actor}</td><td className="row-actions"><IconButton icon="print" label={t('Print receipt {number}',{number:s.number})} onClick={()=>printReceipt({organization,branch:printBranch({branchId:s.branchId}),sale:s,payment:null})}/></td></tr>)}</tbody></table></div>}</LoadGate>
 </section>;
}

export default function PharmacyPage({medicines,patients,doctors,treatments,organization,onMedicineSaved,onReload,notify,tab:routeTab='stock',onTab,presetPatient,suggestion,onSuggestionDone,gate,ready,refreshKey=0}){
 const can=useCan(),[salesKey,setSalesKey]=useState(0);
 // Sell prices depend on the markup, so they are never shown with a guessed one.
 const settings=useLoad(()=>can('medicines.view')?api('pharmacy/settings'):Promise.resolve({markup:0}),[]),markup=settings.data?.markup;
 const priced=body=><LoadGate load={settings} title={t('The pharmacy price settings could not be loaded')}>{body}</LoadGate>;
 const tabs=[can('medicines.view')&&['stock','Stock'],can('sales.create')&&['sell','Sell'],can('sales.view')&&['sales','Sales history']].filter(Boolean);
 const wanted=routeTab==='import'?'stock':routeTab,tab=tabs.some(([k])=>k===wanted)?wanted:tabs[0]?.[0],setTab=onTab;
 const low=useMemo(()=>medicines.filter(isLow).length,[medicines]);
 return <>
  <PageHeader title={t('Pharmacy')} description={ready&&can('medicines.view')?t('{n} medicines in use',{n:medicines.filter(m=>m.active).length})+(low?' · '+t('{n} at or below reorder level',{n:low}):''):''}/>
  <Tabs id="pharmacy" label={t('Pharmacy sections')} value={tab} onChange={setTab} tabs={tabs.map(([k,l])=>[k,t(l)])}/>
  <TabPanel id="pharmacy" value={tab}>
  {tab==='stock'&&gate(['medicines'],[],priced(()=><StockTab markup={markup} onMarkup={(v,msg)=>{settings.setData(v);if(v.reset)onReload();notify(msg);}} key={routeTab} startImport={routeTab==='import'} onImportClosed={()=>onTab('stock')} medicines={medicines} onSaved={onMedicineSaved} onImported={n=>{onReload();if(n)notify(plural(n,'{n} medicine imported.','{n} medicines imported.'));}}/>))}
  {tab==='sell'&&gate(['medicines'],['patients','doctors','treatments'],priced(()=><SellTab markup={markup} organization={organization} key={suggestion?.id||presetPatient||'sell'} presetPatient={presetPatient} suggestion={suggestion} onSuggestionDone={onSuggestionDone} medicines={medicines} patients={patients} doctors={doctors} treatments={treatments} onSold={msg=>{onReload();setSalesKey(k=>k+1);notify(msg);}}/>))}
  {tab==='sales'&&<SalesTab organization={organization} refreshKey={salesKey+refreshKey}/>}
  </TabPanel>
 </>;
}
