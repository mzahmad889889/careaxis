import {trackUnconfirmed,restoreUnconfirmed,clearUnconfirmed} from './api.js';

// Unfinished forms. They are kept in this browser tab only (sessionStorage), encrypted with a key the
// server gives to the signed-in user, so a draft can only be read after the same person signs in to the
// same workspace again. Drafts end after four hours, on sign-out, and once the form is saved.
const PREFIX='careaxis.draft.',RESUME='careaxis.resume',UNCONFIRMED='unconfirmed';
export const DRAFT_TTL=4*60*60_000;
const enc=new TextEncoder(),dec=new TextDecoder();
const toB64=bytes=>{let s='';for(const b of new Uint8Array(bytes))s+=String.fromCharCode(b);return btoa(s);};
const fromB64=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));

export function createDrafts({storage,crypto=globalThis.crypto,now=()=>Date.now()}={}){
 // Without a secure page (plain http) browsers offer no encryption: drafts then stay in memory only.
 const memory=new Map(),versions=new Map();
 let scope=null,key=null,lastScope=null;
 const usable=()=>!!(storage&&crypto?.subtle);
 const nameOf=(s,name)=>`${PREFIX}${s}.${name}`;
 const stored=()=>{try{return Array.from({length:storage?.length||0},(_,i)=>storage.key(i)).filter(k=>k?.startsWith(PREFIX));}catch{return [];}};
 const drop=k=>{try{storage?.removeItem(k);}catch{/* storage unavailable */}};
 const bump=name=>{const v=(versions.get(name)||0)+1;versions.set(name,v);return v;};
 const old=at=>!(now()-at<DRAFT_TTL&&at<=now()+60_000);
 const wipe=()=>{for(const k of stored())drop(k);memory.clear();for(const n of versions.keys())bump(n);try{storage?.removeItem(RESUME);}catch{/* storage unavailable */}};

 return {
  /** After sign-in. Drafts of anyone else, and old ones, are deleted before anything is read. Returns true when the same user came back. */
  async open(info){
   const same=lastScope===null||lastScope===info.scope;
   if(!same){memory.clear();try{storage?.removeItem(RESUME);}catch{/* storage unavailable */}}
   scope=lastScope=info.scope;
   for(const k of stored()){
    let at=0;try{at=JSON.parse(storage.getItem(k)).at;}catch{/* unreadable: removed below */}
    if(!k.startsWith(nameOf(scope,''))||old(at))drop(k);
   }
   key=usable()?await crypto.subtle.importKey('raw',fromB64(info.key),'AES-GCM',false,['encrypt','decrypt']):null;
   return same;
  },
  /** Session ended: forget the key but keep the encrypted drafts for the same user. */
  lock(){key=null;scope=null;},
  /** Sign-out: nothing is left behind. */
  forget(){wipe();key=null;scope=null;lastScope=null;},
  async save(name,data){
   if(!scope)return null;
   const v=bump(name),at=now(),s=scope,k=key;
   if(!k){memory.set(nameOf(s,name),{at,data});return at;}
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(`${s}|${name}|${at}`)},k,enc.encode(JSON.stringify(data)));
   // A newer save, or a delete, happened while this one was being encrypted.
   if(versions.get(name)!==v)return null;
   try{storage.setItem(nameOf(s,name),JSON.stringify({at,iv:toB64(iv),data:toB64(cipher)}));return at;}catch{return null;}
  },
  async load(name){
   if(!scope)return null;
   const id=nameOf(scope,name);
   if(!key){const m=memory.get(id);if(m&&old(m.at)){memory.delete(id);return null;}return m||null;}
   let raw;try{raw=JSON.parse(storage.getItem(id));}catch{raw=null;}
   if(!raw)return null;
   if(old(raw.at)){drop(id);return null;}
   try{
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(raw.iv),additionalData:enc.encode(`${scope}|${name}|${raw.at}`)},key,fromB64(raw.data));
    return {at:raw.at,data:JSON.parse(dec.decode(plain))};
   }catch{drop(id);return null;}
  },
  remove(name){bump(name);if(scope){memory.delete(nameOf(scope,name));drop(nameOf(scope,name));}},
  /** Deletes the unfinished forms of this user, for example when another branch is chosen. */
  dropForms(keep=[]){
   if(!scope)return;const start=nameOf(scope,'');
   for(const k of [...stored(),...memory.keys()])if(k.startsWith(start)&&!keep.includes(k.slice(start.length)))this.remove(k.slice(start.length));
  },
  /** Names (never contents) of the forms that were open when the session ended, so they can be reopened. */
  setResume(names){try{names.length&&scope?storage?.setItem(RESUME,JSON.stringify({scope,names})):storage?.removeItem(RESUME);}catch{/* storage unavailable */}},
  listResume(){try{const v=JSON.parse(storage?.getItem(RESUME)||'null');return scope&&v?.scope===scope&&Array.isArray(v.names)?v.names.filter(n=>typeof n==='string'):[];}catch{return [];}},
  takeResume(name){
   const names=this.listResume();if(!names.includes(name))return false;this.setResume(names.filter(n=>n!==name));return true;
  },
 };
}

const tabStorage=()=>{try{return window.sessionStorage;}catch{return null;}};
export const drafts=createDrafts({storage:typeof window==='undefined'?null:tabStorage()});

// Forms on screen that hold unsaved entries.
const active=new Set();
export const setActiveDraft=(name,on)=>{on?active.add(name):active.delete(name);};
export const hasActiveDraft=()=>active.size>0;

trackUnconfirmed(list=>{list.length?drafts.save(UNCONFIRMED,list).catch(()=>{}):drafts.remove(UNCONFIRMED);});
export async function openDrafts(info){
 if(!info)return;
 try{
  const same=await drafts.open(info);
  if(!same)clearUnconfirmed();
  restoreUnconfirmed((await drafts.load(UNCONFIRMED))?.data);
 }catch{/* drafts are a convenience: signing in must never fail because of them */}
}
// Several requests can report the ended session at once: only the first one still knows the open forms.
export function sessionEnded(){if(active.size)drafts.setResume([...active]);active.clear();drafts.lock();}
/** Another branch: a form started in one branch is never saved in another. */
export function branchChanged(){active.clear();drafts.dropForms([UNCONFIRMED]);drafts.setResume([]);}
export function signedOut(){active.clear();clearUnconfirmed();drafts.forget();}
