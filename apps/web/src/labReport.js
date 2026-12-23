// Printed laboratory reports: an A4 page per test (a package prints as one page with its tests), laid
// out like the laboratory's own report forms, and an 80 mm thermal slip of the same results. Both are
// printed from a hidden frame (receipt.js) and every value is escaped.
import {printHtml,placeOf} from './receipt.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const lines=s=>esc(s).replace(/\n/g,'<br>');
const pad=n=>String(n).padStart(2,'0');
/** 25/11/2026 09:24 */
export const stamp=v=>{if(!v)return '';const d=new Date(v);return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;};

const NUM='(-?\\d+(?:\\.\\d+)?)';
const NONE={low:null,high:null};
/**
 * Reads limits from the reference text the laboratory keeps on its template, for the patient's sex:
 * "15 - 45", "Less than 200", "Up to 40", "> 40", "M: 0.7 - 1.3 | F: 0.6 - 1.1". Anything else (several
 * lines, "Negative", "Nil") gives no limits, so the result is not flagged.
 */
export function limitsFor(reference,sex){
 if(!reference||reference.includes('\n'))return NONE;
 let s=reference.trim();
 const bySex=s.match(/^M:\s*(.+?)\s*\|\s*F:\s*(.+)$/i);
 if(bySex){if(sex==='Male')s=bySex[1];else if(sex==='Female')s=bySex[2];else return NONE;}
 let m;
 // A range written backwards ("45 - 15") is not trusted for flags.
 if((m=s.match(new RegExp(`^${NUM}\\s*[-–]\\s*${NUM}$`))))return Number(m[1])<=Number(m[2])?{low:Number(m[1]),high:Number(m[2])}:NONE;
 if((m=s.match(new RegExp(`^(?:less than|up to|below|<=?|≤)\\s*${NUM}$`,'i'))))return {low:null,high:Number(m[1])};
 if((m=s.match(new RegExp(`^(?:more than|greater than|above|>=?|≥)\\s*${NUM}$`,'i'))))return {low:Number(m[1]),high:null};
 return NONE;
}
const arrow=f=>f==='High'?'↑':f==='Low'?'↓':'';
const refOf=r=>r.reference??(r.low!=null&&r.high!=null?`${r.low} - ${r.high}`:r.low!=null?`≥ ${r.low}`:r.high!=null?`≤ ${r.high}`:'');
/** A typed result as a number ("1,200", ".5", "-2"), or null when it is text such as Negative or "<0.1". */
export function numberOf(text){
 const v=String(text).trim();
 if(/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v))return Number(v.replace(/,/g,''));
 return /^-?(\d+(\.\d+)?|\.\d+)$/.test(v)?Number(v):null;
}

/** One page per package (its tests together) and per single test, each with its results in order. */
export function reportPages(order){
 const ofTest=id=>(order.results||[]).filter(r=>r.testId===id);
 const titleOf=x=>x.template?.title||x.name;
 const pages=(order.packages||[]).map(p=>({title:p.reportTitle||p.name,results:order.tests.filter(x=>x.packageId===p.id).flatMap(x=>ofTest(x.id)).map(r=>p.reportSection?{...r,section:p.reportSection}:r),testIds:order.tests.filter(x=>x.packageId===p.id).map(x=>x.id)}));
 for(const x of order.tests.filter(x=>!x.packageId))pages.push({title:titleOf(x),results:ofTest(x.id),testIds:[x.id]});
 return pages.filter(p=>p.results.length);
}
const bySection=results=>{const out=[];for(const r of results){const name=r.section||'';const last=out[out.length-1];if(last&&last.name===name)last.rows.push(r);else out.push({name,rows:[r]});}return out;};

