import {t} from './i18n.js';
import {activeBranch} from './branch.js';

// Every request to the server goes through api(). It adds a time limit, turns technical failures into
// messages staff can act on, and stops a record being saved twice when the answer to a save was lost.

const READ_TIMEOUT=20_000,WRITE_TIMEOUT=45_000,SLOW_AFTER=5_000;
// 401 here means "not signed in yet", not "your session ended".
const OPEN_PATHS=['login','me','superadmin/login','superadmin/verify','superadmin/me'];
// Requests that create something. The same list is enforced by the server (apps/api/src/idempotency.ts).
const PROTECTED=/^(patients|patients\/[^/]+\/(suggestions|visits|dental\/notes)|orders|doctors|catalog|lab-packages|medicines(\/import|\/[^/]+\/transfer)?|branches|dental\/treatments|checkout|pharmacy\/sales|payments|expenses|users|lab-reports)$/;

// --- Connection state, shown by the connection banner ------------------------------------------
let net={online:typeof navigator==='undefined'||navigator.onLine!==false,slow:false};
const listeners=new Set();
const setNet=changes=>{const next={...net,...changes};if(next.online===net.online&&next.slow===net.slow)return;net=next;for(const l of listeners)l();};
export const getNet=()=>net;
export const watchNet=l=>{listeners.add(l);return()=>listeners.delete(l);};
if(typeof window!=='undefined'){window.addEventListener('online',()=>setNet({online:true}));window.addEventListener('offline',()=>setNet({online:false}));}
let waiting=0;

export const newKey=()=>globalThis.crypto?.randomUUID?.()??Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');

const problem=(message,extra)=>Object.assign(new Error(message),extra);

/** One HTTP exchange. Throws {network:true} when no answer arrived, or {status} when the server refused. */
async function send(path,body,method,{key,timeout}={}){
 const reading=body===undefined&&(method==='GET'||method==='POST');
 const control=new AbortController();let timedOut=false,slow=false;
 const limit=setTimeout(()=>{timedOut=true;control.abort();},timeout??(reading?READ_TIMEOUT:WRITE_TIMEOUT));
 const slowTimer=setTimeout(()=>{slow=true;waiting++;setNet({slow:true});},SLOW_AFTER);
 try{
  let r,data=null,contentType='';
  try{
   // GET when there is no body unless a method is given (DELETE has no body).
   const branch=activeBranch(),headers={...(branch?{'X-Branch':branch}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...(key?{'X-Idempotency-Key':key}:{})};
   r=await fetch('/api/'+path,{credentials:'same-origin',signal:control.signal,headers,...(body!==undefined?{method,body:JSON.stringify(body)}:method!=='POST'?{method}:{})});
   contentType=r.headers.get('content-type')||'';
   if(contentType.includes('application/json')){const text=await r.text();try{data=JSON.parse(text);}catch{data=null;}}
   else await r.text();
  }catch{
   const offline=!getNet().online;
   throw problem(offline?t('You are offline. Check your internet connection, then try again.'):timedOut?t('CareAxis is taking too long to answer. Check your connection, then try again.'):t('CareAxis could not be reached. Check your internet connection, then try again.'),{network:true,offline,timeout:timedOut});
  }
  if(!r.ok){
   if(r.status===401&&!OPEN_PATHS.includes(path)&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('careaxis:session-expired',{detail:{path}}));
   // Server messages are English; known ones are shown in the chosen language. Pages from a proxy are never shown.
   const known=data?.error||data?.message;
   const gateway=[502,503,504].includes(r.status)&&!known;
   throw problem(known?t(known):gateway?t('CareAxis is restarting or busy. Wait a moment, then try again.'):t('CareAxis could not complete this (code {status}). Please try again.',{status:r.status}),{status:r.status,...(gateway?{network:true}:{})});
  }
  if(data===null)throw problem(t('CareAxis sent an answer that could not be read. Please try again.'),{network:true});
  return data;
 }finally{clearTimeout(limit);clearTimeout(slowTimer);if(slow&&--waiting===0)setNet({slow:false});}
}

// --- Saves whose answer was lost ---------------------------------------------------------------
// path -> {key, body}. Before anything is sent to that path again, the server is asked what happened to it.
const unconfirmed=new Map();
let onUnconfirmed=()=>{};
/** drafts.js keeps this list (encrypted) so it survives a page reload. */
export const trackUnconfirmed=fn=>{onUnconfirmed=fn;};
export const restoreUnconfirmed=list=>{for(const [path,entry] of list||[])if(!unconfirmed.has(path))unconfirmed.set(path,entry);};
export const clearUnconfirmed=()=>{unconfirmed.clear();};
const remember=(path,entry)=>{entry?unconfirmed.set(path,entry):unconfirmed.delete(path);onUnconfirmed([...unconfirmed]);};
const ask=(entry,timeout)=>send(`requests/${entry.key}/resolve`,{ago:Math.max(0,Date.now()-(entry.at||0))},'POST',{timeout});

async function create(path,body){
 const text=activeBranch()+JSON.stringify(body),earlier=unconfirmed.get(path);
 if(earlier){
  const outcome=await ask(earlier);
  if(outcome.state==='running')throw problem(t('CareAxis is still saving your last attempt. Wait a few seconds, then try again.'),{network:true,unconfirmed:true});
  remember(path,null);
  if(outcome.state==='unknown')throw problem(t('CareAxis can no longer tell whether your earlier attempt was saved. Check the list first, then submit again only if it is missing.'),{});
  if(outcome.state==='finished'&&outcome.status<400){
   if(earlier.body===text)return outcome.body;
   throw problem(t('Your earlier attempt was saved before the connection was lost. This changed version was not sent. Check the list first, then submit again only if you still need it.'),{savedEarlier:outcome.body});
  }
 }
 const key=newKey(),at=Date.now();
 // Written down before sending, so a closed or reloaded tab can still find out what happened.
 remember(path,{key,body:text,at});
 try{const data=await send(path,body,'POST',{key});remember(path,null);return data;}
 catch(err){
  if(!err.network){remember(path,null);throw err;}
  if(!err.offline){
   // Often only the answer was lost: ask once before troubling the user.
   try{
    const outcome=await ask({key,at},8_000);
    if(outcome.state==='finished'){remember(path,null);if(outcome.status<400)return outcome.body;throw problem(t(outcome.body?.error||'')||err.message,{status:outcome.status});}
    if(outcome.state==='not-received'){remember(path,null);throw problem(t('The connection was interrupted and nothing was saved. Your entries are still here. Please try again.'),{network:true});}
   }catch(e){if(!unconfirmed.has(path)||e.status===401)throw e;}
  }
  throw problem(t('The connection was lost before CareAxis confirmed this. Your entries are still here. Try again when you are connected: CareAxis checks first, so nothing is saved twice.'),{network:true,offline:err.offline,unconfirmed:true});
 }
}

export async function api(path,body,method='POST'){
 if(body!==undefined&&method==='POST'&&PROTECTED.test(path))return create(path,body);
 try{return await send(path,body,method);}
 catch(err){
  // Other changes can safely be repeated or are refused by the server the second time, but say so honestly.
  if(err.network&&(body!==undefined||method==='DELETE')&&!OPEN_PATHS.includes(path))throw problem(t('The connection was lost before CareAxis confirmed this change. Refresh to see whether it was saved, then try again if needed.'),{network:true,offline:err.offline,unconfirmed:true});
  throw err;
 }
}
