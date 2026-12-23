import {useEffect,useMemo,useRef,useState} from 'react';

// The shared lists used by many pages. Each one loads, fails and is retried on its own, so a problem
// with one (for example medicines) never empties or blocks the others.
export const RESOURCES={
 patients:{cap:'patients.view',path:'patients',label:'Patients'},
 orders:{cap:'orders.view',path:'orders',label:'Lab orders'},
 catalog:{cap:'catalog.view',path:'catalog',label:'Tests'},
 doctors:{cap:'doctors.view',path:'doctors',label:'Doctors'},
 medicines:{cap:'medicines.view',path:'medicines',label:'Medicines'},
 packages:{cap:'catalog.view',path:'lab-packages',label:'Test packages'},
 treatments:{cap:'patients.view',path:'dental/treatments',label:'Dental treatments'},
};
// status: idle, loading, ready or error. loadedAt is only set by a confirmed answer, so "empty" can be
// told apart from "not loaded yet" and "could not be loaded".
const blank=label=>({label,data:[],status:'idle',error:'',loadedAt:null});

/** Loading logic without React, so it can be tested on its own. */
export function createResources({fetcher,onChange,definitions=RESOURCES,now=()=>Date.now()}){
 let state={},tickets={},touched={};
 const reset=()=>{for(const k of Object.keys(definitions)){tickets[k]=(tickets[k]||0)+1;touched[k]=false;}state=Object.fromEntries(Object.entries(definitions).map(([k,d])=>[k,blank(d.label)]));};
 reset();
 const set=(k,changes)=>{state={...state,[k]:{...state[k],...changes}};onChange?.(state);};
 const load=async k=>{
  const ticket=++tickets[k];touched[k]=false;
  set(k,{status:'loading'});
  try{
   const data=await fetcher(definitions[k].path);
   if(ticket!==tickets[k])return;// an older answer arriving after a newer request
   if(!Array.isArray(data))throw new Error('');
   if(touched[k])return load(k);// something was saved while this list was on its way: it may be missing it
   set(k,{data,status:'ready',error:'',loadedAt:now()});
  }catch(e){if(ticket===tickets[k])set(k,{status:'error',error:e.message||' '});}
 };
 return {
  get:()=>state,
  load,
  loadAll:caps=>Promise.all(Object.keys(definitions).map(k=>{
   if(caps.includes(definitions[k].cap))return load(k);
   // Not part of this role: nothing is requested and nothing is reported as missing.
   tickets[k]++;set(k,{...blank(definitions[k].label),status:'ready',loadedAt:now(),denied:true});
  })),
  loadFailed:()=>Promise.all(Object.keys(definitions).filter(k=>state[k].status==='error').map(load)),
  /** A local change after a save. A list that never loaded stays "not loaded" rather than looking complete. */
  change(k,update){touched[k]=true;if(state[k].loadedAt)set(k,{data:typeof update==='function'?update(state[k].data):update});},
  /** A complete list fetched elsewhere. */
  replace(k,data){tickets[k]++;set(k,{data,status:'ready',error:'',loadedAt:now()});},
  reset(){reset();onChange?.(state);},
 };
}

export const isReady=r=>!!r.loadedAt;
// The error stays until a retry succeeds, so the page does not flicker (or lose a form) while retrying.
export const isStale=r=>!!r.loadedAt&&!!r.error;
export const isFailed=r=>!r.loadedAt&&!!r.error;

export function useResources(fetcher){
 const box=useRef(null),[state,setState]=useState(()=>{box.current=createResources({fetcher,onChange:s=>setState(s)});return box.current.get();});
 return [state,box.current];
}

/** Loads one thing for one page: data, its error, a retry, and the last good data when a reload fails. */
export function useLoad(load,deps,again=0){
 const [s,setS]=useState({data:null,error:'',loading:true,status:0}),[n,setN]=useState(0),first=useRef(true);
 const id=useMemo(()=>({}),deps);const shown=useRef(id);
 useEffect(()=>{
  let alive=true;
  // Another subject (patient, date range…) must not show the previous one's data.
  const fresh=shown.current!==id;shown.current=id;
  setS(p=>({...p,...(fresh&&!first.current?{data:null}:{}),error:'',loading:true}));first.current=false;
  Promise.resolve().then(load).then(data=>{if(alive)setS({data,error:'',loading:false,status:200});}).catch(e=>{if(alive)setS(p=>({...p,error:e.message,loading:false,status:e.status||0}));});
  const online=()=>setS(p=>{if(p.error)setN(x=>x+1);return p;});
  window.addEventListener('online',online);
  return()=>{alive=false;window.removeEventListener('online',online);};
 },[id,n,again]);
 return {...s,retry:()=>setN(x=>x+1),setData:u=>setS(p=>({...p,data:typeof u==='function'?u(p.data):u}))};
}
