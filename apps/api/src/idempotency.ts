import type { Express, Request, Response, NextFunction } from 'express';
import { createHmac,randomBytes } from 'node:crypto';
import { currentBranch,currentUser } from './access.js';

// Protects against saving something twice when the connection drops after a form is submitted.
// The browser sends an X-Idempotency-Key with each create request. If the answer was lost, it asks
// /api/requests/:key/resolve what happened: the original answer is returned, or, if the request never
// arrived, its key is closed so a late copy is refused. If it may have been forgotten meanwhile, the
// answer is "unknown", never "not received". Kept in memory per signed-in user, like sessions.
type Saved={status:number;body:unknown};
type Entry={at:number;fingerprint:string;done:Promise<Saved|null>;settle:(s:Saved)=>void;result:Saved|null;closed:boolean};
const KEEP_MS=60*60_000,MAX_PER_USER=200,KEY=/^[A-Za-z0-9-]{16,64}$/;
/** Requests that create something and would be duplicated if sent twice. */
const PROTECTED=/^\/api\/(patients|patients\/[^/]+\/(suggestions|visits|dental\/notes)|orders|doctors|catalog|lab-packages|medicines(\/import|\/[^/]+\/transfer)?|branches|dental\/treatments|checkout|pharmacy\/sales|payments|expenses|users|lab-reports)$/;

export function registerIdempotency(app:Express,now=()=>Date.now()){
 const secret=randomBytes(32);
 const users=new Map<string,Map<string,Entry>>();
 // Per user, when the newest forgotten request had arrived: nothing can be said about requests up to then.
 const forgotten=new Map<string,number>();
 const forget=(id:string,entries:Map<string,Entry>,key:string,e:Entry)=>{entries.delete(key);forgotten.set(id,Math.max(forgotten.get(id)??0,e.at));};
 const userId=()=>{const u=currentUser();return [u.tenant,u.id,u.role].join('|');};
 const mine=()=>{
  const id=userId();
  for(const [k,entries] of users){for(const [key,e] of entries)if(now()-e.at>KEEP_MS)forget(k,entries,key,e);if(!entries.size)users.delete(k);}
  let entries=users.get(id);if(!entries){entries=new Map();users.set(id,entries);}
  return entries;
 };
 const open=(entries:Map<string,Entry>,key:string,fingerprint:string)=>{
  // Oldest finished entries go first; a request still running is never forgotten.
  if(entries.size>=MAX_PER_USER)for(const [k,e] of entries)if(e.result||e.closed){forget(userId(),entries,k,e);break;}
  let settle!:(s:Saved)=>void;const done=new Promise<Saved|null>(ok=>{settle=ok;});
  const entry:Entry={at:now(),fingerprint,done,settle:s=>{entry.result=s;settle(s);},result:null,closed:false};
  entries.set(key,entry);return entry;
 };

 app.post('/api/requests/:key/resolve',async(req,res)=>{
  const key=String(req.params.key);
  if(!KEY.test(key)){res.status(400).json({error:'Invalid request key.'});return;}
  const entries=mine(),entry=entries.get(key);
  // `ago` is how long ago the browser sent it. A minute is added for slow connections.
  const ago=Number(req.body?.ago);
  if(!entry&&Number.isFinite(ago)&&now()-Math.max(0,ago)-60_000<=(forgotten.get(userId())??0)){res.json({state:'unknown'});return;}
  if(!entry){open(entries,key,'').closed=true;res.json({state:'not-received'});return;}
  if(entry.closed){res.json({state:'not-received'});return;}
  if(!entry.result){res.json({state:'running'});return;}
  res.json({state:'finished',status:entry.result.status,body:entry.result.body});
 });

 app.use(async(req:Request,res:Response,next:NextFunction)=>{
  const key=req.get('x-idempotency-key');
  if(req.method!=='POST'||key===undefined||!PROTECTED.test(req.path)){next();return;}
  if(!KEY.test(key)){res.status(400).json({error:'Invalid request key.'});return;}
  const entries=mine(),fingerprint=createHmac('sha256',secret).update(currentBranch()+'\n'+req.path+'\n'+JSON.stringify(req.body??null)).digest('hex'),existing=entries.get(key);
  if(existing){
   if(existing.closed||existing.fingerprint!==fingerprint){res.status(409).json({error:'This submission was already closed. Check whether it was saved, then submit again.'});return;}
   const saved=await existing.done;
   if(saved)res.status(saved.status).json(saved.body);
   return;
  }
  const entry=open(entries,key,fingerprint),json=res.json.bind(res);
  res.json=(body:unknown)=>{if(!entry.result)entry.settle({status:res.statusCode,body});return json(body);};
  next();
 });
}
