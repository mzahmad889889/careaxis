import React,{useEffect,useMemo,useState} from 'react';
import {api,Icon,Dialog,Empty,PageHeader,Tabs,money,date,useCan} from './ui.jsx';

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
const HEADERS={name:['name','medicine','medicine name','product','item'],strength:['strength','dose','potency'],form:['form','dosage form','type'],price:['price','unit price','sale price','price (rs)','mrp'],stock:['stock','quantity','qty','opening stock'],reorderLevel:['reorder level','reorder_level','reorderlevel','minimum stock','min stock'],expiry:['expiry','expiry month','expiry date','exp']};
/** Maps CSV rows to medicine objects; returns the mapping problems separately. */
export function mapCsv(rows){
 if(rows.length<2)return {items:[],problems:['The file needs a header row and at least one medicine.']};
 const header=rows[0].map(h=>h.trim().toLowerCase());
 const index=Object.fromEntries(Object.entries(HEADERS).map(([k,names])=>[k,header.findIndex(h=>names.includes(h))]));
 const missing=['name','form','price','stock'].filter(k=>index[k]<0);
 if(missing.length)return {items:[],problems:[`Missing column${missing.length>1?'s':''}: ${missing.join(', ')}. Expected columns: name, strength, form, price, stock, reorder level, expiry.`]};
 const num=v=>{const t=String(v??'').replace(/,/g,'').trim();return t===''?undefined:Number(t);};
 const items=rows.slice(1).map(r=>{const get=k=>index[k]>=0?(r[index[k]]??'').trim():'';return {name:get('name'),strength:get('strength'),form:get('form'),price:num(get('price')),stock:num(get('stock')),reorderLevel:num(get('reorderLevel')),expiry:get('expiry')};});
 return {items,problems:[]};
}

