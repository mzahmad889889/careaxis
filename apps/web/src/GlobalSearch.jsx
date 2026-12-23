import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Icon} from './ui.jsx';
import {t} from './i18n.js';

const LIMIT=6;
const norm=s=>String(s||'').toLowerCase();

/**
 * Top-bar search over pages the user can open, plus patients and lab orders already loaded for their role.
 * Ctrl+K (or Cmd+K) focuses it; arrow keys move, Enter opens, Escape closes.
 */
export default function GlobalSearch({pages,patients,orders,onGo,onPatient,onOrder,missing=[]}){
 const [q,setQ]=useState(''),[open,setOpen]=useState(false),[active,setActive]=useState(0);
 const input=useRef(null),box=useRef(null);
 useEffect(()=>{
  const key=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();input.current?.focus();setOpen(true);}};
  const outside=e=>{if(box.current&&!box.current.contains(e.target))setOpen(false);};
  document.addEventListener('keydown',key);document.addEventListener('mousedown',outside);
  return()=>{document.removeEventListener('keydown',key);document.removeEventListener('mousedown',outside);};
 },[]);
 const results=useMemo(()=>{
  const s=norm(q.trim());if(!s)return [];
  const out=[];
  for(const p of pages)if(norm(t(p.label)).includes(s)||norm(p.label).includes(s)||norm(t(p.group||'')).includes(s))out.push({kind:'page',key:'page:'+p.route,title:t(p.label),sub:p.group?t(p.group):t('Page'),go:()=>onGo(p.route)});
  const pageCount=out.length;out.splice(LIMIT);
  if(s.length>=2){
   const digits=s.replace(/\D/g,'');
   const ps=patients.filter(p=>norm(p.name).includes(s)||norm(p.mrn).includes(s)||digits.length>=4&&String(p.phone||'').includes(digits)||digits.length>=5&&String(p.cnic||'').replace(/\D/g,'').includes(digits)).slice(0,LIMIT);
   for(const p of ps)out.push({kind:'patient',key:'patient:'+p.id,title:p.name,sub:`${t('Patient')} · ${p.mrn}${p.archived?' · '+t('Archived'):''}`,go:()=>onPatient(p.id)});
   const os=[...orders].reverse().filter(o=>norm(o.number).includes(s)||norm(o.patientName).includes(s)).slice(0,LIMIT);
   for(const o of os)out.push({kind:'order',key:'order:'+o.id,title:`${o.number} · ${o.patientName}`,sub:`${t('Lab order')} · ${t(o.status)}`,go:()=>onOrder(o)});
  }
  return out.length?out:pageCount?out:[];
 },[q,pages,patients,orders]);
 useEffect(()=>setActive(0),[q]);
 const choose=r=>{r.go();setQ('');setOpen(false);input.current?.blur();};
 const onKey=e=>{
  if(e.key==='ArrowDown'){e.preventDefault();setOpen(true);setActive(a=>Math.min(a+1,results.length-1));}
  else if(e.key==='ArrowUp'){e.preventDefault();setActive(a=>Math.max(a-1,0));}
  else if(e.key==='Enter'&&results[active]){e.preventDefault();choose(results[active]);}
  else if(e.key==='Escape'){setOpen(false);input.current?.blur();}
 };
 const icon={page:'arrow',patient:'user',order:'lab'};
 return <div className="global-search" ref={box}>
  <Icon name="search" size={16}/>
  <input ref={input} role="combobox" aria-expanded={open&&!!q.trim()} aria-controls="global-search-results" aria-autocomplete="list" aria-activedescendant={open&&results[active]?'gs-'+active:undefined}
   aria-label={t('Search pages, patients and lab orders')} placeholder={t('Search… (Ctrl+K)')} value={q} onChange={e=>{setQ(e.target.value);setOpen(true);}} onFocus={()=>setOpen(true)} onKeyDown={onKey} maxLength={60}/>
  {open&&q.trim()&&<ul id="global-search-results" role="listbox" className="search-results">
   {!results.length?<li className="search-empty" role="option" aria-disabled="true" aria-selected="false">{t('No matches for “{query}”',{query:q.trim()})}{missing.length>0&&<small>{t('Not searched, because not loaded yet: {list}.',{list:missing.join(t(', '))})}</small>}</li>
   :results.map((r,i)=><li key={r.key} id={'gs-'+i} role="option" aria-selected={i===active} className={i===active?'active':''} onMouseEnter={()=>setActive(i)} onMouseDown={e=>{e.preventDefault();choose(r);}}>
    <Icon name={icon[r.kind]} size={15}/><span><strong>{r.title}</strong><small>{r.sub}</small></span>
   </li>)}
  </ul>}
 </div>;
}
