import React,{useState} from 'react';
import {api,Icon,Empty,date} from './ui.jsx';
import {t} from './i18n.js';
import {useLoad} from './resources.js';
import {LoadGate,useDraft,DraftNote,DraftStatus} from './states.jsx';

// FDI tooth chart, drawn as the dentist faces the patient: patient's right on the left.
const ADULT=[[18,17,16,15,14,13,12,11],[21,22,23,24,25,26,27,28],[48,47,46,45,44,43,42,41],[31,32,33,34,35,36,37,38]];
const CHILD=[[55,54,53,52,51],[61,62,63,64,65],[85,84,83,82,81],[71,72,73,74,75]];
// Surfaces drawn the way the chart faces: buccal toward the outside of each jaw, mesial toward the midline.
const POLYS={top:'0,0 24,0 16,8 8,8',bottom:'0,24 24,24 16,16 8,16',left:'0,0 8,8 8,16 0,24',right:'24,0 16,8 16,16 24,24',center:'8,8 16,8 16,16 8,16'};
const layout=n=>{const q=Math.floor(Number(n)/10),upper=[1,2,5,6].includes(q),patientRight=[1,4,5,8].includes(q);return {top:upper?'B':'L',bottom:upper?'L':'B',left:patientRight?'D':'M',right:patientRight?'M':'D',center:'O'};};
/** Surface names for a tooth: front teeth have incisal and labial surfaces, upper teeth a palatal one. */
export const surfaceName=(n,s)=>{const front=Number(n)%10<=3,upper=[1,2,5,6].includes(Math.floor(Number(n)/10));return {M:'Mesial',D:'Distal',O:front?'Incisal':'Occlusal',B:front?'Labial':'Buccal',L:upper?'Palatal':'Lingual'}[s];};
const surfClass=c=>c?'surf-'+c.toLowerCase():'';
function Surfaces({n,surfaces,size=20,onPick,label}){
 const map=layout(n);
 return <svg viewBox="0 0 24 24" width={size} height={size} className="tooth-surfaces" role={onPick?'group':undefined} aria-label={label} aria-hidden={onPick?undefined:'true'}>{Object.entries(POLYS).map(([pos,pts])=>{const s=map[pos];return <polygon key={pos} points={pts} className={surfClass(surfaces?.[s])} onClick={onPick?()=>onPick(s):undefined}>{onPick&&<title>{t(surfaceName(n,s))}</title>}</polygon>;})}</svg>;
}
const statusClass=s=>'tooth-'+String(s||'Healthy').toLowerCase().replace(/[^a-z]+/g,'-');
/** "36, 37" or "36 37" → ['36','37']; null when anything is not an FDI tooth number. */
export function teethFrom(text){
 const parts=String(text||'').split(/[\s,]+/).filter(Boolean);
 return parts.every(p=>/^([1-4][1-8]|[5-8][1-5])$/.test(p))&&new Set(parts).size===parts.length&&parts.length<=32?parts:null;
}

