import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {Icon,date} from './ui.jsx';
import {t} from './i18n.js';
import {getNet,watchNet} from './api.js';
import {drafts,setActiveDraft} from './drafts.js';
import {isReady,isStale,isFailed} from './resources.js';

const time=at=>new Date(at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});

/** Grey placeholder in the shape of what is coming, so an unfinished load never looks like "no records". */
export function Skeleton({kind='table',rows=5}){
 const line=(w,i)=><span key={i} className="sk" style={{width:w}}/>;
 return <div className={'skeleton sk-'+kind} role="status"><span className="sr-only">{t('Loading…')}</span>
  <div aria-hidden="true">{kind==='cards'?Array.from({length:6},(_,i)=><div key={i} className="sk-card">{['40%','70%','55%'].map(line)}</div>)
   :kind==='kpis'?Array.from({length:4},(_,i)=><div key={i} className="sk-card">{['60%','35%'].map(line)}</div>)
   :Array.from({length:rows},(_,i)=><div key={i} className="sk-row">{['26%','16%','20%','12%'].map(line)}</div>)}</div>
 </div>;
}

export function ErrorState({title,error,onRetry,busy}){
 return <div className="empty-state error-state" role="alert"><div><Icon name="alert" size={27}/></div><h3>{title}</h3><p>{error||t('Something went wrong while loading.')}</p>{onRetry&&<button type="button" className="secondary" disabled={busy} onClick={onRetry}><Icon name="refresh" size={16}/>{busy?t('Trying again…'):t('Try again')}</button>}</div>;
}

const StaleNote=({label,at,error,onRetry,busy})=><div className="callout warn state-note" role="status"><Icon name="clock" size={16}/><span>{t('{name} could not be refreshed. You are seeing the list from {time}.',{name:label,time:time(at)})} {error}</span><button type="button" className="secondary small" disabled={busy} onClick={onRetry}>{t('Try again')}</button></div>;

/**
 * Shows children only once every list in `need` has a confirmed answer.
 * `also` are lists the page can work without: their failure is mentioned, not hidden.
 */
export function Gate({need=[],also=[],lists,retry,kind,rows,card=true,children}){
 const box=body=>card?<section className="card">{body}</section>:body,busy=k=>lists[k].status==='loading';
 const failed=need.filter(k=>isFailed(lists[k]));
 if(failed.length)return box(<ErrorState title={t('{name} could not be loaded',{name:failed.map(k=>t(lists[k].label)).join(t(', '))})} error={lists[failed[0]].error.trim()} busy={failed.some(busy)} onRetry={()=>failed.forEach(k=>retry(k))}/>);
 if(need.some(k=>!isReady(lists[k])))return box(<Skeleton kind={kind} rows={rows}/>);
 const missing=also.filter(k=>isFailed(lists[k]));
 return <>
  {[...need,...also].filter(k=>isStale(lists[k])).map(k=><StaleNote key={k} label={t(lists[k].label)} at={lists[k].loadedAt} error={lists[k].error} busy={busy(k)} onRetry={()=>retry(k)}/>)}
  {missing.length>0&&<div className="callout warn state-note" role="status"><Icon name="alert" size={16}/><span>{t('{name} could not be loaded, so some details here are missing.',{name:missing.map(k=>t(lists[k].label)).join(t(', '))})}</span><button type="button" className="secondary small" disabled={missing.some(busy)} onClick={()=>missing.forEach(k=>retry(k))}>{t('Try again')}</button></div>}
  {children}
 </>;
}

/** The same three states for a page that loads its own data with useLoad(). */
export function LoadGate({load,title,kind,rows,card=true,children}){
 if(load.data===null||load.data===undefined){const body=load.error?<ErrorState title={title} error={load.error} onRetry={load.retry} busy={load.loading}/>:<Skeleton kind={kind} rows={rows}/>;return card?<section className="card">{body}</section>:body;}
 return <>{load.error&&<div className="callout warn state-note" role="alert"><Icon name="alert" size={16}/><span>{title}. {t('You are seeing the last loaded information.')} {load.error}</span><button type="button" className="secondary small" disabled={load.loading} onClick={load.retry}>{t('Try again')}</button></div>}{typeof children==='function'?children(load.data):children}</>;
}

