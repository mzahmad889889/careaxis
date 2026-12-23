import { AsyncLocalStorage } from 'node:async_hooks';

// Who is making the current request, and what each role may do. The server enforces these
// permissions on every route; hiding buttons in the web app is only a convenience.
// tenant: the workspace (organization) the user belongs to.
export type SessionUser={id:string;name:string;email:string;role:Role;doctorId:string|null;owner:boolean;tenant:string;branchIds?:string[];branch?:string};
// branchIds: the branches a staff account may work in (administrators: every branch). branch: the one this request is for.
export const MAIN_BRANCH='main',ALL_BRANCHES='all';
export const ROLES=['admin','reception','lab','doctor','pharmacy','accounts'] as const;
export type Role=typeof ROLES[number];
export const ROLE_LABELS:Record<Role,string>={admin:'Administrator',reception:'Receptionist',lab:'Lab assistant',doctor:'Doctor',pharmacy:'Pharmacist',accounts:'Accountant'};

const ALL=['patients.view','patients.edit','patients.delete','doctors.view','doctors.manage','catalog.view','catalog.manage',
 'orders.view','orders.create','orders.process','samples.collect','samples.reject','results.enter','results.review',
 'medicines.view','medicines.manage','sales.view','sales.create','payments.view','payments.record','payments.void',
 'expenses.manage','accounting.view','users.manage','suggestions.create','suggestions.view'] as const;
export type Capability=typeof ALL[number];
export const CAPABILITIES:Record<Role,readonly Capability[]>={
 admin:ALL,
 reception:['patients.view','patients.edit','doctors.view','catalog.view','orders.view','orders.create','samples.collect','payments.view','payments.record','suggestions.view'],
 lab:['patients.view','doctors.view','catalog.view','orders.view','orders.create','orders.process','samples.collect','samples.reject','results.enter','suggestions.view'],
 doctor:['patients.view','doctors.view','catalog.view','orders.view','results.review','medicines.view','suggestions.view','suggestions.create'],
 pharmacy:['patients.view','doctors.view','medicines.view','medicines.manage','sales.view','sales.create','payments.view','payments.record','suggestions.view'],
 accounts:['patients.view','doctors.view','orders.view','sales.view','payments.view','payments.record','payments.void','expenses.manage','accounting.view'],
};
export const can=(user:SessionUser,cap:Capability)=>CAPABILITIES[user.role].includes(cap);

