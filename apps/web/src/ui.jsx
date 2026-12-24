import brandLogo from './logo.svg';
import React, {useEffect, useId, useRef, useState} from 'react';
import {t} from './i18n.js';
import {nextTab} from './keys.js';

/** The CareAxis logo, shown wherever a clinic's own logo is not. The name always stands beside it, so it is decorative. */
export const BrandLogo=()=><img className="logo" src={brandLogo} alt=""/>;
/** Address of the clinic's own logo, or '' without one. It changes with the logo, so the browser never shows an old one. */
export const orgLogo=organization=>organization?.hasLogo?'/api/organization/logo?v='+encodeURIComponent(organization.logoVersion||''):'';

const paths={
 dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-3.87',
 lab:'M9 3h6 M10 3v7L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-9V3 M8 15h8',
 book:'M4 3h14a2 2 0 0 1 2 2v16H6a3 3 0 0 1 0-6h14 M4 3v15 M8 7h8 M8 11h5',
 report:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 12h8 M8 16h6',
 search:'M21 21l-5-5 M18 10a8 8 0 1 0-16 0 8 8 0 0 0 16 0',
 plus:'M12 5v14 M5 12h14',arrow:'M5 12h14 M13 6l6 6-6 6',back:'M19 12H5 M11 6l-6 6 6 6',check:'M5 12l4 4L19 6',
 clock:'M12 8v4l3 2 M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0',
 close:'M6 6l12 12 M18 6L6 18',logout:'M9 5H4v14h5 M10 12h11 M17 8l4 4-4 4',
 refresh:'M20 7v5h-5 M4 17v-5h5 M6 6a8 8 0 0 1 14 6 M18 18a8 8 0 0 1-14-6',
 print:'M6 9V3h12v6 M6 18H3V9h18v9h-3 M6 14h12v7H6z',
 shield:'M12 3l9 4v6c0 5-9 9-9 9s-9-4-9-9V7z M8 12l3 3 5-6',
 alert:'M12 3L2 21h20z M12 9v5 M12 17v1',
 menu:'M4 6h16 M4 12h16 M4 18h16',
 chevron:'M9 5l7 7-7 7',
 pill:'M10.5 20.5l10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7z M8.5 8.5l7 7',
 doctor:'M6 3v5a4 4 0 0 0 8 0V3 M10 12v3a5 5 0 0 0 10 0v-2 M20 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
 wallet:'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 7V6a2 2 0 0 1 2-2h11 M16 13.5h2',
 upload:'M12 15V3 M7 8l5-5 5 5 M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
 edit:'M4 20h4L18 10l-4-4L4 16z M13 7l4 4',
 user:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21a8 8 0 0 1 16 0',
 trash:'M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6 M10 11v6 M14 11v6',
 eye:'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
 ban:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M4.9 4.9l14.2 14.2',
 restore:'M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5',
 key:'M15.5 7.5l3 3L22 7l-3-3 M11.4 11.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8z M11.4 11.6L21 2',
 xcircle:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M15 9l-6 6 M9 9l6 6',
 boxes:'M21 8l-9-5-9 5 9 5 9-5z M3 8v8l9 5 9-5V8 M12 13v8',
 bell:'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.94 1.94 0 0 0 3.4 0',
 sun:'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10 M12 1v2 M12 21v2 M4.2 4.2l1.4 1.4 M18.4 18.4l1.4 1.4 M1 12h2 M21 12h2 M4.2 19.8l1.4-1.4 M18.4 5.6l1.4-1.4',
 moon:'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
 monitor:'M3 4h18v12H3z M8 20h8 M12 16v4',download:'M12 4v11 M7 11l5 5 5-5 M5 20h14',
 settings:'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
 globe:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M2 12h20 M12 2a15 15 0 0 1 0 20 M12 2a15 15 0 0 0 0 20',
 tooth:'M7 3c-2.5 0-4 2-4 4.5 0 3 1.5 4.5 2 7.5.4 2.6 1 6 2.5 6s1.6-4 2.5-5.5c.4-.7.6-1 2-1s1.6.3 2 1c.9 1.5 1 5.5 2.5 5.5s2.1-3.4 2.5-6c.5-3 2-4.5 2-7.5C21 5 19.5 3 17 3c-2 0-3 1-5 1S9 3 7 3z',
 cart:'M3 4h2l2.4 11h11l2-8H6.2 M9 20.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2 M18 20.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2', money:'M3 5h18v14H3z M16 12h2 M6 12h1 M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0'
};
export function Icon({name,size=20,...props}){return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name]||paths.lab}/></svg>;}
// Whole rupees show without decimals; amounts with paisa always show two decimals (Rs. 4.50).
export const money=n=>{const v=Number(n||0),d=Number.isInteger(v)?0:2;return (v<0?'−':'')+'Rs. '+Math.abs(v).toLocaleString('en-PK',{minimumFractionDigits:d,maximumFractionDigits:d});};
export const todayISO=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
/**
 * Tab list: [key, text, count, icon]. Arrow keys, Home and End move between tabs (arrows follow the reading
 * direction, so they are mirrored in Urdu) and only the selected tab is in the Tab order. Pair it with
 * <TabPanel id={same id}> around the content.
 */