function ImportDialog({onClose,onDone}){
 const [items,setItems]=useState(null),[problems,setProblems]=useState([]),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[result,setResult]=useState(null);
 const read=async file=>{
  setResult(null);setProblems([]);setItems(null);
  if(!file)return;
  if(file.size>2_000_000){setProblems(['The file is larger than 2 MB. Split it into smaller files.']);return;}
  const {items:mapped,problems:p}=mapCsv(parseCsv(await file.text()));
  setItems(mapped);setProblems(p);
 };
 const run=async()=>{
  setBusy(true);const totals={created:0,skipped:[],errors:[]};
  try{
   for(let start=0;start<items.length;start+=100){
    const batch=items.slice(start,start+100);
    const r=await api('medicines/import',{rows:batch});
    totals.created+=r.created.length;
    totals.skipped.push(...r.skipped.map(s=>({...s,row:s.row+start+1})));
    totals.errors.push(...r.errors.map(e=>({...e,row:e.row+start+1})));
    setProgress(Math.min(items.length,start+100));
   }
   setResult(totals);onDone(totals.created);
  }catch(e){setProblems([e.message]);}
  finally{setBusy(false);}
 };
 return <Dialog title="Import medicines" description="Upload your medicine list as a CSV file. In Excel use File → Save As → CSV." onClose={onClose} busy={busy} wide>
  <div className="form">
   <div className="callout"><strong>Columns:</strong> name, strength, form, price, stock, reorder level, expiry (YYYY-MM). Name, form, price and stock are required. Medicines already in stock with the same name, strength and form are skipped.</div>
   <label>CSV file<input type="file" accept=".csv,text/csv" onChange={e=>read(e.target.files?.[0])} disabled={busy}/></label>
   {problems.map((p,i)=><div key={i} className="error" role="alert">{p}</div>)}
   {items&&!problems.length&&!result&&<>
    <p className="muted">{items.length} row{items.length!==1?'s':''} found. First rows:</p>
    <div className="tablewrap"><table className="table compact"><thead><tr><th>Name</th><th>Strength</th><th>Form</th><th className="num">Price</th><th className="num">Stock</th><th>Expiry</th></tr></thead>
     <tbody>{items.slice(0,5).map((m,i)=><tr key={i}><td>{m.name}</td><td>{m.strength}</td><td>{m.form}</td><td className="num">{m.price??'—'}</td><td className="num">{m.stock??'—'}</td><td className="nowrap">{m.expiry||'—'}</td></tr>)}</tbody></table></div>
   </>}
   {busy&&<p role="status" className="muted">Importing… {progress} of {items.length}</p>}
   {result&&<div className="result-box" role="status">
    <p><strong>{result.created}</strong> imported · <strong>{result.skipped.length}</strong> already in stock · <strong>{result.errors.length}</strong> with errors</p>
    {result.errors.length>0&&<ul className="error-list">{result.errors.slice(0,20).map(e=><li key={e.row}>File row {e.row}: {e.error}</li>)}{result.errors.length>20&&<li>…and {result.errors.length-20} more.</li>}</ul>}
   </div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{result?'Close':'Cancel'}</button>{!result&&<button type="button" className="primary" disabled={busy||!items?.length||problems.length>0} onClick={run}><Icon name="upload" size={16}/>Import {items?.length||''} medicines</button>}</div>
  </div>
 </Dialog>;
}

// --- Stock ------------------------------------------------------------------------------------
function MedicineForm({medicine,onClose,onSaved}){
 const editing=!!medicine,[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const submit=async e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.currentTarget));
  const body={name:f.name,strength:f.strength,form:f.form,price:Number(f.price),reorderLevel:f.reorderLevel===''?0:Number(f.reorderLevel),expiry:f.expiry};
  if(!editing)body.stock=Number(f.stock);
  setBusy(true);setError('');
  try{onSaved(editing?await api('medicines/'+medicine.id,body,'PATCH'):await api('medicines',body),editing?'Medicine updated.':'Medicine added to stock.');}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?'Edit medicine':'Add medicine'} onClose={onClose} dirty={dirty} busy={busy}>
  <form className="form" onChange={()=>setDirty(true)} onSubmit={submit}>
   <label>Medicine name<input name="name" defaultValue={medicine?.name} required minLength={2} maxLength={120} autoFocus autoComplete="off"/></label>
   <div className="form-row">
    <label>Strength <span className="optional">Optional</span><input name="strength" defaultValue={medicine?.strength} maxLength={40} placeholder="e.g. 500 mg"/></label>
    <label>Form<input name="form" list="medicine-forms" defaultValue={medicine?.form} required minLength={2} maxLength={30}/></label>
   </div>
   <datalist id="medicine-forms">{FORMS.map(f=><option key={f} value={f}/>)}</datalist>
   <div className="form-row">
    <label>Price per unit (Rs.)<input name="price" type="number" step="0.01" min="0.01" max="1000000" defaultValue={medicine?.price} required/></label>
    {!editing&&<label>Opening stock<input name="stock" type="number" step="1" min="0" defaultValue="0" required/></label>}
   </div>
   <div className="form-row">
    <label>Reorder level <span className="optional">Optional</span><input name="reorderLevel" type="number" step="1" min="0" defaultValue={medicine?.reorderLevel??''}/></label>
    <label>Expiry month <span className="optional">Optional</span><input name="expiry" type="month" defaultValue={medicine?.expiry}/></label>
   </div>
   {editing&&<p className="hint">Change the quantity with “Set quantity” so each change is recorded with a reason.</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="primary" disabled={busy}>{busy?'Saving…':editing?'Save changes':'Add medicine'}</button></div>
  </form>
 </Dialog>;
}

