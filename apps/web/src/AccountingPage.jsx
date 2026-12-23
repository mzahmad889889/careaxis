import React,{useCallback,useEffect,useState} from 'react';
import {IconButton,api,Icon,Dialog,Empty,PageHeader,Tabs,TabPanel,money,date,todayISO,useCan} from './ui.jsx';
import {t} from './i18n.js';
import {useLoad} from './resources.js';
import {LoadGate,ErrorState,Skeleton,useDraft,useFormDraft,useResume,DraftNote,DraftStatus} from './states.jsx';
import {drafts} from './drafts.js';
import {inAllBranches} from './branch.js';
import {BranchTag} from './branches.jsx';
import {AccountingCharts} from './DashboardCharts.jsx';

const PAYMENT_METHODS=['Cash','Card','Bank transfer','Mobile wallet','Other'];
const EXPENSE_CATEGORIES=['Rent','Salaries','Supplies','Utilities','Maintenance','Marketing','Other'];
const monthStart=()=>todayISO().slice(0,8)+'01';
const daysAgo=n=>new Date(Date.parse(todayISO()+'T00:00:00Z')-n*86400000).toISOString().slice(0,10);
const RANGES=[['today','Today'],['7','Last 7 days'],['30','Last 30 days'],['90','Last 90 days'],['month','This month'],['custom','Custom']];
const sourceLabel=tx=>tx==='order'?t('Lab order'):tx==='visit'?t('Doctor fee'):tx==='charge'?t('Other charges'):tx==='dental'?t('Dental treatment'):t('Pharmacy sale');

function PaymentDialog({bill,onClose,onSaved}){
 const [amount,setAmount]=useState(String(bill.due)),[method,setMethod]=useState('Cash'),[noteText,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const draft=useDraft('payment:'+bill.id,{bill,amount,method,noteText},amount!==String(bill.due)||method!=='Cash'||!!noteText||!!error,d=>{setAmount(d.amount);setMethod(d.method);setNote(d.noteText);});
 const close=()=>{draft.done();onClose();};
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  try{const p=await api('payments',{sourceType:bill.sourceType,sourceId:bill.id,amount:Number(amount),method,note:noteText});draft.done();onSaved(p);}
  catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={t('Record payment')} description={`${sourceLabel(bill.sourceType)} ${bill.number}${bill.patientName?' · '+bill.patientName:''}`} onClose={close} busy={busy}>
  <form className="form" onSubmit={submit}>
   <DraftNote draft={draft} onDiscard={()=>{draft.again();setAmount(String(bill.due));setMethod('Cash');setNote('');}}/>
   <dl className="facts"><div><dt>{t('Bill total')}</dt><dd>{money(bill.total)}</dd></div><div><dt>{t('Due')}</dt><dd><strong>{money(bill.due)}</strong></dd></div></dl>
   <div className="form-row">
    <label>{t('Amount (Rs.)')}<input type="number" min="0.01" step="0.01" max={bill.due} required autoFocus value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    <label>{t('Method')}<select value={method} onChange={e=>setMethod(e.target.value)}>{PAYMENT_METHODS.map(m=><option key={m} value={m}>{t(m)}</option>)}</select></label>
   </div>
   <label>{t('Note')} <span className="optional">{t('Optional')}</span><input maxLength={200} value={noteText} onChange={e=>setNote(e.target.value)}/></label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={close} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||!(Number(amount)>0)||Number(amount)>bill.due}>{busy?t('Saving…'):t('Record payment')}</button></div>
  </form>
 </Dialog>;
}

function VoidDialog({title,description,path,onClose,onSaved}){
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{onSaved(await api(path,{reason}));}catch(err){setError(err.message);}finally{setBusy(false);}};
 return <Dialog title={title} description={description} onClose={onClose} busy={busy}>
  <form className="form" onSubmit={submit}>
   <p className="hint">{t('Voided records stay in the list for audit and no longer count in totals.')}</p>
   <label>{t('Reason')}<input required minLength={2} maxLength={200} autoFocus value={reason} onChange={e=>setReason(e.target.value)}/></label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="danger" disabled={busy||reason.trim().length<2}>{busy?t('Voiding…'):t('Void')}</button></div>
  </form>
 </Dialog>;
}

