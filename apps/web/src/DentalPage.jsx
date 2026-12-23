import React,{useEffect,useState} from 'react';
import {api,Icon,IconButton,Dialog,Empty,PageHeader,Tabs,TabPanel,money,useCan} from './ui.jsx';
import {t} from './i18n.js';
import {SearchField,NoMatch,useDraft,useResume,DraftNote,DraftStatus} from './states.jsx';

/** How a treatment is priced, as shown in lists: Rs. 3,000, Rs. 7,000–12,000, or its options. */
export const priceText=x=>x.options?.length?x.options.map(o=>`${o.name} ${money(o.price)}`).join(' · '):x.minPrice!=null?`${money(x.minPrice)}–${money(x.maxPrice).replace('Rs. ','')}`:x.price===0?t('Free'):money(x.price);

function TreatmentForm({treatment,onClose,onSaved}){
 const editing=!!treatment?.id,src=treatment||{kind:'treatment',options:[]};
 const first=()=>({name:src.name||'',kind:src.kind||'treatment',mode:src.options?.length?'options':src.minPrice!=null?'range':'fixed',price:src.price??'',originalPrice:src.originalPrice??'',minPrice:src.minPrice??'',maxPrice:src.maxPrice??'',perUnit:!!src.perUnit,unit:src.unit||'',description:src.description||'',options:(src.options||[]).map(o=>({...o,price:String(o.price),originalPrice:o.originalPrice??''}))});
 const [f,setF]=useState(first);
 const [busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState('');
 const set=(k,v)=>{setDirty(true);setF(p=>({...p,[k]:v}));};
 const draft=useDraft(editing?`dental:edit:${treatment.id}:${treatment.updatedAt||''}`:'dental:new:'+src.kind,f,dirty,d=>{setF(d);setDirty(true);});
 const close=()=>{draft.done();onClose();};
 const num=v=>v===''?null:Number(v);
 const submit=async e=>{
  e.preventDefault();setBusy(true);setError('');
  const body={name:f.name,kind:f.kind,perUnit:f.perUnit,unit:f.perUnit?f.unit:'',description:f.description,
   ...(f.mode==='fixed'?{price:num(f.price),originalPrice:num(f.originalPrice),minPrice:null,maxPrice:null,options:[]}:f.mode==='range'?{price:null,originalPrice:null,minPrice:num(f.minPrice),maxPrice:num(f.maxPrice),options:[]}:{price:null,originalPrice:null,minPrice:null,maxPrice:null,options:f.options.map(o=>({...(o.id?{id:o.id}:{}),name:o.name,price:num(o.price),originalPrice:num(o.originalPrice)}))})};
  try{const x=editing?await api('dental/treatments/'+treatment.id,body,'PATCH'):await api('dental/treatments',body);draft.done();onSaved(x,editing?t('Treatment updated.'):f.kind==='package'?t('Package added.'):t('Treatment added.'));}catch(err){setError(err.message);}finally{setBusy(false);}
 };
 return <Dialog title={editing?t('Edit {name}',{name:treatment.name}):f.kind==='package'?t('Add package'):t('Add treatment')} onClose={close} dirty={dirty} busy={busy} wide>
  <form className="form" onSubmit={submit}>
   <DraftNote draft={draft} onDiscard={()=>{draft.again();setF(first());setDirty(false);}}/>
   <div className="form-row"><label>{f.kind==='package'?t('Package name'):t('Treatment name')}<input required minLength={2} maxLength={80} value={f.name} onChange={e=>set('name',e.target.value)}/></label>
    <label>{t('Type')}<select value={f.kind} onChange={e=>set('kind',e.target.value)}><option value="treatment">{t('Treatment')}</option><option value="package">{t('Package')}</option></select></label></div>
   <label>{t('Description')} <span className="optional">{t('Optional')}</span><input maxLength={120} value={f.description} onChange={e=>set('description',e.target.value)}/></label>
   <fieldset className="segmented-field"><legend>{t('Pricing')}</legend><div className="segmented" role="group">{[['fixed','One price'],['range','Price range'],['options','Options']].map(([k,l])=><button type="button" key={k} aria-pressed={f.mode===k} className={f.mode===k?'active':''} onClick={()=>set('mode',k)}>{t(l)}</button>)}</div></fieldset>
   {f.mode==='fixed'&&<div className="form-row"><label>{t('Price (Rs.)')}<input type="number" min={0} step={1} required value={f.price} onChange={e=>set('price',e.target.value)}/></label><label>{t('Earlier price (Rs.)')} <span className="optional">{t('Shows the saving')}</span><input type="number" min={0} step={1} value={f.originalPrice} onChange={e=>set('originalPrice',e.target.value)}/></label></div>}
   {f.mode==='range'&&<div className="form-row"><label>{t('Lowest price (Rs.)')}<input type="number" min={0} step={1} required value={f.minPrice} onChange={e=>set('minPrice',e.target.value)}/></label><label>{t('Highest price (Rs.)')}<input type="number" min={0} step={1} required value={f.maxPrice} onChange={e=>set('maxPrice',e.target.value)}/></label></div>}
   {f.mode==='options'&&<>{f.options.map((o,i)=><div key={i} className="form-row align-end"><label>{t('Option')}<input required maxLength={40} value={o.name} onChange={e=>set('options',f.options.map((x,j)=>j===i?{...x,name:e.target.value}:x))}/></label><label>{t('Price (Rs.)')}<input type="number" min={0} step={1} required value={o.price} onChange={e=>set('options',f.options.map((x,j)=>j===i?{...x,price:e.target.value}:x))}/></label><label>{t('Earlier price (Rs.)')}<input type="number" min={0} step={1} value={o.originalPrice} onChange={e=>set('options',f.options.map((x,j)=>j===i?{...x,originalPrice:e.target.value}:x))}/></label><button type="button" className="ghost icon" aria-label={t('Remove option {n}',{n:i+1})} onClick={()=>set('options',f.options.filter((_,j)=>j!==i))}><Icon name="close" size={14}/></button></div>)}
    <button type="button" className="secondary small" disabled={f.options.length>=6} onClick={()=>set('options',[...f.options,{name:'',price:'',originalPrice:''}])}><Icon name="plus" size={14}/>{t('Add option')}</button></>}
   <div className="form-row align-end"><label className="check-label"><input type="checkbox" checked={f.perUnit} onChange={e=>set('perUnit',e.target.checked)}/>{t('Priced per tooth or unit')}</label>{f.perUnit&&<label>{t('Unit name')}<input maxLength={20} value={f.unit} onChange={e=>set('unit',e.target.value)} placeholder={t('e.g. tooth')}/></label>}</div>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><DraftStatus draft={draft}/><button type="button" className="secondary" onClick={close} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy}>{busy?t('Saving…'):editing?t('Save changes'):f.kind==='package'?t('Add package'):t('Add treatment')}</button></div>
  </form>
 </Dialog>;
}