/** Offline, reconnected and slow-connection notices. */
export function ConnectionBanner({onReconnect}){
 const net=useSyncExternalStore(watchNet,getNet,getNet),was=useRef(net.online),[back,setBack]=useState(false);
 useEffect(()=>{if(net.online&&!was.current){setBack(true);onReconnect?.();const timer=setTimeout(()=>setBack(false),6000);was.current=true;return()=>clearTimeout(timer);}was.current=net.online;if(!net.online)setBack(false);},[net.online]);
 return <div className="net-status" role="status" aria-live="polite">
  {!net.online?<div className="net-bar offline"><Icon name="alert" size={16}/><span><strong>{t('You are offline.')}</strong> {t('Lists already on screen can still be read but may be out of date. Saving, printing new records and searching the server wait until you reconnect. Keep this page open: your entries stay in the form.')}</span></div>
  :back?<div className="net-bar online"><Icon name="check" size={16}/><span>{t('You are back online. Lists are being refreshed.')}</span></div>
  :net.slow?<div className="net-bar slow"><Icon name="clock" size={16}/><span>{t('The connection is slow. CareAxis is still working, please wait.')}</span></div>:null}
 </div>;
}

/** Tells the user shortly before the fixed session length runs out. */
export function SessionWarning({endsAt,onSignIn}){
 const [now,setNow]=useState(()=>Date.now()),[hidden,setHidden]=useState(false);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),10_000);return()=>clearInterval(timer);},[]);
 useEffect(()=>setHidden(false),[endsAt]);
 const minutes=Math.ceil((endsAt-now)/60_000);
 useEffect(()=>{if(endsAt&&now>=endsAt)onSignIn();},[now>=endsAt]);
 if(!endsAt||minutes>10||hidden)return null;
 return <div className="callout warn state-note session-note" role="alert"><Icon name="clock" size={16}/><span><strong>{minutes>1?t('Your session ends in {n} minutes.',{n:minutes}):t('Your session is about to end.')}</strong> {t('Save your work, or sign in again now. Unfinished forms are kept safely for you.')}</span><button type="button" className="secondary small" onClick={onSignIn}>{t('Sign in again')}</button><button type="button" className="ghost small" onClick={()=>setHidden(true)}>{t('Later')}</button></div>;
}

/**
 * Keeps an unfinished form. `value` is what to keep, `dirty` whether the user entered something, and
 * `restore` puts a kept value back. Call done() after saving or when the user discards the form.
 */
export function useDraft(name,value,dirty,restore){
 const [ready,setReady]=useState(false),[restoredAt,setRestoredAt]=useState(null),[savedAt,setSavedAt]=useState(null),finished=useRef(false),touched=useRef(dirty);
 touched.current=touched.current||dirty;
 useEffect(()=>{
  if(!name)return;let alive=true;finished.current=false;
  drafts.load(name).then(d=>{if(!alive)return;if(d&&!touched.current){restore(d.data);setRestoredAt(d.at);setSavedAt(d.at);}setReady(true);}).catch(()=>alive&&setReady(true));
  return()=>{alive=false;};
 },[name]);
 const text=JSON.stringify(value),first=useRef(text);
 useEffect(()=>{
  if(!name||!ready||!dirty||finished.current)return;
  let alive=true;drafts.save(name,JSON.parse(text)).then(at=>{if(alive&&at)setSavedAt(at);}).catch(()=>{});
  return()=>{alive=false;};
 },[text,dirty,ready,name]);
 useEffect(()=>{if(!name)return;setActiveDraft(name,dirty);return()=>setActiveDraft(name,false);},[name,dirty]);
 const done=()=>{finished.current=true;setActiveDraft(name,false);setRestoredAt(null);setSavedAt(null);drafts.remove(name);};
 /** Ready for another entry in the same open form. */
 const again=()=>{done();finished.current=false;};
 return {restoredAt,savedAt:dirty?savedAt:null,done,again,initial:first.current};
}