export default function DentalChart({patient,notify}){
 const load=useLoad(()=>api(`patients/${patient.id}/dental`),[patient.id]),data=load.data,setData=load.setData;
 const [error,setError]=useState(null),[set,setSet]=useState('adult'),[tooth,setTooth]=useState('');
 const [status,setStatus]=useState('Healthy'),[surfaces,setSurfaces]=useState({}),[toothNote,setToothNote]=useState(''),[busy,setBusy]=useState(false);
 const emptyNote={treatment:'',teeth:'',note:''},[note,setNote]=useState(emptyNote);
 const draft=useDraft('dental-note:'+patient.id,note,!!(note.treatment||note.teeth||note.note),setNote);
 if(!data)return <LoadGate load={load} title={t('The dental record could not be loaded')}/>;
 // A failed save is explained inside the form it belongs to, not above the chart where it can be off screen.
 const problem=form=>error?.form===form&&<div className="error" role="alert">{error.text}</div>;
 const pick=n=>{setError(null);const s=String(n),cur=data.teeth[s];setTooth(s);setStatus(cur?.status||'Healthy');setSurfaces(cur?.surfaces||{});setToothNote(cur?.note||'');};
 const saveTooth=async e=>{e.preventDefault();setBusy(true);setError(null);try{const r=await api(`patients/${patient.id}/dental/teeth/${tooth}`,{status,surfaces,note:toothNote},'PUT');setData(d=>({...d,teeth:r.teeth}));load.retry();notify(t('Tooth {n} saved.',{n:tooth}));}catch(err){setError({form:'tooth',text:err.message});}finally{setBusy(false);}};
 const teethList=teethFrom(note.teeth);
 const saveNote=async e=>{e.preventDefault();if(!teethList)return;setBusy(true);setError(null);try{await api(`patients/${patient.id}/dental/notes`,{treatment:note.treatment,teeth:teethList,note:note.note});draft.again();setNote(emptyNote);load.retry();notify(t('Treatment note saved.'));}catch(err){setError({form:'note',text:err.message});}finally{setBusy(false);}};
 const rows=set==='adult'?ADULT:CHILD;
 const Tooth=({n})=>{const s=data.teeth[String(n)];return <button type="button" className={'tooth '+statusClass(s?.status)+(tooth===String(n)?' selected':'')} aria-pressed={tooth===String(n)} aria-label={t('Tooth {n}: {status}',{n,status:t(s?.status||'Healthy')})+(s?.surfaces&&Object.keys(s.surfaces).length?' · '+Object.entries(s.surfaces).map(([k,v])=>t(surfaceName(n,k))+' '+t(v)).join(', '):'')} title={s?.note||''} onClick={()=>pick(n)}><span>{n}</span><Surfaces n={n} surfaces={s?.surfaces}/></button>;};
 const cycle=s=>{if(!data.canEdit)return;const order=['',...data.surfaceConditions],next=order[(order.indexOf(surfaces[s]||'')+1)%order.length];setSurfaces(v=>{const o={...v};if(next)o[s]=next;else delete o[s];return o;});};
 const used=[...new Set(Object.values(data.teeth).map(x=>x.status))];
 return <div className="dental-record">
  {load.error&&<LoadGate load={load} title={t('The dental record could not be refreshed')}/>}
  {!data.dentist&&<p className="callout">{t('This patient is not assigned to a dentist. Assign a dentist to record the tooth chart and notes.')}</p>}
  <section className="card pad">
   <div className="card-head-inline"><h2 className="card-title">{t('Tooth chart')}</h2><div className="segmented scroll" role="group" aria-label={t('Teeth')}>{[['adult','Adult (11–48)'],['child','Milk teeth (51–85)']].map(([k,l])=><button key={k} type="button" aria-pressed={set===k} className={set===k?'active':''} onClick={()=>setSet(k)}>{t(l)}</button>)}</div></div>
   <div className="tooth-chart" role="group" aria-label={t('Tooth chart')}>
    <div className="jaw"><span className="side">{t('Right')}</span><div className="quad">{rows[0].map(n=><Tooth key={n} n={n}/>)}</div><div className="quad">{rows[1].map(n=><Tooth key={n} n={n}/>)}</div><span className="side">{t('Left')}</span></div>
    <div className="jaw lower"><span className="side"/><div className="quad">{rows[2].map(n=><Tooth key={n} n={n}/>)}</div><div className="quad">{rows[3].map(n=><Tooth key={n} n={n}/>)}</div><span className="side"/></div>
   </div>
   {(used.length>0||Object.values(data.teeth).some(x=>x.surfaces))&&<div className="tooth-legend">{used.map(s=><span key={s}><i className={'tooth '+statusClass(s)}/>{t(s)}</span>)}{data.surfaceConditions.map(c=><span key={c}><i className={'surf-key '+surfClass(c)}/>{t('Surface: {c}',{c:t(c)})}</span>)}</div>}
   {tooth&&<form className="form tooth-form" onSubmit={saveTooth}>
    <h3>{t('Tooth {n}',{n:tooth})}</h3>
    <div className="form-row"><label>{t('Status')}<select value={status} disabled={!data.canEdit} onChange={e=>setStatus(e.target.value)}>{data.statuses.map(s=><option key={s} value={s}>{t(s)}</option>)}</select></label>
     <label>{t('Note')} <span className="optional">{t('Optional')}</span><input maxLength={200} disabled={!data.canEdit} value={toothNote} onChange={e=>setToothNote(e.target.value)}/></label></div>
    <div className="surface-editor"><Surfaces n={tooth} surfaces={surfaces} size={112} onPick={data.canEdit?cycle:undefined} label={t('Surfaces of tooth {n}',{n:tooth})}/>
     <div className="surface-list">{['M','O','D','B','L'].map(s=><label key={s}>{t(surfaceName(tooth,s))}<select value={surfaces[s]||''} disabled={!data.canEdit} onChange={e=>{const v=e.target.value;setSurfaces(o=>{const x={...o};if(v)x[s]=v;else delete x[s];return x;});}}><option value="">{t('Healthy')}</option>{data.surfaceConditions.map(c=><option key={c} value={c}>{t(c)}</option>)}</select></label>)}</div></div>
    {data.canEdit&&<p className="hint">{t('Click a surface to change it: healthy, decayed, filled, fractured.')}</p>}
    {data.teeth[tooth]?.at&&<p className="hint">{t('Last changed {date} by {user}',{date:date(data.teeth[tooth].at),user:data.teeth[tooth].by})}</p>}
    {problem('tooth')}
    {data.canEdit&&<div className="form-actions start"><button className="primary" disabled={busy}>{busy?t('Saving…'):t('Save tooth')}</button><button type="button" className="secondary" onClick={()=>setNote(n=>({...n,teeth:n.teeth?n.teeth+', '+tooth:tooth}))}>{t('Add to note')}</button></div>}
   </form>}
   {!data.canEdit&&data.dentist&&<p className="hint">{t('Only the patient\'s dentist or an administrator can change the dental record.')}</p>}
  </section>
  {data.canEdit&&<form className="card pad form" onSubmit={saveNote}>
   <h2 className="card-title">{t('New treatment note')}</h2>
   <DraftNote draft={draft} onDiscard={()=>{draft.again();setNote(emptyNote);}}/>
   <div className="form-row"><label>{t('Treatment')} <span className="optional">{t('Optional')}</span><input maxLength={120} value={note.treatment} onChange={e=>setNote({...note,treatment:e.target.value})} placeholder={t('e.g. Root Canal (RCT)')}/></label>
    <label>{t('Teeth')} <span className="optional">{t('Optional')}</span><input value={note.teeth} onChange={e=>setNote({...note,teeth:e.target.value})} placeholder={t('e.g. 36, 37')}/></label></div>
   <label>{t('Note')}<textarea required minLength={2} maxLength={2000} rows={3} value={note.note} onChange={e=>setNote({...note,note:e.target.value})}/></label>
   {!teethList&&<p className="field-error">{t('Teeth must be FDI numbers such as 36, 37.')}</p>}
   <p className="hint">{t('Notes cannot be changed later. To correct one, add a new note.')}</p>
   {problem('note')}
   <div className="form-actions"><DraftStatus draft={draft}/><button className="primary" disabled={busy||!teethList||note.note.trim().length<2}>{busy?t('Saving…'):t('Save note')}</button></div>
  </form>}
  <section className="card">
   <div className="card-head"><h2 className="card-title">{t('Treatment notes')}</h2></div>
   {!data.notes.length&&!data.treatments.length?<Empty icon="report" title={t('No dental notes yet')} detail={t('Treatment notes and billed treatments appear here.')}/>
   :<ul className="dental-timeline">{[...data.notes.map(n=>({...n,kind:'note'})),...data.treatments.map(x=>({...x,kind:'billed'}))].sort((a,b)=>String(b.at).localeCompare(String(a.at))).map((x,i)=><li key={i}>
    <div><strong>{x.kind==='note'?x.treatment||t('Note'):[x.name,x.option].filter(Boolean).join(' · ')}</strong>{x.teeth?.length>0&&<span className="badge badge-neutral">{t('Teeth {list}',{list:x.teeth.join(', ')})}</span>}{x.kind==='billed'&&<span className="badge badge-success">{t('Billed {number}',{number:x.number})}</span>}</div>
    {x.kind==='note'&&<p className="pre-line">{x.note}</p>}
    <small className="muted">{date(x.at)} · {x.kind==='note'?x.actorName:x.doctorName}</small>
   </li>)}</ul>}
  </section>
 </div>;
}