// Route → required capability. Routes not listed here are administrator-only.
const R=(method:string,pattern:string,cap:Capability|null):[string,RegExp,Capability|null]=>[method,new RegExp('^/api/'+pattern+'$'),cap];
const ID='[^/]+';
export const ROUTE_RULES:[string,RegExp,Capability|null][]=[
 R('GET','me',null),R('PATCH','me',null),R('POST','me/password',null),R('POST','logout',null),R('POST',`requests/${ID}/resolve`,null),
 R('GET','organization',null),R('GET','branches',null),R('GET','organization/logo',null),
 R('GET','notifications',null),R('GET','dashboard',null),R('POST','notifications/read',null),
 R('GET',`patients/${ID}/record`,'patients.view'),R('POST',`patients/${ID}/suggestions`,'suggestions.create'),
 R('GET','suggestions','suggestions.view'),R('POST',`suggestions/${ID}/cancel`,'suggestions.create'),
 R('GET','patients',          'patients.view'),
 R('POST','patients',         'patients.edit'),R('PUT',`patients/${ID}`,'patients.edit'),R('PATCH',`patients/${ID}`,'patients.edit'),
 R('DELETE',`patients/${ID}`, 'patients.delete'),R('POST',`patients/${ID}/(archive|restore)`,'patients.delete'),
 R('GET','doctors','doctors.view'),R('POST','doctors','doctors.manage'),R('PATCH',`doctors/${ID}`,'doctors.manage'),
 R('GET','catalog','catalog.view'),R('POST','catalog','catalog.manage'),R('PATCH',`catalog/${ID}`,'catalog.manage'),
 R('GET','lab-packages','catalog.view'),R('POST','lab-packages','catalog.manage'),R('PATCH',`lab-packages/${ID}`,'catalog.manage'),
 R('GET',`patients/${ID}/visits`,'payments.view'),R('POST',`patients/${ID}/visits`,'patients.edit'),R('POST',`visits/${ID}/void`,'payments.void'),
 R('GET',`patients/${ID}/bills`,'payments.view'),R('POST','checkout','payments.record'),
 R('GET','orders','orders.view'),R('POST','orders','orders.create'),R('PATCH',`orders/${ID}`,'orders.process'),
 R('GET',`orders/${ID}/samples`,'orders.view'),
 R('GET',`samples/${ID}`,'samples.collect'),R('POST',`samples/${ID}/collect`,'samples.collect'),
 R('POST',`samples/${ID}/(reject|replacement)`,'samples.reject'),
 R('PUT',`orders/${ID}/results`,'results.enter'),R('POST',`orders/${ID}/(verify|return)`,'results.review'),
 R('GET','medicines','medicines.view'),R('GET','medicines/starter','medicines.manage'),R('POST','medicines/starter/load','medicines.manage'),R('GET',`medicines/${ID}/movements`,'medicines.view'),
 R('POST','medicines','medicines.manage'),R('POST','medicines/import','medicines.manage'),R('PATCH',`medicines/${ID}`,'medicines.manage'),R('PUT',`medicines/${ID}/stock`,'medicines.manage'),R('POST',`medicines/${ID}/transfer`,'medicines.manage'),
 R('GET','pharmacy/sales','sales.view'),R('GET','pharmacy/settings','medicines.view'),R('PUT','pharmacy/settings','medicines.manage'),R('GET',`medicines/barcode/${ID}`,'medicines.view'),R('POST','pharmacy/sales','sales.create'),
 R('GET','payments','payments.view'),R('POST','payments','payments.record'),R('POST',`payments/${ID}/void`,'payments.void'),
 R('GET','expenses','expenses.manage'),R('POST','expenses','expenses.manage'),R('POST',`expenses/${ID}/void`,'expenses.manage'),
 R('GET','accounting/summary','accounting.view'),
 // Report header and signatures: read by everyone who prints reports; changed by administrators (no PUT rule).
 R('GET','report-settings','orders.view'),
 // Dental treatments: everyone who sees patients can see the price list; only administrators change it (no rule).
 R('GET','dental/treatments','patients.view'),
 // Tooth chart and notes: viewed by everyone who sees the patient; the handler lets only the dentist or an administrator change them.
 R('GET',`patients/${ID}/dental`,'patients.view'),R('PUT',`patients/${ID}/dental/teeth/${ID}`,'patients.view'),R('POST',`patients/${ID}/dental/notes`,'patients.view'),
 // The handler also requires entering results with creating orders, or reviewing results.
 R('POST','lab-reports','orders.view'),
];
/** The capability a request needs, undefined when no rule matches (then only administrators may proceed). */
export function requiredCapability(method:string,path:string):Capability|null|undefined{
 const m=method==='HEAD'?'GET':method;
 const rule=ROUTE_RULES.find(([rm,re])=>rm===m&&re.test(path));
 return rule?rule[2]:undefined;
}

const context=new AsyncLocalStorage<SessionUser>();
export const runAs=<T>(user:SessionUser,fn:()=>T)=>context.run(user,fn);
export function currentUser():SessionUser{const u=context.getStore();if(!u)throw new Error('No signed-in user for this request.');return u;}
/** Email recorded on everything the current user does. */
export const currentActor=()=>currentUser().email;
/** Workspace of the signed-in user; throws outside a signed-in request so data can never leak across workspaces. */
export const currentTenant=()=>currentUser().tenant;
/** Branch of this request, already checked against the user's branches (ALL_BRANCHES: an administrator viewing everything). */
export const currentBranch=()=>currentUser().branch??MAIN_BRANCH;
