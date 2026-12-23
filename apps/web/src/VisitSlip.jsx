import React,{useState} from 'react';
import {api,Icon,Dialog,money,ageText,useCan} from './ui.jsx';
import {printSlip} from './receipt.js';
import {t} from './i18n.js';
import {printBranch} from './branch.js';

const METHODS=['Cash','Card','Bank transfer','Mobile wallet','Other'];

export function printVisitSlip({organization,visit,patient}){
 printSlip({branch:printBranch({branchId:visit.branchId}),organization,title:'Doctor fee slip',number:visit.number,createdAt:visit.createdAt,
  patient:{name:visit.patientName,mrn:visit.mrn,details:patient?`${ageText(patient)} / ${patient.sex}`:''},
  doctor:visit.doctorName,lines:[{name:'Doctor fee',amount:visit.total,sub:[visit.doctorName,visit.doctorSpecialty].filter(Boolean).join(' · ')},...(visit.discount>0?[{name:'Discount',amount:-visit.discount}]:[])],
  total:visit.total-(visit.discount||0),paid:visit.paid||0,actor:visit.actor});
}

// Doctor fee bill for a visit: create it (or use the one made at registration), take the fee, print the slip.
export default function VisitSlipDialog({patient,doctors,visit:initial,organization,onClose,notify}){
 const can=useCan(),doctor=doctors.find(d=>d.id===patient.doctorId);
 const [visit,setVisit]=useState(initial?{paid:0,...initial}:null),[method,setMethod]=useState('Cash'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const run=async fn=>{setBusy(true);setError('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const create=()=>run(async()=>setVisit(await api(`patients/${patient.id}/visits`,{})));
 const due=visit?Math.max(0,Math.round((visit.total-(visit.discount||0)-(visit.paid||0))*100)/100):0;
 const receive=()=>run(async()=>{const p=await api('payments',{sourceType:'visit',sourceId:visit.id,amount:due,method});setVisit(v=>({...v,paid:(v.paid||0)+p.amount}));notify(t('{amount} received for {number}.',{amount:money(p.amount),number:visit.number}));});
 return <Dialog title={t('Doctor fee slip')} description={`${patient.name} · ${patient.mrn}`} onClose={onClose} busy={busy}>
  <div className="form">
   {!visit?<>
    {!doctor?<p className="callout">{t('Assign a doctor to this patient first.')}</p>
    :!(doctor.fee>0)?<p className="callout">{t('{name} has no fee set. Set the fee under Clinic → All doctors.',{name:doctor.name})}</p>
    :<><dl className="facts"><div><dt>{t('Doctor')}</dt><dd>{doctor.name}</dd></div><div><dt>{t('Doctor fee')}</dt><dd><strong>{money(doctor.fee)}</strong></dd></div></dl>
      <p className="hint">{t('Creates a new fee bill for this visit. It appears in Accounting until it is paid.')}</p></>}
   </>:<>
    <dl className="facts"><div><dt>{t('Bill')}</dt><dd className="mono">{visit.number}</dd></div><div><dt>{t('Doctor')}</dt><dd>{visit.doctorName}</dd></div><div><dt>{t('Doctor fee')}</dt><dd><strong>{money(visit.total)}</strong>{visit.discount>0&&<small className="sub">{t('Discount {amount}',{amount:money(visit.discount)})}</small>}</dd></div><div><dt>{t('Due')}</dt><dd>{money(due)}</dd></div></dl>
    {due>0&&can('payments.record')&&<div className="form-row align-end"><label>{t('Method')}<select value={method} onChange={e=>setMethod(e.target.value)}>{METHODS.map(m=><option key={m} value={m}>{t(m)}</option>)}</select></label><button type="button" className="secondary" disabled={busy} onClick={receive}><Icon name="money" size={16}/>{t('Receive {amount}',{amount:money(due)})}</button></div>}
   </>}
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Close')}</button>
    {visit?<button type="button" className="primary" onClick={()=>printVisitSlip({organization,visit,patient})}><Icon name="print" size={16}/>{t('Print slip')}</button>
    :doctor?.fee>0&&<button type="button" className="primary" disabled={busy} onClick={create}>{busy?t('Saving…'):t('Create fee bill')}</button>}
   </div>
  </div>
 </Dialog>;
}