export function Tabs({id,tabs,value,onChange,label,className='tabs'}){
 const list=useRef(null),items=tabs.map(tx=>Array.isArray(tx)?tx:[tx,tx]);
 const onKeyDown=e=>{
  const at=items.findIndex(([k])=>k===value),rtl=getComputedStyle(list.current).direction==='rtl';
  const to=nextTab(e.key,at,items.length,rtl);
  if(to===null)return;
  e.preventDefault();onChange(items[to][0]);
  const el=list.current.children[to];el.focus();el.scrollIntoView?.({block:'nearest',inline:'nearest'});
 };
 return <div className={className} role="tablist" aria-label={label} ref={list} onKeyDown={onKeyDown}>{items.map(([key,text,count,icon])=><button key={key} type="button" role="tab" id={id+'-tab-'+key} aria-controls={id+'-panel'} aria-selected={value===key} tabIndex={value===key?0:-1} className={value===key?'active':''} onClick={()=>onChange(key)}>{icon&&<Icon name={icon} size={16}/>}{text}{count!==undefined&&<span className="count">{count}</span>}</button>)}</div>;
}
export const TabPanel=({id,value,children})=><div role="tabpanel" id={id+'-panel'} aria-labelledby={id+'-tab-'+value} tabIndex={0} className="tab-panel">{children}</div>;
export function PageHeader({title,description,children}){return <div className="page-header"><div><h1>{title}</h1>{description&&<p>{description}</p>}</div>{children&&<div className="page-actions">{children}</div>}</div>;}
/** Icon-only action with a visible tooltip and an accessible name (label). */
// Moves the tooltip sideways when the button is close to the edge of the screen.
const keepTipVisible=e=>{const r=e.currentTarget.getBoundingClientRect(),half=Math.min(120,e.currentTarget.dataset.tip.length*3.6+10)+8,mid=r.left+r.width/2,edge=document.documentElement.clientWidth;e.currentTarget.style.setProperty('--tip-shift',Math.round(Math.max(half-mid,Math.min(0,edge-half-mid)))+'px');};
/** "Back" as an arrow. The label is read aloud and shown as a tip; with href it is a link. */
export function BackButton({label,href,...props}){const Tag=href?'a':'button';return <Tag {...(href?{href}:{type:'button'})} className="icon-btn back-btn" aria-label={label} data-tip={label} onPointerEnter={keepTipVisible} onFocus={keepTipVisible} {...props}><Icon name="back" size={18}/></Tag>;}
export function IconButton({icon,label,onClick,disabled,tone,...props}){return <button type="button" className={'icon-btn'+(tone?' '+tone:'')} aria-label={label} data-tip={label} onPointerEnter={keepTipVisible} onFocus={keepTipVisible} onClick={onClick} disabled={disabled} {...props}><Icon name={icon} size={17}/></button>;}
export const date=value=>value?new Date(value).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'—';
export const stages=['Ordered','Collected','Processing','Review','Verified'];
export const stageLabel={Ordered:'Awaiting collection',Collected:'Sample collected',Processing:'Processing',Review:'Awaiting review',Verified:'Verified'};
export function Badge({status}){return <span className={'status-badge '+status}><span/>{t(stageLabel[status]||status)}</span>;}
export function Empty({title,detail,action,onAction,icon='lab'}){return <div className="empty-state"><div><Icon name={icon} size={27}/></div><h3>{title}</h3><p>{detail}</p>{action&&<button className="secondary" onClick={onAction}>{action}<Icon name="arrow" size={16}/></button>}</div>;}
export function Dialog({title,description,children,onClose,dirty=false,busy=false,wide=false}){
 const ref=useRef(null),[confirm,setConfirm]=useState(false),titleId=useId(),textId=useId();
 // showModal() focuses the first button (Close). For dialogs whose content is a form, start in the
 // form's first editable field instead so staff can type straight away.
 useEffect(()=>{
  const el=ref.current,opener=document.activeElement;el.showModal();
  el.querySelector(':scope > div > :is(form,.form) :is(input:not([type=hidden]):not([readonly]):not([disabled]),select:not([disabled]),textarea:not([disabled]))')?.focus();
  // The dialog is already out of the page here, so the browser cannot give focus back by itself.
  return()=>{el.close();if(opener?.isConnected&&(!document.activeElement||document.activeElement===document.body))opener.focus();};
 },[]);
 const close=()=>{if(busy)return;if(dirty)setConfirm(true);else onClose();};
 return <dialog ref={ref} aria-labelledby={titleId} aria-describedby={description?textId:undefined} className={'cx-dialog '+(wide?'wide':'')} onCancel={e=>{e.preventDefault();close();}}>
  <div className="dialog-head"><div><h2 id={titleId}>{title}</h2>{description&&<p id={textId}>{description}</p>}</div><button type="button" className="icon-button" aria-label={t('Close dialog')} disabled={busy} onClick={close}><Icon name="close"/></button></div>
  {confirm?<div className="discard-confirm" role="alertdialog" aria-label={t('Discard your unsaved changes?')}><Icon name="alert"/><h3>{t('Discard your unsaved changes?')}</h3><p>{t('Your entries have not been saved.')}</p><div className="actions"><button type="button" autoFocus className="secondary" onClick={()=>setConfirm(false)}>{t('Keep editing')}</button><button className="danger" onClick={onClose}>{t('Discard changes')}</button></div></div>:null}<div hidden={confirm}>{children}</div>
 </dialog>;
}

export {api} from './api.js';

const plural=(n,word)=>t(n===1?`{n} ${word}`:`{n} ${word}s`,{n});
/** Readable age from the registration fields; older records only have `age` in years. */
export function ageText(p){
 if(!p)return '';
 const y=p.ageYears??p.age??0,m=p.ageMonths||0,d=p.ageDays||0;
 if(y>=2)return plural(y,'year');
 if(y===1)return plural(1,'year')+(m?` ${plural(m,'month')}`:'');
 if(m)return plural(m,'month')+(d&&m<3?` ${plural(d,'day')}`:'');
 return plural(d,'day');
}

// Permission check for the signed-in user, provided by App. The server enforces the same rules;
// screens use this only to hide actions the user cannot take.
export const CanContext=React.createContext(()=>true);
export const useCan=()=>React.useContext(CanContext);