const A4_STYLE=`@page{size:A4;margin:12mm 14mm}
*{box-sizing:border-box}body{margin:0;font:13px/1.4 Arial,Helvetica,sans-serif;color:#111;background:#fff}
.page{page-break-after:always}.page:last-child{page-break-after:auto}
.head{display:flex;align-items:center;gap:18px;padding-bottom:12px;border-bottom:3px solid #1a6fd8}
.head img{width:110px;height:auto;max-height:90px;object-fit:contain}
.head h1{margin:0;font-size:30px;color:#e21b23;letter-spacing:.2px}.head h1 span{color:#1a6fd8}.head p{margin:2px 0;font-weight:700;font-size:13px}
.info{display:grid;grid-template-columns:1fr 1fr;gap:3px 30px;padding:14px 4px;border-bottom:3px solid #d6d6d6}
.info div{font-size:13px}.info b{display:inline-block;min-width:118px}
h2{text-align:center;font-size:19px;margin:12px 0 6px}
table{width:100%;border-collapse:collapse}th{background:#e8f0fb;color:#1a6fd8;text-align:left;padding:5px 6px;font-size:14px}
th.c,td.c{text-align:center}td{padding:6px;border-bottom:1px solid #d0d0d0;vertical-align:top}
tr.sec td{color:#e21b23;font-weight:700;border-bottom:0;padding-top:10px}
.wait{border:2px solid #c00;color:#c00;text-align:center;font-weight:700;padding:4px;margin-top:8px}td.res{font-weight:600}td.abn{font-weight:800}
.notes{margin-top:12px;font-size:13px}.notes b{margin-right:6px}
.signs{display:flex;gap:40px;margin-top:46px}.sign{flex:1;max-width:45%}.sign hr{border:0;border-top:1px solid #111;width:190px;margin:0 0 4px}
.sign strong{display:block}.sign small{display:block;color:#666;font-size:11.5px;line-height:1.3}
.demo{border:1px solid #c00;color:#c00;text-align:center;font-weight:700;padding:4px;margin-top:8px}`;