/** The same for forms whose fields are not kept in state: `saved` holds the values to start from, `key` restarts the form with them. */
export function useFormDraft(name){
 const [values,setValues]=useState(null),[saved,setSaved]=useState(null),[key,setKey]=useState(0);
 const start=v=>{setSaved(v);setKey(n=>n+1);};
 const draft=useDraft(name,values,!!values,d=>{setValues(d);start(d);});
 // Read after the change has been drawn, so fields that depend on another field are included.
 const capture=e=>{const form=e.currentTarget;setTimeout(()=>{if(form.isConnected)setValues(Object.fromEntries(new FormData(form)));});};
 return {draft,saved,key,capture,dirty:!!values,discard:()=>{draft.again();setValues(null);start(null);}};
}

export function DraftNote({draft,onDiscard}){
 return <>
  {draft.restoredAt&&<div className="callout draft-note" role="status"><Icon name="restore" size={16}/><span>{t('Your unfinished entry from {time} is back. Check it before saving.',{time:date(draft.restoredAt)})}</span><button type="button" className="secondary small" onClick={onDiscard}>{t('Discard it')}</button></div>}
 </>;
}
export const DraftStatus=({draft})=><small className="draft-status" aria-live="off">{draft.savedAt?t('Draft kept in this tab at {time}',{time:time(draft.savedAt)}):''}</small>;

/** After signing in again, reopens the forms that were open when the session ended. `open` gets the rest of the name. */
export function useResume(prefix,open){
 useEffect(()=>{for(const name of drafts.listResume())if(name.startsWith(prefix)&&drafts.takeResume(name))open(name.slice(prefix.length));},[]);
}

/** Keeps the rest of the app usable when one page fails, for example when its code could not be downloaded. */
export class ErrorBoundary extends React.Component{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidUpdate(prev){if(prev.resetKey!==this.props.resetKey&&this.state.failed)this.setState({failed:false});}
 render(){return this.state.failed?<section className="card"><ErrorState title={t('This page could not be shown')} error={t('Your saved records are not affected. Check your connection and reload. If CareAxis was just updated, reloading gets the new version.')}/><div className="form-actions center"><button type="button" className="primary" onClick={()=>window.location.reload()}>{t('Reload CareAxis')}</button></div></section>:this.props.children;}
}

/** Search field with a clear button. */
export function SearchField({label,placeholder,value,onChange,onKeyDown,inputRef,children,...rest}){
 const own=useRef(null),ref=inputRef||own;
 return <div className="search"><Icon name="search" size={16}/><input ref={ref} type="text" inputMode="search" enterKeyHint="search" autoComplete="off" aria-label={label} placeholder={placeholder||label} value={value} onChange={e=>onChange(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'&&value){e.preventDefault();e.stopPropagation();onChange('');}onKeyDown?.(e);}} {...rest}/>{value&&<button type="button" className="search-clear" aria-label={t('Clear search')} onClick={()=>{onChange('');ref.current?.focus();}}><Icon name="close" size={14}/></button>}{children}</div>;
}

/** "Nothing matches", always with what was searched and a way back. */
export function NoMatch({title,query,filtered,onClear,hint}){
 return <div className="empty-state no-match" role="status"><div><Icon name="search" size={27}/></div><h3>{title}</h3><p>{query?t('Nothing matches “{query}”.',{query}):t('Nothing matches the chosen filter.')} {hint||t('Check the spelling or try a shorter word.')}</p>{onClear&&<button type="button" className="secondary" onClick={onClear}>{filtered?t('Clear search and filters'):t('Clear search')}</button>}</div>;
}