function ExpenseDialog({onClose,onSaved}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const form=useFormDraft('expense:new'),{draft,saved}=form;
 const close=()=>{draft.done();onClose();};
 const submit=async e=>{
  e.preventDefault();const f=Object.fromEntries(new FormData(e.currentTarget));
  setBusy(true);setError('');
  try{const x=await api('expenses',{...f,amount:Number(f.amount)});draft.done();onSaved(x);}catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={t('Add expense')} onClose={close} dirty={form.dirty} busy={busy}>
  <form key={form.key} className="form" onChange={form.capture} onSubmit={submit}>
   <DraftNote draft={draft} onDiscard={form.discard}/>
   <div className="form-row">
    <label>{t('Date')}<input name="date" type="date" required defaultValue={saved?.date||todayISO()} max={todayISO()}/></label>
    <label>{t('Category')}<select name="category" required defaultValue={saved?.category||''}><option value="" disabled>{t('Choose')}</option>{EXPENSE_CATEGORIES.map(c=><option key={c} value={c}>{t(c)}</option>)}</select></label>
   </div>
   <label>{t('Description')}<input name="description" defaultValue={saved?.description} required minLength={2} maxLength={200} autoComplete="off"/></label>
   <div className="form-row">
    <label>{t('Amount (Rs.)')}<input name="amount" defaultValue={saved?.amount} type="number" min="0.01" step="0.01" required/></label>
    <label>{t('Paid by')}<select name="method" defaultValue={saved?.method||'Cash'}>{PAYMENT_METHODS.map(m=><option key={m} value={m}>{t(m)}</option>)}</select></label>
   </div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><DraftStatus draft={draft}/><button type="button" className="secondary" onClick={close} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy}>{busy?t('Saving…'):t('Add expense')}</button></div>
  </form>
 </Dialog>;
}

