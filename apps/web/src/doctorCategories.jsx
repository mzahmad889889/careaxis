import React,{useState} from 'react';
import {t} from './i18n.js';

// Doctor categories. Stored as the doctor's specialty text, so "Other" can be any specialty typed in.
export const CATEGORIES=['General Medicine','Paediatrics','Gynaecology & Obstetrics','Dentist','Orthopaedics (Bones & Joints)','Physiotherapy','Cardiology (Heart)','Dermatology (Skin)','ENT (Ear, Nose & Throat)','Ophthalmology (Eye)','Neurology','Psychiatry','Urology','Gastroenterology','Pulmonology (Chest)','Nephrology (Kidney)','Endocrinology (Diabetes)','General Surgery','Radiology','Nutrition & Dietetics'];
/** Same rule as the server: a category naming dentistry makes the doctor's patients dental patients. */
export const isDentist=d=>!!d&&/dent/i.test(d.specialty||'');

/** Category dropdown with "Other" for a typed specialty. Sends `name` in the form, like a text input. */
export function SpecialtyField({name='specialty',defaultValue='',value,onChange}){
 const initial=value??defaultValue??'';
 const [choice,setChoice]=useState(initial&&!CATEGORIES.includes(initial)?'other':initial);
 const [other,setOther]=useState(initial&&!CATEGORIES.includes(initial)?initial:'');
 const current=choice==='other'?other:choice;
 const pick=v=>{setChoice(v);onChange?.(v==='other'?other:v);};
 return <>
  <label>{t('Category')} <span className="optional">{t('Optional')}</span><select value={choice} onChange={e=>pick(e.target.value)}><option value="">{t('Not set')}</option>{CATEGORIES.map(c=><option key={c} value={c}>{t(c)}</option>)}<option value="other">{t('Other (type it)')}</option></select></label>
  {choice==='other'&&<label>{t('Specialty')}<input maxLength={60} required value={other} onChange={e=>{setOther(e.target.value);onChange?.(e.target.value);}} placeholder={t('e.g. Oncology')}/></label>}
  <input type="hidden" name={name} value={current}/>
 </>;
}
