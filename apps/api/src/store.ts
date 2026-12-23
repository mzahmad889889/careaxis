import mongoose from 'mongoose';
export type Data = {id:string; [key:string]:any};
export interface Store {
 list(kind:string,tenant:string):Promise<Data[]>;
 add(kind:string,tenant:string,data:Data):Promise<Data>;
 // expectedStatus / expectedRev: the update only applies if the stored record still has that status / revision.
 update(kind:string,tenant:string,id:string,changes:object,expectedStatus?:string,expectedRev?:number):Promise<Data|null>;
 /** Permanently deletes one record; returns false if it did not exist. */
 remove(kind:string,tenant:string,id:string):Promise<boolean>;
}
export class MemoryStore implements Store {
 private rows=new Map<string,Data[]>();
 async list(kind:string,tenant:string){return structuredClone(this.rows.get(tenant+':'+kind)||[]);}
 async add(kind:string,tenant:string,data:Data){const key=tenant+':'+kind;const rows=this.rows.get(key)||[];if(rows.some(r=>r.id===data.id))throw Object.assign(new Error('Duplicate record.'),{status:409});if(data.dedupe&&rows.some(r=>r.dedupe===data.dedupe))throw Object.assign(new Error('Patient already registered.'),{status:409});rows.push(structuredClone(data));this.rows.set(key,rows);return data;}
 async update(kind:string,tenant:string,id:string,changes:object,expectedStatus?:string,expectedRev?:number){const row=(this.rows.get(tenant+':'+kind)||[]).find(r=>r.id===id);if(!row||(expectedStatus!==undefined&&row.status!==expectedStatus)||(expectedRev!==undefined&&(row.rev??0)!==expectedRev))return null;Object.assign(row,changes);return structuredClone(row);}
 async remove(kind:string,tenant:string,id:string){const rows=this.rows.get(tenant+':'+kind)||[];const i=rows.findIndex(r=>r.id===id);if(i<0)return false;rows.splice(i,1);return true;}
}
const schema=new mongoose.Schema({kind:String,tenant:String,id:String,dedupe:String,data:mongoose.Schema.Types.Mixed});
schema.index({tenant:1,kind:1,id:1},{unique:true});
schema.index({tenant:1,kind:1,dedupe:1},{unique:true,partialFilterExpression:{dedupe:{$type:'string'}}});
const Entity=mongoose.model('CareAxisEntity',schema);
export class MongoStore implements Store {
 // In the order they were added, like MemoryStore: MongoDB itself answers in the order of the index, which is by random id.
 async list(kind:string,tenant:string){const at=(r:{_id:unknown})=>String(r._id);return (await Entity.find({kind,tenant}).lean()).sort((a,b)=>at(a)<at(b)?-1:1).map(r=>r.data as Data);}
 async add(kind:string,tenant:string,data:Data){try{await Entity.create({kind,tenant,id:data.id,dedupe:data.dedupe,data});return data;}catch(e:any){if(e.code===11000)throw Object.assign(new Error('Duplicate record.'),{status:409});throw e;}}
 async update(kind:string,tenant:string,id:string,changes:object,expectedStatus?:string,expectedRev?:number){const updates:Record<string,unknown>=Object.fromEntries(Object.entries(changes).map(([k,v])=>['data.'+k,v]));const unset:Record<string,1>={};if('dedupe' in changes){const d=(changes as any).dedupe;if(typeof d==='string')updates.dedupe=d;else unset.dedupe=1;}const filter={kind,tenant,id,...(expectedStatus!==undefined?{'data.status':expectedStatus}:{}),...(expectedRev!==undefined?{'data.rev':expectedRev===0?{$in:[0,null]}:expectedRev}:{})};try{return (await Entity.findOneAndUpdate(filter,{$set:updates,...(Object.keys(unset).length?{$unset:unset}:{})},{returnDocument:'after'}).lean())?.data||null;}catch(e:any){if(e.code===11000)throw Object.assign(new Error('Duplicate record.'),{status:409});throw e;}}
 async remove(kind:string,tenant:string,id:string){return (await Entity.deleteOne({kind,tenant,id})).deletedCount===1;}
}
export async function connectStore(uri:string){await mongoose.connect(uri);await Entity.init();return new MongoStore();}