function SummaryTab({onPay,onVoidBill,refreshKey}){
 const [preset,setPreset]=useState('custom'),[from,setFrom]=useState(monthStart()),[to,setTo]=useState(todayISO()),[data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[tries,setTries]=useState(0);
 const choose=p=>{setPreset(p);if(p==='today'){setFrom(todayISO());setTo(todayISO());}else if(p==='month'){setFrom(monthStart());setTo(todayISO());}else if(p!=='custom'){setFrom(daysAgo(Number(p)-1));setTo(todayISO());}};
 const valid=!!from&&!!to&&from<=to&&(Date.parse(to)-Date.parse(from))/86400000<=366;
 useEffect(()=>{
  if(!valid)return;let alive=true;setError('');setLoading(true);
  api(`accounting/summary?from=${from}&to=${to}&tzOffset=${new Date().getTimezoneOffset()}`).then(x=>{if(alive)setData(x);}).catch(e=>{if(alive){setError(e.message);setData(null);}}).finally(()=>{if(alive)setLoading(false);});
  return()=>{alive=false;};
 },[from,to,valid,refreshKey,tries]);
 return <>
  <div className="toolbar card range-bar viz-filter">
   <div className="segmented scroll" role="group" aria-label={t('Date range')}>{RANGES.map(([k,tx])=><button key={k} type="button" aria-pressed={preset===k} className={preset===k?'active':''} onClick={()=>choose(k)}>{t(tx)}</button>)}</div>
   {preset==='custom'&&<div className="range-inputs"><label>{t('From')}<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label><label>{t('To')}<input type="date" value={to} min={from} max={todayISO()} onChange={e=>setTo(e.target.value)}/></label></div>}
   {!valid&&<span className="field-error" role="alert">{t('Choose a range of up to one year, with the start before the end.')}</span>}
  </div>
  {!data?error?<section className="card"><ErrorState title={t('The accounting summary could not be loaded')} error={error} busy={loading} onRetry={()=>setTries(n=>n+1)}/></section>:<Skeleton kind="kpis"/>:<div className={loading||!valid?'viz-loading':''}>
   <div className="kpis">
    <div className="kpi"><span>{t('Billed')}</span><strong>{money(data.income.total)}</strong><small>{t('Lab {lab} · Pharmacy {pharmacy} · Doctor fees {doctor} · Dental {dental} · Other {services}',{lab:money(data.income.lab),pharmacy:money(data.income.pharmacy),doctor:money(data.income.doctor||0),dental:money(data.income.dental||0),services:money(data.income.services||0)})}</small></div>
    <div className="kpi"><span>{t('Received')}</span><strong>{money(data.received.total)}</strong><small>{t('Payments recorded in range')}</small></div>
    <div className="kpi"><span>{t('Expenses')}</span><strong>{money(data.expenses.total)}</strong><small>{t('Recorded in range')}</small></div>
    <div className="kpi"><span>{t('Net cash')}</span><strong className={data.net<0?'neg':''}>{money(data.net)}</strong><small>{t('Received − expenses')}</small></div>
    <div className="kpi warn"><span>{t('Amounts due')}</span><strong>{money(data.outstanding.total)}</strong><small>{t('All unpaid bills, any date')}</small></div>
    <div className="kpi"><span>{t('Retail price')}</span><strong>{money(data.medicineSales.retail)}</strong><small>{t('Purchase price of the medicines sold in range')}</small></div>
    <div className="kpi"><span>{t('Sell price')}</span><strong>{money(data.medicineSales.sell)}</strong><small>{t('Charged for them, after discounts')}</small></div>
    <div className={'kpi'+(data.medicineSales.profit<0?' warn':'')}><span>{t('Profit')}</span><strong className={data.medicineSales.profit<0?'neg':''}>{money(data.medicineSales.profit)}</strong><small>{t('Sell price − retail price')}</small></div>
   </div>
   <section className="stock-income" aria-labelledby="stock-income-h">
    <h2 id="stock-income-h" className="card-title">{t('Stock income')}</h2>
    <div className="kpis">
     <div className="kpi"><span>{t('Stock sold')}</span><strong>{money(data.stock.sold)}</strong><small>{t('{n} units sold in range',{n:data.stock.soldUnits})}</small></div>
     <div className="kpi"><span>{t('Stock in hand, at sell price')}</span><strong>{money(data.stock.sellValue)}</strong><small>{t('{n} units of {m} medicines, now',{n:data.stock.units,m:data.stock.medicines})}</small></div>
     <div className="kpi"><span>{t('Stock in hand, at retail price')}</span><strong>{money(data.stock.retailValue)}</strong><small>{data.stock.expired?t('Before discounts. Leaves out {n} expired medicines.',{n:data.stock.expired}):t('Before discounts')}</small></div>
     <div className={'kpi'+(data.stock.profit<0?' warn':'')}><span>{t('Total stock income (profit)')}</span><strong className={data.stock.profit<0?'neg':''}>{money(data.stock.profit)}</strong><small>{t('Stock in hand: sell price − retail price')}</small></div>
    </div>
   </section>
   {data.byBranch?.length>1&&<section className="card branch-totals">
    <div className="card-head"><h2 className="card-title">{t('By branch')}</h2></div>
    <div className="tablewrap"><table className="table compact"><thead><tr><th>{t('Branch')}</th><th className="num">{t('Billed')}</th><th className="num">{t('Received')}</th><th className="num">{t('Expenses')}</th><th className="num">{t('Net cash')}</th></tr></thead>
     <tbody>{data.byBranch.map(b=><tr key={b.id}><td><strong>{b.name}</strong></td><td className="num">{money(b.income)}</td><td className="num">{money(b.received)}</td><td className="num">{money(b.expenses)}</td><td className={'num '+(b.received-b.expenses<0?'neg':'')}>{money(b.received-b.expenses)}</td></tr>)}</tbody></table></div>
   </section>}
   <AccountingCharts data={data}/>
   <section className="card">
    <div className="card-head"><h2 className="card-title">{t('Amounts due')}</h2><span className="toolbar-note">{t('Oldest first')}{data.outstanding.items.length===50?' · '+t('first 50 shown'):''}</span></div>
    {!data.outstanding.items.length?<p className="table-empty">{t('Nothing is due. All bills are fully paid.')}</p>
    :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Bill')}</th><th>{t('Type')}</th><th>{t('Patient')}</th><th>{t('Date')}</th><th className="num">{t('Total')}</th><th className="num">{t('Due')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
     <tbody>{data.outstanding.items.map(b=><tr key={b.sourceType+b.id}><td><strong className="mono">{b.number}</strong><BranchTag record={b}/></td><td>{sourceLabel(b.sourceType)}</td><td>{b.patientName||<span className="muted">{t('Walk-in')}</span>}</td><td className="nowrap">{date(b.createdAt)}</td><td className="num">{money(b.total)}</td><td className="num"><strong>{money(b.due)}</strong></td><td className="row-actions">{onPay&&<button className="ghost strong" onClick={()=>onPay(b)}>{t('Record payment')}</button>}{onVoidBill&&b.sourceType==='visit'&&b.due===b.total&&<IconButton icon="xcircle" tone="danger" label={t('Void fee bill {number}',{number:b.number})} onClick={()=>onVoidBill(b)}/>}</td></tr>)}</tbody></table></div>}
   </section>
   <section className="card">
    <div className="card-head"><h2 className="card-title">{t('Daily totals')}</h2></div>
    {!data.daily.length?<p className="table-empty">{t('No activity in this range.')}</p>
    :<div className="tablewrap"><table className="table compact"><thead><tr><th>{t('Date')}</th><th className="num">{t('Billed')}</th><th className="num">{t('Received')}</th><th className="num">{t('Expenses')}</th><th className="num">{t('Net cash')}</th></tr></thead>
     <tbody>{data.daily.map(d=><tr key={d.date}><td className="nowrap">{d.date}</td><td className="num">{money(d.income)}</td><td className="num">{money(d.received)}</td><td className="num">{money(d.expenses)}</td><td className={'num '+(d.received-d.expenses<0?'neg':'')}>{money(d.received-d.expenses)}</td></tr>)}</tbody></table></div>}
   </section>
  </div>}
 </>;
}

function RecordsTab({kind,refreshKey,onVoid,onAdd}){
 const load=useLoad(()=>api(kind),[kind],refreshKey),rows=load.data,payments=kind==='payments';
 return <section className="card">
  {onAdd&&<div className="card-head"><h2 className="card-title">{t('Expenses')}</h2><button className="primary" onClick={onAdd}><Icon name="plus" size={16}/>{t('Add expense')}</button></div>}
  <LoadGate load={load} card={false} title={payments?t('Payments could not be loaded'):t('Expenses could not be loaded')}>{()=>!rows.length?<Empty icon="wallet" title={payments?t('No payments yet'):t('No expenses yet')} detail={payments?t('Payments recorded from Amounts due or at a pharmacy sale appear here.'):t('Record rent, salaries, supplies and other costs here.')} action={onAdd?t('Add expense'):undefined} onAction={onAdd}/>
  :<div className="tablewrap"><table className="table"><thead><tr><th>{t('Date')}</th>{payments?<><th>{t('Bill')}</th><th>{t('Patient')}</th></>:<><th>{t('Category')}</th><th>{t('Description')}</th></>}<th>{t('Method')}</th><th className="num">{t('Amount')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Actions')}</span></th></tr></thead>
   <tbody>{rows.map(r=><tr key={r.id} className={r.status==='Voided'?'inactive':''}>
    <td className="nowrap">{payments?date(r.at):r.date}<BranchTag record={r}/></td>
    {payments?<><td><span className="mono">{r.sourceNumber}</span><span className="sub">{sourceLabel(r.sourceType)}</span></td><td>{r.patientName||<span className="muted">{t('Walk-in')}</span>}</td></>:<><td>{t(r.category)}</td><td>{r.description}</td></>}
    <td>{t(r.method)}</td><td className="num">{money(r.amount)}</td>
    <td>{r.status==='Voided'?<span className="badge badge-neutral" title={r.voidReason}>{t('Voided')}</span>:<span className="badge badge-success">{t('Recorded')}</span>}{r.status==='Voided'&&<span className="sub">{r.voidReason}</span>}</td>
    <td className="row-actions">{r.status==='Recorded'&&onVoid&&<IconButton icon="xcircle" tone="danger" label={t('Void')} onClick={()=>onVoid(r)}/>}</td>
   </tr>)}</tbody></table></div>}</LoadGate>
 </section>;
}

export default function AccountingPage({notify,tab='summary',onTab:setTab,refreshKey=0}){
 const can=useCan(),[changes,setKey]=useState(0),key=changes+refreshKey,[paying,setPaying]=useState(null),[voiding,setVoiding]=useState(null),[addingExpense,setAddingExpense]=useState(false);
 const tabs=[can('accounting.view')&&['summary','Summary'],can('payments.view')&&['payments','Payments'],can('expenses.manage')&&['expenses','Expenses']].filter(Boolean);
 const shown=tabs.some(([k])=>k===tab)?tab:tabs[0]?.[0];
 const changed=useCallback(msg=>{setKey(k=>k+1);notify(msg);},[notify]);
 useResume('expense:new',()=>can('expenses.manage')&&setAddingExpense(true));
 useResume('payment:',id=>{if(can('payments.record'))drafts.load('payment:'+id).then(d=>{if(d)setPaying(d.data.bill);});});
 return <>
  <PageHeader title={t('Accounting')} description={t('Billing from lab orders, pharmacy sales and doctor fees, payments received, and expenses.')}/>
  <Tabs id="accounting" label={t('Accounting sections')} value={shown} onChange={setTab} tabs={tabs.map(([k,l])=>[k,t(l)])}/>
  <TabPanel id="accounting" value={shown}>
  {shown==='summary'&&<SummaryTab refreshKey={key} onPay={can('payments.record')?setPaying:undefined} onVoidBill={can('payments.void')?b=>setVoiding({kind:'visits',record:{id:b.id,amount:b.total,sourceNumber:b.number}}):undefined}/>}
  {shown==='payments'&&<RecordsTab kind="payments" refreshKey={key} onVoid={can('payments.void')?r=>setVoiding({kind:'payments',record:r}):undefined}/>}
  {shown==='expenses'&&<RecordsTab kind="expenses" refreshKey={key} onVoid={r=>setVoiding({kind:'expenses',record:r})} onAdd={inAllBranches()?undefined:()=>setAddingExpense(true)}/>}
  </TabPanel>
  {paying&&<PaymentDialog bill={paying} onClose={()=>setPaying(null)} onSaved={p=>{setPaying(null);changed(t('{amount} received for {number}.',{amount:money(p.amount),number:p.sourceNumber}));}}/>}
  {voiding&&<VoidDialog title={voiding.kind==='payments'?t('Void payment'):voiding.kind==='visits'?t('Void fee bill'):t('Void expense')} description={`${money(voiding.record.amount)} · ${voiding.kind==='expenses'?voiding.record.description:voiding.record.sourceNumber}`} path={`${voiding.kind}/${voiding.record.id}/void`} onClose={()=>setVoiding(null)} onSaved={()=>{setVoiding(null);changed(voiding.kind==='payments'?t('Payment voided. The amount is due again.'):voiding.kind==='visits'?t('Fee bill voided.'):t('Expense voided.'));}}/>}
  {addingExpense&&<ExpenseDialog onClose={()=>setAddingExpense(false)} onSaved={e=>{setAddingExpense(false);changed(t('Expense of {amount} added.',{amount:money(e.amount)}));}}/>}
 </>;
}
