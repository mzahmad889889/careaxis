import React from 'react';
import brandLogo from './logo.svg?inline';
import {api,ageText} from './ui.jsx';
import {limitsFor,numberOf,printReportA4,printReportSlip} from './labReport.js';
import {printBranch} from './branch.js';
import {t} from './i18n.js';

// Shared by the order screen and the one-screen test report: result rows from a test's report template
// (the laboratory's own parameters, reference values and units) and printing.
export const templateOf=(test,catalog)=>test.template||catalog.find(c=>c.id===test.id)?.template||null;

/** A template row is numeric when a number is typed (flagged from its reference for the patient's sex), text otherwise. */
export const templatePayload=(r,sex)=>{
 const value=r.value.trim(),n=numberOf(value),base={testId:r.testId,section:r.section,parameter:r.parameter,reference:r.reference,unit:r.unit||null};
 return n!==null?{...base,type:'numeric',value:n,...limitsFor(r.reference,sex)}:{...base,type:'text',value};
};
/** ↑ or ↓ while typing, from the same limits the server uses. */
const liveFlag=(r,sex)=>{const n=numberOf(r.value),l=limitsFor(r.reference,sex);return n===null?'':l.high!==null&&n>l.high?'↑':l.low!==null&&n<l.low?'↓':'';};

/** The result fields of one test, laid out like its report. `index` is each row's position in the caller's list. */
export function TemplateFields({title,rows,sex,onValue}){
 return <section className="template-entry">
  <h4>{title}</h4>
  <div className="tablewrap"><table className="table compact sale-lines"><thead><tr><th>{t('Investigation')}</th><th>{t('Result')}</th><th>{t('Unit')}</th><th>{t('Reference value')}</th></tr></thead>
   <tbody>{rows.map((r,i)=><React.Fragment key={r.index}>
    {r.section&&rows[i-1]?.section!==r.section&&<tr className="section-row"><th colSpan={4}>{r.section}</th></tr>}
    <tr><td>{r.parameter}</td><td><span className="result-input"><input aria-label={t('Result for {name}',{name:r.parameter})} maxLength={200} value={r.value} onChange={e=>onValue(r.index,e.target.value)}/><b className="live-flag" aria-hidden="true">{liveFlag(r,sex)}</b></span></td><td>{r.unit||'—'}</td><td className="pre-line">{r.reference||'—'}</td></tr>
   </React.Fragment>)}</tbody></table></div>
 </section>;
}

/** The workspace logo as a data URL for the printed report, or null when there is none (the CareAxis logo is printed then). */
const logoData=async()=>{try{const r=await fetch('/api/organization/logo',{credentials:'same-origin',cache:'no-cache'});if(!r.ok)return null;const b=await r.blob();return await new Promise(ok=>{const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=()=>ok(null);f.readAsDataURL(b);});}catch{return null;}};

/** Prints an order's report: 'a4' (one page per test or package) or 'slip' (80 mm). */
export async function printOrderReport({kind,order,patient,doctors,catalog,organizationName,demo}){
 const place=printBranch({branchId:order.branchId});
 const [settings,samples]=await Promise.all([api('report-settings'+(place?'?branch='+encodeURIComponent(place.id):'')),order.sampleTracking?api(`orders/${order.id}/samples`).catch(()=>[]):Promise.resolve([])]);
 const collected=samples.filter(s=>s.status==='Collected'&&s.collectedAt);
 const collectedOn=ids=>collected.filter(s=>ids.includes(s.testId)).map(s=>s.collectedAt).sort().pop()||order.history.find(h=>h.status==='Collected')?.at;
 // Orders made before templates existed print with the template shown on screen (the catalog's).
 const data={order:{...order,tests:order.tests.map(x=>({...x,template:templateOf(x,catalog)}))},patient:patient?{mrn:patient.mrn,sex:patient.sex,ageText:ageText(patient)}:null,doctorName:doctors.find(d=>d.id===patient?.doctorId)?.name,organization:organizationName,branch:place,demo,settings};
 if(kind==='a4')printReportA4({...data,collectedOn,logo:await logoData()||brandLogo});
 else printReportSlip({...data,sampleIds:collected.length?collected.map(s=>s.id):order.sampleLabel?[order.sampleLabel]:[]});
}