function QuantityDialog({medicine,onClose,onSaved}){
 const [quantity,setQuantity]=useState(String(medicine.stock)),[reason,setReason]=useState(ADJUST_REASONS[0]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const n=Number(quantity),diff=Number.isInteger(n)?n-medicine.stock:0;
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  try{onSaved(await api(`medicines/${medicine.id}/stock`,{quantity:n,reason,expectedRev:medicine.rev||0},'PUT'),`Quantity of ${medicine.name} set to ${n}.`);}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title="Set quantity" description={label(medicine)} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <div className="form-row">
    <label>Current<input value={medicine.stock} readOnly tabIndex={-1}/></label>
    <label>New quantity<input type="number" min="0" step="1" required autoFocus value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
   </div>
   <label>Reason<select value={reason} onChange={e=>setReason(e.target.value)}>{ADJUST_REASONS.map(r=><option key={r}>{r}</option>)}</select></label>
   {Number.isInteger(n)&&diff!==0&&<p className="hint">{diff>0?`Adds ${diff}`:`Removes ${-diff}`} unit{Math.abs(diff)!==1?'s':''}.</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="primary" disabled={busy||!Number.isInteger(n)||n<0||diff===0}>{busy?'Saving…':'Save quantity'}</button></div>
  </form>
 </Dialog>;
}

function MovementsDialog({medicine,onClose}){
 const [moves,setMoves]=useState(null),[error,setError]=useState('');
 useEffect(()=>{api(`medicines/${medicine.id}/movements`).then(setMoves).catch(e=>setError(e.message));},[medicine.id]);
 return <Dialog title="Stock history" description={label(medicine)} onClose={onClose} wide>
  {error&&<div className="error" role="alert">{error}</div>}
  {!moves?<p className="muted" role="status">Loading…</p>:<div className="tablewrap"><table className="table compact"><thead><tr><th>When</th><th>Type</th><th className="num">Change</th><th className="num">After</th><th>Reason</th><th>By</th></tr></thead>
   <tbody>{[...moves].reverse().map(m=><tr key={m.id}><td className="nowrap">{date(m.at)}</td><td>{m.type}</td><td className={'num '+(m.change<0?'neg':'pos')}>{m.change>0?'+':''}{m.change}</td><td className="num">{m.to}</td><td>{m.reason}</td><td className="muted">{m.actor}</td></tr>)}</tbody></table></div>}
 </Dialog>;
}

function StockTab({medicines,onSaved,onImported,startImport,onImportClosed}){
 const manage=useCan()('medicines.manage');
 const [query,setQuery]=useState(''),[filter,setFilter]=useState('all'),[editing,setEditing]=useState(null),[setting,setSetting]=useState(null),[history,setHistory]=useState(null),[importing,setImporting]=useState(!!startImport),[busyId,setBusyId]=useState(''),[error,setError]=useState('');
 const q=query.trim().toLowerCase();
 const shown=medicines.filter(m=>(filter==='all'?m.active:filter==='low'?isLow(m):!m.active)&&label(m).toLowerCase().includes(q));
 const low=medicines.filter(isLow).length;
 const toggle=async m=>{setBusyId(m.id);setError('');try{onSaved(await api('medicines/'+m.id,{active:!m.active},'PATCH'),m.active?`${m.name} hidden from sales.`:`${m.name} available again.`);}catch(e){setError(e.message);}finally{setBusyId('');}};
 return <>
  {manage&&<div className="page-subactions"><button className="secondary" onClick={()=>setImporting(true)}><Icon name="upload" size={16}/>Import CSV</button><button className="primary" onClick={()=>setEditing('new')}><Icon name="plus" size={16}/>Add medicine</button></div>}
  {error&&<div className="error" role="alert">{error}</div>}
  <section className="card">
   <div className="toolbar">
    <div className="search"><Icon name="search" size={16}/><input aria-label="Search medicines" placeholder="Search by name, strength or form" value={query} onChange={e=>setQuery(e.target.value)}/></div>
    <div className="segmented" role="group" aria-label="Filter medicines">{[['all','In use'],['low',`Low stock (${low})`],['inactive','Inactive']].map(([k,t])=><button key={k} aria-pressed={filter===k} className={filter===k?'active':''} onClick={()=>setFilter(k)}>{t}</button>)}</div>
   </div>
   {!medicines.length?<Empty icon="pill" title="No medicines yet" detail={manage?'Import your pharmacy’s medicine list from a CSV file, or add medicines one by one.':'The pharmacist adds medicines to stock.'} action={manage?'Import CSV':undefined} onAction={()=>setImporting(true)}/>
   :<div className="tablewrap"><table className="table"><thead><tr><th>Medicine</th><th>Form</th><th className="num">Price</th><th className="num">In stock</th><th className="num">Reorder at</th><th>Expiry</th><th><span className="sr-only">Actions</span></th></tr></thead>
    <tbody>{shown.map(m=><tr key={m.id} className={m.active?'':'inactive'}>
     <td><strong>{m.name}</strong>{m.strength&&<span className="sub">{m.strength}</span>}</td>
     <td>{m.form}</td><td className="num">{money(m.price)}</td>
     <td className="num"><span className={isLow(m)?'stock-low':''}>{m.stock}</span>{isLow(m)&&<span className="badge badge-warning" style={{marginLeft:8}}>Low</span>}</td>
     <td className="num muted">{m.reorderLevel||'—'}</td><td className="nowrap">{m.expiry||<span className="muted">—</span>}</td>
     <td className="row-actions">{manage&&<><button className="ghost strong" onClick={()=>setSetting(m)}>Set quantity</button><button className="ghost" onClick={()=>setEditing(m)}>Edit</button></>}<button className="ghost" onClick={()=>setHistory(m)}>History</button>{manage&&<button className="ghost" disabled={busyId===m.id} onClick={()=>toggle(m)}>{m.active?'Deactivate':'Reactivate'}</button>}</td>
    </tr>)}</tbody></table>{!shown.length&&<p className="table-empty">No medicines in this view.</p>}</div>}
  </section>
  {editing&&<MedicineForm medicine={editing==='new'?null:editing} onClose={()=>setEditing(null)} onSaved={(m,msg)=>{setEditing(null);onSaved(m,msg);}}/>}
  {setting&&<QuantityDialog medicine={setting} onClose={()=>setSetting(null)} onSaved={(m,msg)=>{setSetting(null);onSaved(m,msg);}}/>}
  {history&&<MovementsDialog medicine={history} onClose={()=>setHistory(null)}/>}
  {importing&&manage&&<ImportDialog onClose={()=>{setImporting(false);onImportClosed?.();}} onDone={onImported}/>}
 </>;
}

// --- Sales ------------------------------------------------------------------------------------
function SellTab({medicines,patients,onSold,presetPatient}){
 const available=medicines.filter(m=>m.active&&m.stock>0);
 const blank=()=>({key:Math.random(),medicineId:'',quantity:'1'});
 const [patientId,setPatientId]=useState(presetPatient||''),[lines,setLines]=useState([blank()]),[method,setMethod]=useState('Cash'),[paid,setPaid]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState(null);
 const priced=lines.map(l=>{const m=medicines.find(x=>x.id===l.medicineId);const q=Number(l.quantity);return {...l,m,q,line:m&&Number.isInteger(q)&&q>0?Math.round(m.price*100)*q:0};});
 const totalPaisa=priced.reduce((s,l)=>s+l.line,0),total=totalPaisa/100;
 useEffect(()=>{setPaid(total?String(total):'');},[total]);
 const update=(key,changes)=>setLines(ls=>ls.map(l=>l.key===key?{...l,...changes}:l));
 const problems=priced.filter(l=>l.m&&(!(Number.isInteger(l.q)&&l.q>0)||l.q>l.m.stock));
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  try{
   const items=priced.filter(l=>l.m).map(l=>({medicineId:l.m.id,quantity:l.q}));
   const sale=await api('pharmacy/sales',{patientId:patientId||null,items});
   const amount=Number(paid);let payment=null;
   setReceipt({sale,payment:null});setLines([blank()]);setPatientId('');
   if(amount>0){
    // The sale is already saved; a failed payment is reported separately and can be recorded in Accounting.
    try{payment=await api('payments',{sourceType:'sale',sourceId:sale.id,amount,method});setReceipt({sale,payment});}
    catch(err){setError(`Sale ${sale.number} was recorded, but the payment was not: ${err.message} Record it from Accounting → Amounts due.`);}
   }
   onSold(`Sale ${sale.number} recorded${payment?` · ${money(payment.amount)} received`:''}.`);
  }catch(err){setError(err.message);}finally{setBusy(false);}
 };
 if(!medicines.length)return <section className="card"><Empty icon="pill" title="No medicines in stock" detail="Add or import medicines on the Stock tab before selling."/></section>;
 return <div className="grid-2-1">
  <form className="card form pad" onSubmit={submit}>
   <h2 className="card-title">New sale</h2>
   <label>Patient <span className="optional">Optional — leave empty for a walk-in sale</span>
    <select value={patientId} onChange={e=>setPatientId(e.target.value)}><option value="">Walk-in customer</option>{patients.map(p=><option key={p.id} value={p.id}>{p.name} · {p.mrn}</option>)}</select></label>
   <div className="tablewrap"><table className="table compact sale-lines"><thead><tr><th>Medicine</th><th className="num">Qty</th><th className="num">Amount</th><th><span className="sr-only">Remove</span></th></tr></thead>
    <tbody>{priced.map((l,i)=><tr key={l.key}>
     <td><select aria-label={`Medicine ${i+1}`} value={l.medicineId} required onChange={e=>update(l.key,{medicineId:e.target.value})}><option value="" disabled>Choose medicine</option>{available.filter(m=>m.id===l.medicineId||!lines.some(x=>x.medicineId===m.id)).map(m=><option key={m.id} value={m.id}>{label(m)} — {money(m.price)} ({m.stock} left)</option>)}</select>
      {l.m&&l.q>l.m.stock&&<span className="field-error">Only {l.m.stock} in stock</span>}</td>
     <td className="num"><input aria-label={`Quantity ${i+1}`} className="qty" type="number" min="1" step="1" required value={l.quantity} onChange={e=>update(l.key,{quantity:e.target.value})}/></td>
     <td className="num">{money(l.line/100)}</td>
     <td>{lines.length>1&&<button type="button" className="ghost" aria-label={`Remove line ${i+1}`} onClick={()=>setLines(ls=>ls.filter(x=>x.key!==l.key))}><Icon name="close" size={14}/></button>}</td>
    </tr>)}</tbody></table></div>
   <button type="button" className="secondary small" disabled={lines.length>=50||lines.length>=available.length} onClick={()=>setLines(ls=>[...ls,blank()])}><Icon name="plus" size={14}/>Add medicine</button>
   <div className="sale-total"><span>Total</span><strong>{money(total)}</strong></div>
   <div className="form-row">
    <label>Amount received now (Rs.)<input type="number" min="0" step="0.01" max={total||undefined} value={paid} onChange={e=>setPaid(e.target.value)}/></label>
    <label>Payment method<select value={method} onChange={e=>setMethod(e.target.value)}>{PAYMENT_METHODS.map(m=><option key={m}>{m}</option>)}</select></label>
   </div>
   {Number(paid)<total&&total>0&&<p className="hint">{money(total-Number(paid||0))} will show as due in Accounting.</p>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button className="primary" disabled={busy||!total||problems.length>0||Number(paid)>total}>{busy?'Saving…':'Complete sale'}</button></div>
  </form>
  <aside className="card pad" aria-live="polite">
   <h2 className="card-title">Last sale</h2>
   {!receipt?<p className="muted">The receipt summary appears here after a sale.</p>:<div className="receipt">
    <p><strong>{receipt.sale.number}</strong> · {date(receipt.sale.createdAt)}</p>
    <p className="muted">{receipt.sale.patientName||'Walk-in customer'}</p>
    <ul>{receipt.sale.items.map(i=><li key={i.medicineId}><span>{i.quantity} × {i.name}{i.strength?' '+i.strength:''}</span><span>{money(i.lineTotal)}</span></li>)}</ul>
    <p className="receipt-total"><span>Total</span><strong>{money(receipt.sale.total)}</strong></p>
    <p className="muted">{receipt.payment?`${money(receipt.payment.amount)} received by ${receipt.payment.method}`:'No payment recorded yet'}</p>
   </div>}
  </aside>
 </div>;
}

function SalesTab({refreshKey}){
 const [sales,setSales]=useState(null),[error,setError]=useState('');
 useEffect(()=>{api('pharmacy/sales').then(setSales).catch(e=>setError(e.message));},[refreshKey]);
 return <section className="card">
  {error&&<div className="error" role="alert">{error}</div>}
  {!sales?<p className="muted pad" role="status">Loading sales…</p>:!sales.length?<Empty icon="cart" title="No sales yet" detail="Completed sales appear here."/>
  :<div className="tablewrap"><table className="table"><thead><tr><th>Sale</th><th>Date</th><th>Customer</th><th>Items</th><th className="num">Total</th><th>By</th></tr></thead>
   <tbody>{sales.map(s=><tr key={s.id}><td><strong className="mono">{s.number}</strong></td><td className="nowrap">{date(s.createdAt)}</td><td>{s.patientName||<span className="muted">Walk-in</span>}</td><td>{s.items.map(i=>`${i.quantity} × ${i.name}`).join(', ')}</td><td className="num">{money(s.total)}</td><td className="muted">{s.actor}</td></tr>)}</tbody></table></div>}
 </section>;
}

export default function PharmacyPage({medicines,patients,onMedicineSaved,onReload,notify,tab:routeTab='stock',onTab,presetPatient}){
 const can=useCan(),[salesKey,setSalesKey]=useState(0);
 const tabs=[can('medicines.view')&&['stock','Stock'],can('sales.create')&&['sell','Sell'],can('sales.view')&&['sales','Sales history']].filter(Boolean);
 const wanted=routeTab==='import'?'stock':routeTab,tab=tabs.some(([k])=>k===wanted)?wanted:tabs[0]?.[0],setTab=onTab;
 const low=useMemo(()=>medicines.filter(isLow).length,[medicines]);
 return <>
  <PageHeader title="Pharmacy" description={`${medicines.filter(m=>m.active).length} medicines in use${low?` · ${low} at or below reorder level`:''}`}/>
  <Tabs label="Pharmacy sections" value={tab} onChange={setTab} tabs={tabs}/>
  {tab==='stock'&&<StockTab key={routeTab} startImport={routeTab==='import'} onImportClosed={()=>onTab('stock')} medicines={medicines} onSaved={onMedicineSaved} onImported={n=>{onReload();if(n)notify(`${n} medicine${n!==1?'s':''} imported.`);}}/>}
  {tab==='sell'&&<SellTab key={presetPatient||'sell'} presetPatient={presetPatient} medicines={medicines} patients={patients} onSold={msg=>{onReload();setSalesKey(k=>k+1);notify(msg);}}/>}
  {tab==='sales'&&<SalesTab refreshKey={salesKey}/>}
 </>;
}
