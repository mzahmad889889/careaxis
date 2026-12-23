import React,{useState} from 'react';
import {Icon,money} from './ui.jsx';
import {t} from './i18n.js';

// Plans as shown on the home page, at sign-up and in Settings. Prices and modules come from the server.
// A plan is a record of what the clinic pays for: it does not switch any screen on or off yet.
export const MODULES=[['clinic','Clinic','Patients, doctors, visit slips and doctor fee bills'],['lab','Laboratory','Lab orders, barcode samples, results and printed reports'],['pharmacy','Pharmacy','Medicine stock, sales and low-stock alerts'],['dental','Dental','Tooth chart, treatments and dental bills'],['accounting','Accounting','Payments, expenses, profit and charts']];
// What each module does today. Shown on the plan cards; only features that exist are listed.
export const MODULE_FEATURES={
 clinic:['doctor',['Patient registration and full records','Doctors with categories and fees','Visit slips and doctor fee bills','Doctor suggestions for tests and medicines','Patient analytics']],
 lab:['lab',['Lab orders, tests and packages','Barcode labels for every sample','Sample collection, rejection and recollection','Result entry with doctor review','Verified A4 reports and 80 mm slips']],
 pharmacy:['pill',['Medicine stock with low-stock alerts','Barcode scanner support','Counter sales with discounts','80 mm receipts','Medicine list import from Excel (CSV)']],
 dental:['tooth',['Tooth chart with tooth surfaces','Treatment notes for each patient','Treatments and packages with prices','Dental bills with discounts']],
 accounting:['wallet',['Payments and amounts due','Expenses by category','Income, stock and profit summary','Charts for any date range']],
};
export const moduleNames=ids=>MODULES.filter(([id])=>ids?.includes(id)).map(([,n])=>t(n)).join(' · ');
/** Same rule as customPrice() on the server, which decides: never more than a plan that has all the chosen modules. */
export const customPrice=(ids,o)=>Math.min(ids.reduce((n,id)=>n+(o.modulePrices[id]||0),0),...o.plans.filter(p=>ids.every(id=>p.modules.includes(id))).map(p=>p.price));
export const planPrice=(choice,o)=>choice.planId==='custom'?customPrice(choice.modules||[],o):o.plans.find(p=>p.id===choice.planId)?.price||0;
export const planReady=c=>!!c.planId&&(c.planId!=='custom'||c.modules?.length>0);
/** The plan part of a request: modules are sent only for a custom plan. */
export const planPayload=c=>c.planId==='custom'?{planId:'custom',modules:c.modules}:{planId:c.planId};
export const recommended=plans=>(plans.find(p=>p.id==='pro')||plans[Math.floor((plans.length-1)/2)])?.id||'';

export function ModuleChecks({options,value,onChange}){
 const ids=value||[];
 return <div className="module-checks" role="group" aria-label={t('Modules')}>{MODULES.map(([id,name,what])=><label key={id} className={'role-option'+(ids.includes(id)?' chosen':'')}><input type="checkbox" checked={ids.includes(id)} onChange={()=>onChange(ids.includes(id)?ids.filter(x=>x!==id):[...ids,id])}/><span><strong>{t(name)} · {money(options.modulePrices[id])}</strong><small>{t(what)}</small></span></label>)}</div>;
}
/** The best fixed plan when it costs no more than the chosen modules and has more in it. */
export function CustomHint({options,modules}){
 const price=customPrice(modules,options),better=modules.length?options.plans.find(p=>p.price<=price&&p.modules.length>modules.length&&modules.every(id=>p.modules.includes(id))):null;
 return better?<p className="hint">{t('The {plan} plan has more modules for the same price.',{plan:t(better.name)})}</p>:null;
}
/** Every module with what it does; modules outside the plan are marked, so plans can be compared line by line.  Modules start closed on phones, where three long lists would hide the next plan. */
export function PlanFeatures({plan}){
 const [open]=useState(()=>!window.matchMedia?.('(max-width: 760px)').matches);
 return <div className="plan-features">
  {MODULES.map(([id,name])=>{const [icon,list]=MODULE_FEATURES[id],on=plan.modules.includes(id);return <details key={id} open={open} className={on?'':'off'}><summary><Icon name={icon} size={17}/><strong>{t(name)}</strong>{!on&&<small>{t('Not included')}</small>}<Icon name="chevron" size={14}/></summary><ul>{list.map(f=><li key={f}><Icon name={on?'check':'close'} size={14}/><span>{t(f)}</span></li>)}</ul></details>;})}
  {plan.branches&&<p className="plan-branches"><Icon name="boxes" size={17}/><span><strong>{t('Multiple branches')}</strong><small>{t('Own stock, bills, accounts and staff for each branch, and combined accounts for the owner.')}</small></span></p>}
 </div>;
}
export function PlanPicker({options,value,onChange}){
 const choose=planId=>onChange({planId,modules:planId==='custom'?value.modules?.length?value.modules:['clinic']:[]});
 const custom=value.planId==='custom';
 return <><fieldset className="role-picker"><legend>{t('Plan')}</legend>
  {options.plans.map(p=><label key={p.id} className={'role-option'+(value.planId===p.id?' chosen':'')}><input type="radio" name="plan" value={p.id} checked={value.planId===p.id} onChange={()=>choose(p.id)}/><span><strong>{t(p.name)} · {t('{amount} per month',{amount:money(p.price)})}</strong><small>{moduleNames(p.modules)}{p.branches&&<> · {t('Multiple branches')}</>}</small>{p.description&&<small>{t(p.description)}</small>}</span></label>)}
  <label className={'role-option'+(custom?' chosen':'')}><input type="radio" name="plan" value="custom" checked={custom} onChange={()=>choose('custom')}/><span><strong>{t('Custom')}{custom&&value.modules?.length>0&&<> · {t('{amount} per month',{amount:money(customPrice(value.modules,options))})}</>}</strong><small>{t('Choose only the modules you need.')}</small></span></label>
 </fieldset>
 {custom&&<><ModuleChecks options={options} value={value.modules} onChange={modules=>onChange({planId:'custom',modules})}/>{value.modules?.length?<CustomHint options={options} modules={value.modules}/>:<p className="field-error" role="alert">{t('Choose at least one module.')}</p>}</>}</>;
}