export default function DentalPage({treatments,onSaved,onSell,startAdding=false,onAddClosed}){
 const manage=useCan()('users.manage');
 const [editing,setEditing]=useState(null),[busyId,setBusyId]=useState(''),[error,setError]=useState(''),[queries,setQueries]=useState({treatment:'',package:''}),[tab,setTab]=useState('treatment');
 // Each tab keeps its own search, so switching never hides rows because of the other tab's search.
 const query=queries[tab],setQuery=v=>setQueries(s=>({...s,[tab]:v})),packages=tab==='package';
 const q=query.trim().toLowerCase(),shown=treatments.filter(x=>(x.name+' '+x.description).toLowerCase().includes(q));
 // Opened from the sidebar's Add treatment link; closing returns to the list address.
 useEffect(()=>{if(startAdding&&manage)setEditing({kind:'treatment'});},[startAdding,manage]);
 // Reopen the form that was open when the session ended.
 useResume('dental:new:',kind=>manage&&setEditing({kind}));
 useResume('dental:edit:',rest=>{const x=treatments.find(y=>rest.startsWith(y.id+':'));if(manage&&x)setEditing(x);});
 const close=()=>{setEditing(null);if(startAdding)onAddClosed?.();};
 const saved=(x,m)=>{close();setError('');onSaved(x,m);};
 const toggle=async x=>{setBusyId(x.id);setError('');try{saved(await api('dental/treatments/'+x.id,{active:!x.active},'PATCH'),x.active?t('{name} switched off.',{name:x.name}):t('{name} switched on.',{name:x.name}));}catch(e){setError(e.message);}finally{setBusyId('');}};
 const group=(kind,title)=>{const rows=shown.filter(x=>x.kind===kind);return <section className="card"><div className="card-head"><h2 className="card-title">{title}</h2>{manage&&<button className="secondary small" onClick={()=>setEditing({kind})}><Icon name="plus" size={14}/>{kind==='package'?t('Add package'):t('Add treatment')}</button>}</div>
  {!rows.length?q?<NoMatch title={kind==='package'?t('No packages found'):t('No treatments found')} query={query.trim()} onClear={()=>setQuery('')}/>:<Empty icon="tooth" title={kind==='package'?t('No packages yet'):t('No treatments yet')} detail={kind==='package'?t('Add offers that combine several treatments at one price.'):t('Add the treatments your dental clinic offers, with prices.')} action={manage?kind==='package'?t('Add package'):t('Add treatment'):undefined} onAction={()=>setEditing({kind})}/>:<div className="tablewrap"><table className="table"><thead><tr><th>{kind==='package'?t('Package'):t('Treatment')}</th><th className="num">{t('Price')}</th><th className="num">{t('Earlier price')}</th><th>{t('Status')}</th>{manage&&<th><span className="sr-only">{t('Actions')}</span></th>}</tr></thead>
   <tbody>{rows.map(x=><tr key={x.id} className={x.active?'':'inactive'}><td><strong>{x.name}</strong>{(x.description||x.perUnit)&&<span className="sub">{[x.description,x.perUnit&&t('per {unit}',{unit:x.unit||t('unit')})].filter(Boolean).join(' · ')}</span>}</td>
    <td className="num"><strong>{priceText(x)}</strong>{x.minPrice!=null&&<span className="sub">{t('Staff enter the price')}</span>}</td>
    <td className="num">{x.originalPrice?<s className="muted">{money(x.originalPrice)}</s>:x.options?.some(o=>o.originalPrice)?<s className="muted">{x.options.map(o=>money(o.originalPrice)).join(' · ')}</s>:<span className="muted">—</span>}</td>
    <td><span className={'badge '+(x.active?'badge-success':'badge-neutral')}>{x.active?t('Active'):t('Off')}</span></td>
    {manage&&<td className="row-actions"><IconButton icon="edit" label={t('Edit {name}',{name:x.name})} onClick={()=>setEditing(x)}/>{x.active?<IconButton icon="ban" tone="danger" label={t('Switch off {name}',{name:x.name})} disabled={busyId===x.id} onClick={()=>toggle(x)}/>:<IconButton icon="restore" tone="primary" label={t('Switch on {name}',{name:x.name})} disabled={busyId===x.id} onClick={()=>toggle(x)}/>}</td>}
   </tr>)}</tbody></table></div>}</section>;};
 return <>
  <PageHeader title={t('Dental')} description={t('Treatments and prices. Bill them on Sell medicines for patients whose doctor is a dentist.')}>{onSell&&<button className="secondary" onClick={onSell}><Icon name="cart" size={16}/>{t('Bill a treatment')}</button>}{manage&&<button className="primary" onClick={()=>setEditing({kind:tab})}><Icon name="plus" size={16}/>{tab==='package'?t('Add package'):t('Add treatment')}</button>}</PageHeader>
  {treatments.length>0&&<Tabs id="dental" label={t('Treatments and packages')} value={tab} onChange={setTab} tabs={[['treatment',t('Treatments'),treatments.filter(x=>x.kind==='treatment').length],['package',t('Packages'),treatments.filter(x=>x.kind==='package').length]]}/>}
  {error&&<div className="error" role="alert">{error}</div>}
  {!treatments.length?<Empty icon="doctor" title={t('No treatments yet')} detail={t('Add the treatments your dental clinic offers, with prices.')} action={manage?t('Add treatment'):undefined} onAction={()=>setEditing({})}/>
  :<TabPanel id="dental" value={tab}><div className="toolbar card"><SearchField key={tab} label={packages?t('Search packages'):t('Search treatments')} value={query} onChange={setQuery}/></div>{group(tab,packages?t('Packages'):t('Treatments'))}</TabPanel>}
  <p className="hint">{t('Offers such as 10% off bridges of 3+ units are given as a discount on the bill.')}</p>
  {editing&&<TreatmentForm treatment={editing.id?editing:editing.kind?{kind:editing.kind,options:[]}:null} onClose={close} onSaved={saved}/>}
 </>;
}
