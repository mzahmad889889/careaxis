// 80 mm thermal receipt. Printed from a hidden frame with its own page size, so A4 reports and
// sample labels keep their print settings. Works with any thermal printer installed in the operating
// system (choose it in the print dialog; set paper to 80 mm and margins to none).

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rs=n=>{const v=Number(n||0);return 'Rs. '+v.toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});};
const when=v=>new Date(v).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});

/** Builds the receipt HTML. All values are escaped. */
export function receiptHtml({organization,sale,payment}){
 const lines=sale.items.map(i=>{
  const gross=i.unitPrice*i.quantity,off=gross-i.lineTotal;
  return `<tr><td colspan="2" class="name">${esc([i.name,i.strength].filter(Boolean).join(' '))}</td></tr>
<tr><td class="muted">${i.quantity} × ${esc(rs(i.unitPrice))}${i.discount?` −${esc(i.discount)}%`:''}</td><td class="num">${esc(rs(i.lineTotal))}</td></tr>${off>0.004?`<tr><td class="muted small">Discount</td><td class="num small">−${esc(rs(off))}</td></tr>`:''}`;
 }).join('');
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
<h1>${esc(organization)}</h1>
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

/** Opens the print dialog for the receipt. */
export function printReceipt(data){
 const frame=document.createElement('iframe');
 frame.setAttribute('aria-hidden','true');frame.tabIndex=-1;
 Object.assign(frame.style,{position:'fixed',right:'0',bottom:'0',width:'0',height:'0',border:'0',visibility:'hidden'});
 document.body.appendChild(frame);
 const done=()=>setTimeout(()=>frame.remove(),1000);
 frame.onload=()=>{try{frame.contentWindow.focus();frame.contentWindow.addEventListener('afterprint',done);frame.contentWindow.print();}catch{done();}setTimeout(done,60000);};
 frame.srcdoc=receiptHtml(data);
}