const WAIT='AWAITING VERIFICATION · NOT A FINAL REPORT';
/** Report heading: the saved one, or the workspace name with "LABORATORY" (printed in blue) as its last word. */
export const headingOf=(heading,organization)=>{const h=(heading||'').trim()||organization.replace(/\s+(clinic|laboratory|lab)$/i,'')+' LABORATORY',m=h.match(/^(.*\s)(laboratory|lab)$/i);return m?[m[1],m[2]]:[h,''];};
/** A4 report, one page per test or package. settings: the workspace's report header and signatures. */
export function reportA4Html({order,patient,doctorName,organization,logo,settings,collectedOn,demo}){
 const s=settings||{},contact=[s.phone&&`Phone: ${s.phone}`,s.email&&`Email: ${s.email}`].filter(Boolean).join('     ');
 const sexAge=patient?`${esc(patient.ageText||'')} / ${esc(patient.sex||'')}`:'';
 const head=`<div class="head">${logo?`<img src="${esc(logo)}" alt="">`:''}<div><h1>${esc(headingOf(s.heading,organization)[0])}<span>${esc(headingOf(s.heading,organization)[1])}</span></h1>${s.address?`<p>${esc(s.address)}</p>`:''}${contact?`<p>${esc(contact)}</p>`:''}</div></div>`;
 const info=testIds=>`<div class="info">
<div><b>Patient Name:</b> ${esc(order.patientName)}</div><div><b>Sample Collected At:</b> ${esc(s.collectedAt||organization)}</div>
<div><b>Age / Sex:</b> ${sexAge}</div><div><b>Registered on:</b> ${esc(stamp(order.createdAt))}</div>
<div><b>Patient ID:</b> ${esc(patient?.mrn||'')}</div><div><b>Collected on:</b> ${esc(stamp(collectedOn?.(testIds)))}</div>
<div><b>Ref. By Dr.:</b> ${esc(doctorName||'')}</div><div><b>Reported on:</b> ${esc(stamp(order.verifiedAt||order.submittedAt))}</div></div>`;
 const signs=(s.signatures||[]).filter(x=>x.title||x.lines);
 const page=p=>`<section class="page">${head}${info(p.testIds)}${demo?'<div class="demo">DEMONSTRATION REPORT · FICTIONAL DATA · NOT FOR CLINICAL USE</div>':''}${order.status==='Verified'?'':`<div class="wait">${WAIT}</div>`}
<h2>${esc(p.title)}</h2>
<table><thead><tr><th style="width:38%">Investigation</th><th class="c" style="width:18%">Result</th><th>Reference Value</th><th class="c" style="width:14%">Unit</th></tr></thead><tbody>
${bySection(p.results).map(sec=>`${sec.name?`<tr class="sec"><td colspan="4">${esc(sec.name)}</td></tr>`:''}${sec.rows.map(r=>`<tr><td>${esc(r.parameter)}</td><td class="c res${r.flag==='High'||r.flag==='Low'?' abn':''}">${esc(r.value)} ${arrow(r.flag)}</td><td>${lines(refOf(r))}</td><td class="c">${esc(r.unit||'')}</td></tr>`).join('')}`).join('')}
</tbody></table>
<div class="notes"><b>Notes:</b>${order.reportNotes?lines(order.reportNotes):'______________________________________________________________'}</div>
${signs.length?`<div class="signs">${signs.map(x=>`<div class="sign"><hr><strong>${esc(x.title)}</strong>${x.lines?`<small>${lines(x.lines)}</small>`:''}</div>`).join('')}</div>`:''}
</section>`;
 return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(order.number)}</title><style>${A4_STYLE}</style></head><body>${reportPages(order).map(page).join('')}</body></html>`;
}

/** On the narrow slip, a range written by sex shows only the patient's own ("M: 0.7 - 1.3 | F: …" → "0.7 - 1.3"). */
const slipRef=(r,sex)=>{const ref=refOf(r),m=ref.match(/^M:\s*(.+?)\s*\|\s*F:\s*(.+)$/i);return m&&sex==='Male'?m[1]:m&&sex==='Female'?m[2]:ref;};
/** 80 mm thermal slip: patient lines, then every result as Parameter / Result / Unit / Ref / Flag. */
export function reportSlipHtml({order,patient,doctorName,organization,branch,sampleIds,demo}){
 const sampleTypes=[...new Set(order.tests.map(x=>x.sample).filter(x=>x&&x!=='Not set'))].join(', ');
 const rows=reportPages(order).map(p=>`<tr><td colspan="5" class="title">${esc(p.title)}</td></tr>${bySection(p.results).map(sec=>`${sec.name?`<tr><td colspan="5" class="sec">${esc(sec.name)}</td></tr>`:''}${sec.rows.map(r=>`<tr><td>${esc(r.parameter)}</td><td class="b">${esc(r.value)}</td><td class="u">${esc(r.unit||'')}</td><td>${lines(slipRef(r,patient?.sex))}</td><td class="f">${arrow(r.flag)}</td></tr>`).join('')}`).join('')}`).join('');
 return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(order.number)}</title><style>
@page{size:80mm auto;margin:0}*{box-sizing:border-box}
body{margin:0;width:80mm;padding:4mm 3mm 6mm;font:11px/1.3 Arial,Helvetica,sans-serif;color:#000;background:#fff}
h1{font-size:15px;text-align:center;margin:0 0 6px;text-transform:uppercase}
.kv{font-size:12px;font-weight:700;margin:1px 0}.kv span{font-weight:400}
hr{border:0;border-top:1px dashed #000;margin:5px 0}
table{width:100%;border-collapse:collapse}th{text-align:left;font-size:10px;border-bottom:1px solid #000}td{padding:1px 1px;vertical-align:top;font-size:10.5px}
.b{font-weight:700}.u{white-space:nowrap}.f{text-align:center;font-weight:700}.title{font-weight:700;font-size:12px;padding-top:5px}.sec{font-weight:700;font-size:10px;padding-top:3px}
.small{font-size:10px;text-align:center}
</style></head><body>
<h1>${esc(organization)}</h1>${placeOf(branch)}
<div class="kv">Name: <span>${esc(order.patientName)}</span></div>
<div class="kv">Gender: <span>${esc(patient?.sex||'')}</span></div>
<div class="kv">Age: <span>${esc(patient?.ageText||'')}</span></div>
<div class="kv">MR no.: <span>${esc(patient?.mrn||'')}</span></div>
<div class="kv">Sample Type: <span>${esc(sampleTypes)}</span></div>
${sampleIds?.length?`<div class="kv">Sample ID: <span>${esc(sampleIds.join(', '))}</span></div>`:''}
${doctorName?`<div class="kv">Doctor: <span>${esc(doctorName)}</span></div>`:''}
<div class="kv">Run Time: <span>${esc(stamp(order.verifiedAt||order.submittedAt))}</span></div>
<div class="kv">Diagnosis:</div>
${order.status==='Verified'?'':`<div class="small"><b>${WAIT}</b></div>`}
${demo?'<div class="small">DEMO · FICTIONAL DATA · NOT FOR CLINICAL USE</div>':''}
<hr>
<table><thead><tr><th>Parameter</th><th>Result</th><th>Unit</th><th>Ref. Range</th><th>Flag</th></tr></thead><tbody>${rows}</tbody></table>
<hr>
${order.reportNotes?`<div><b>Notes:</b> ${lines(order.reportNotes)}</div>`:''}
<div class="small">${esc(order.number)}</div>
</body></html>`;
}

export const printReportA4=data=>printHtml(reportA4Html(data));
export const printReportSlip=data=>printHtml(reportSlipHtml(data));
