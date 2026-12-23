// 80 mm thermal receipt. Printed from a hidden frame with its own page size, so A4 reports and
// sample labels keep their print settings. Works with any thermal printer installed in the operating
// system (choose it in the print dialog; set paper to 80 mm and margins to none).

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rs=n=>{const v=Number(n||0);return 'Rs. '+v.toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});};
const when=v=>new Date(v).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});

/** Name, address and phone of the branch, for clinics with more than one. */
export const placeOf=b=>b?`<div class="center small">${[b.name,b.address,b.phone].filter(Boolean).map(esc).join('<br>')}</div>`:'';
const offText=(type,value)=>!value?'':type==='amount'?` −${rs(value)}`:` −${value}%`;
const itemRows=items=>items.map(i=>{
 const gross=i.unitPrice*i.quantity,off=gross-i.lineTotal;
 return `<tr><td colspan="2" class="name">${esc([i.name,i.strength].filter(Boolean).join(' '))}</td></tr>
<tr><td class="muted">${i.quantity} × ${esc(rs(i.unitPrice))}${esc(offText(i.discountType,i.discount))}</td><td class="num">${esc(rs(i.lineTotal))}</td></tr>${off>0.004?`<tr><td class="muted small">Discount</td><td class="num small">−${esc(rs(off))}</td></tr>`:''}`;
}).join('');

/** One receipt for a counter checkout: doctor fee and lab bills, then medicines. All values are escaped. */
export function checkoutHtml({organization,branch,checkout:c}){
 const billRows=c.bills.map(b=>`<tr><td colspan="2" class="name">${esc(b.label)}</td></tr>
${b.detail?`<tr><td colspan="2" class="small">${esc(b.detail)}</td></tr>`:''}<tr><td class="muted">${esc(b.number)}</td><td class="num">${esc(rs(b.total))}</td></tr>
${b.discount>0.004?`<tr><td class="small">Discount${esc(offText(b.discountType,b.discountValue).replace(' −',' '))}</td><td class="num small">−${esc(rs(b.discount))}</td></tr>`:''}${b.previouslyPaid>0.004?`<tr><td class="small">Paid earlier</td><td class="num small">−${esc(rs(b.previouslyPaid))}</td></tr>`:''}`).join('');
 const due=Math.max(0,c.total-c.received);
 return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(c.number)}</title><style>
