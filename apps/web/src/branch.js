// The clinic's branches and the one this browser tab works in. Every request names it (api.js) and the
// server checks it against the signed-in user, so two tabs can be open in two branches without mixing.
export const MAIN='main',ALL='all';
const KEY='careaxis.branch';
const storage=()=>{try{return window.sessionStorage;}catch{return null;}};
let active=storage()?.getItem(KEY)||'',list=[];
export const activeBranch=()=>active;
export const branches=()=>list;
export const inAllBranches=()=>active===ALL;
export function setActiveBranch(id){active=id;try{storage()?.setItem(KEY,id);}catch{/* storage unavailable */}}
export function setBranches(all,id){list=all||[];setActiveBranch(id||MAIN);}
/** The branch a record belongs to; null while the clinic has only one, so nothing about branches is shown. */
export const branchOf=record=>list.length>1?list.find(b=>b.id===(record?.branchId||MAIN))||null:null;
/** The branch to print on a new record of this tab. */
export const printBranch=record=>branchOf(record||{branchId:active});
/** Records of another branch are readable in the patient's history but cannot be opened from here. */
export const isHere=record=>list.length<2||active===ALL||(record?.branchId||MAIN)===active;