@page{size:80mm auto;margin:0}
*{box-sizing:border-box}
body{margin:0;width:80mm;padding:4mm 4mm 6mm;font:12px/1.35 'Courier New',ui-monospace,monospace;color:#000;background:#fff}
h1{font-size:15px;text-align:center;margin:0 0 2px}
.center{text-align:center}.muted{color:#000}.small{font-size:11px}
hr{border:0;border-top:1px dashed #000;margin:6px 0}
table{width:100%;border-collapse:collapse}td{padding:1px 0;vertical-align:top}.num{text-align:right;white-space:nowrap;padding-left:6px}
.name{font-weight:700;padding-top:4px}
.total td{font-size:14px;font-weight:700;padding-top:4px}
</style></head><body>
<h1>${esc(organization)}</h1>${placeOf(branch)}
<div class="center small">Receipt</div>
<hr>
<table>
<tr><td>Receipt</td><td class="num">${esc(c.number)}</td></tr>
<tr><td>Date</td><td class="num">${esc(when(c.createdAt))}</td></tr>
<tr><td>Patient</td><td class="num">${esc(c.patientName||'Walk-in')}</td></tr>
</table>
<hr>
<table>${billRows}${(c.dental?.items||[]).map(x=>`<tr><td colspan="2" class="name">${esc([x.name,x.option].filter(Boolean).join(' · '))}${x.teeth?.length?` · Teeth ${esc(x.teeth.join(', '))}`:''}</td></tr><tr><td class="muted">${x.quantity} × ${esc(x.unitPrice===0?'Free':rs(x.unitPrice))}${x.originalPrice?` (was ${esc(rs(x.originalPrice))})`:''}${esc(offText(x.discountType,x.discount))}</td><td class="num">${esc(rs(x.lineTotal))}</td></tr>`).join('')}${(c.charges?.items||[]).map(x=>`<tr><td class="name">${esc(x.description)}</td><td class="num">${esc(rs(x.amount))}</td></tr>${x.discount?`<tr><td class="small">Discount${esc(offText(x.discountType,x.discount).replace(' −',' '))}</td><td class="num small">−${esc(rs(x.amount-x.lineTotal))}</td></tr>`:''}`).join('')}${c.sale?itemRows(c.sale.items):''}</table>
<hr>
<table>
<tr class="total"><td>TOTAL</td><td class="num">${esc(rs(c.total))}</td></tr>
${c.received?`<tr><td>Paid (${esc(c.method)})</td><td class="num">${esc(rs(c.received))}</td></tr>`:''}
${c.dental?.saving>0.004?`<tr><td>You saved</td><td class="num">${esc(rs(c.dental.saving))}</td></tr>`:''}
${due>0.004?`<tr><td>Balance due</td><td class="num">${esc(rs(due))}</td></tr>`:''}
</table>
<hr>
<div class="center small">Served by ${esc(c.actor||'')}</div>
<div class="center small">Thank you</div>
</body></html>`;
}

/** Builds the receipt HTML. All values are escaped. */
export function receiptHtml({organization,branch,sale,payment}){
 const lines=itemRows(sale.items);
 const gross=sale.items.reduce((s,i)=>s+i.unitPrice*i.quantity,0),saved=gross-sale.total;
 const paid=payment?.amount||0;
 return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(sale.number)}</title><style>
@page{size:80mm auto;margin:0}
*{box-sizing:border-box}
body{margin:0;width:80mm;padding:4mm 4mm 6mm;font:12px/1.35 'Courier New',ui-monospace,monospace;color:#000;background:#fff}
h1{font-size:15px;text-align:center;margin:0 0 2px}
.center{text-align:center}.muted{color:#000}.small{font-size:11px}
hr{border:0;border-top:1px dashed #000;margin:6px 0}
table{width:100%;border-collapse:collapse}td{padding:1px 0;vertical-align:top}.num{text-align:right;white-space:nowrap}
.name{font-weight:700;padding-top:4px}
.total td{font-size:14px;font-weight:700;padding-top:4px}
</style></head><body>
<h1>${esc(organization)}</h1>${placeOf(branch)}
<div class="center small">Pharmacy receipt</div>
<hr>
<table>
<tr><td>Receipt</td><td class="num">${esc(sale.number)}</td></tr>
<tr><td>Date</td><td class="num">${esc(when(sale.createdAt))}</td></tr>
<tr><td>Customer</td><td class="num">${esc(sale.patientName||'Walk-in')}</td></tr>
</table>
<hr>
<table>${lines}</table>
<hr>
<table>
<tr><td>Items</td><td class="num">${sale.items.reduce((s,i)=>s+i.quantity,0)}</td></tr>
${saved>0.004?`<tr><td>You saved</td><td class="num">${esc(rs(saved))}</td></tr>`:''}
<tr class="total"><td>TOTAL</td><td class="num">${esc(rs(sale.total))}</td></tr>
${payment?`<tr><td>Paid (${esc(payment.method)})</td><td class="num">${esc(rs(paid))}</td></tr>`:''}
${sale.total-paid>0.004?`<tr><td>Balance due</td><td class="num">${esc(rs(sale.total-paid))}</td></tr>`:''}
</table>
<hr>
<div class="center small">Served by ${esc(sale.actor||'')}</div>
<div class="center small">Thank you</div>
</body></html>`;
}

/**
 * 80 mm patient slip for a doctor fee bill or a lab order. lines: [{name, amount, sub}]; amount null
 * means "included" (a test inside a package). All values are escaped.
 */
export function slipHtml({organization,branch,title,number,createdAt,patient,doctor,lines,total,paid,actor}){
 const rows=lines.map(l=>`<tr><td class="name">${esc(l.name)}</td><td class="num">${l.amount===null||l.amount===undefined?'incl.':esc(rs(l.amount))}</td></tr>${l.sub?`<tr><td colspan="2" class="small">${esc(l.sub)}</td></tr>`:''}`).join('');
 const due=Math.max(0,(total||0)-(paid||0));
 return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(number)}</title><style>
@page{size:80mm auto;margin:0}
*{box-sizing:border-box}
body{margin:0;width:80mm;padding:4mm 4mm 6mm;font:12px/1.35 'Courier New',ui-monospace,monospace;color:#000;background:#fff}
h1{font-size:15px;text-align:center;margin:0 0 2px}
.center{text-align:center}.small{font-size:11px}
hr{border:0;border-top:1px dashed #000;margin:6px 0}
table{width:100%;border-collapse:collapse}td{padding:1px 0;vertical-align:top}.num{text-align:right;white-space:nowrap;padding-left:6px}
.name{font-weight:700;padding-top:3px}
.total td{font-size:14px;font-weight:700;padding-top:4px}
</style></head><body>
<h1>${esc(organization)}</h1>${placeOf(branch)}
<div class="center small">${esc(title)}</div>
<hr>
<table>
<tr><td>Slip</td><td class="num">${esc(number)}</td></tr>
<tr><td>Date</td><td class="num">${esc(when(createdAt))}</td></tr>
<tr><td>Patient</td><td class="num">${esc(patient.name)}</td></tr>
${patient.mrn?`<tr><td>MR no.</td><td class="num">${esc(patient.mrn)}</td></tr>`:''}
${patient.details?`<tr><td>Age / sex</td><td class="num">${esc(patient.details)}</td></tr>`:''}
${doctor?`<tr><td>Doctor</td><td class="num">${esc(doctor)}</td></tr>`:''}
</table>
<hr>
<table>${rows}</table>
<hr>
<table>
<tr class="total"><td>TOTAL</td><td class="num">${esc(rs(total))}</td></tr>
${paid?`<tr><td>Paid</td><td class="num">${esc(rs(paid))}</td></tr>`:''}
${paid!==undefined?`<tr><td>Balance due</td><td class="num">${esc(rs(due))}</td></tr>`:''}
</table>
<hr>
${actor?`<div class="center small">By ${esc(actor)}</div>`:''}
<div class="center small">Thank you</div>
</body></html>`;
}

/** Opens the print dialog for the receipt. */
export function printReceipt(data){printHtml(receiptHtml(data));}
export function printSlip(data){printHtml(slipHtml(data));}
export function printCheckout(data){printHtml(checkoutHtml(data));}

/** Prints an HTML document from a hidden frame, so the app's own print styles are not affected. */
export function printHtml(html){
 const frame=document.createElement('iframe');
 frame.setAttribute('aria-hidden','true');frame.tabIndex=-1;
 Object.assign(frame.style,{position:'fixed',right:'0',bottom:'0',width:'0',height:'0',border:'0',visibility:'hidden'});
 document.body.appendChild(frame);
 const done=()=>setTimeout(()=>frame.remove(),1000);
 frame.onload=()=>{try{frame.contentWindow.focus();frame.contentWindow.addEventListener('afterprint',done);frame.contentWindow.print();}catch{done();}setTimeout(done,60000);};
 frame.srcdoc=html;
}
