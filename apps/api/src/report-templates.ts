import type { Express } from 'express';
import { MAIN_BRANCH } from './access.js';
import { branchList } from './branches.js';
import type { Store } from './store.js';

// Report templates: the rows a test's printed report shows (section, parameter, reference value, unit).
// The starter templates below were transcribed from Central Care Clinic's report PDFs. They load once
// into each workspace for the matching starter tests, and each laboratory can edit them under
// Laboratory → Manage tests → Report template. Flags are worked out only from the reference text the
// laboratory keeps here, never from built-in clinical values.

function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
export type TemplateRow={parameter:string;reference:string;unit:string};
export type Template={title:string;sections:{name:string;rows:TemplateRow[]}[]};

const r=(parameter:string,reference='',unit=''):TemplateRow=>({parameter,reference,unit});
const one=(title:string,section:string,...rows:TemplateRow[]):Template=>({title,sections:[{name:section,rows}]});
const SERO='SEROLOGY / IMMUNOLOGY',BIO='BIOCHEMISTRY',LIPID='LIPID PROFILE',BILI='SERUM BILIRUBIN',RFT='RENAL FUNCTION TEST',LFT='LIVER FUNCTION TEST',MP='HEMATOLOGY / PARASITOLOGY';
const K3='10³/µL';

export const STARTER_TEMPLATES:Record<string,Template>={
 'cbc':{title:'Complete Blood Count (CBC)',sections:[
  {name:'HEMOGLOBIN',rows:[r('Hemoglobin (Hb)','M: 13.0 - 17.0 | F: 12.0 - 15.0','g/dL')]},
  {name:'RBC COUNT',rows:[r('Total RBC Count','M: 4.5 - 5.5 | F: 3.8 - 4.8','10⁶/µL')]},
  {name:'BLOOD INDICES',rows:[r('Packed Cell Volume (PCV / HCT)','M: 40 - 50 | F: 36 - 46','%'),r('Mean Corpuscular Volume (MCV)','83 - 101','fL'),r('Mean Corpuscular Hb (MCH)','27 - 32','pg'),r('MCH Concentration (MCHC)','32.5 - 34.5','g/dL'),r('RDW-CV','11.6 - 14.0','%'),r('RDW-SD','39 - 46','fL')]},
  {name:'WBC COUNT',rows:[r('Total WBC Count','4.0 - 11.0',K3)]},
  {name:'DIFFERENTIAL WBC COUNT',rows:[r('Neutrophils','40 - 70','%'),r('Lymphocytes','20 - 40','%'),r('Eosinophils','00 - 06','%'),r('Monocytes','00 - 10','%'),r('Basophils','00 - 02','%')]},
  {name:'ABSOLUTE WBC COUNT',rows:[r('Neutrophils','2.0 - 7.0',K3),r('Lymphocytes','1.0 - 3.0',K3),r('Eosinophils','0.02 - 0.50',K3),r('Monocytes','0.2 - 1.0',K3),r('Basophils','0.02 - 0.10',K3)]},
  {name:'PLATELET COUNT',rows:[r('Platelet Count (PLT)','150 - 410',K3),r('Mean Platelet Volume (MPV)','7.5 - 11.5','fL'),r('Platelet Distribution Width (PDW)','9.0 - 17.0','fL'),r('Plateletcrit (PCT)','0.15 - 0.40','%')]},
 ]},
 'stool-re':{title:'Stool Routine Examination (Stool R/E)',sections:[
  {name:'PHYSICAL EXAMINATION',rows:[r('Colour'),r('Consistency'),r('Blood'),r('Mucus')]},
  {name:'MICROSCOPIC EXAMINATION',rows:[r('Pus Cells (WBCs)','0 - 5','/HPF'),r('Red Blood Cells (RBCs)','Nil','/HPF'),r('Ova','Nil'),r('Cysts','Nil'),r('Trophozoites','Nil'),r('Others')]},
 ]},
 'urine-re':{title:'Urine Routine Examination (Urine R/E)',sections:[
  {name:'PHYSICAL EXAMINATION',rows:[r('Colour'),r('Appearance')]},
  {name:'CHEMICAL EXAMINATION',rows:[r('pH','4.6 - 8.0'),r('Specific Gravity (SG)','1.005 - 1.030'),r('Protein','Negative'),r('Glucose','Negative'),r('Nitrite','Negative'),r('Ketone','Negative'),r('Urobilinogen','0.2 - 1.0','mg/dL'),r('Bilirubin','Negative'),r('Leukocytes','Negative'),r('Blood','Negative')]},
  {name:'MICROSCOPIC EXAMINATION',rows:[r('Pus Cells (WBCs)','0 - 5','/HPF'),r('Red Blood Cells (RBCs)','0 - 2','/HPF'),r('Epithelial Cells','0 - 5','/HPF'),r('Casts','Nil','/LPF'),r('Crystals','Nil','/HPF'),r('Bacteria','Nil'),r('Others')]},
 ]},
 'hbsag-ict':one('HBsAg (by ICT)',SERO,r('Hepatitis B Surface Antigen (HBsAg)')),
 'hcv-ict':one('HCV Antibodies (by ICT)',SERO,r('Anti-HCV Antibodies')),
 'hiv-ict':one('HIV Antibodies (by ICT)',SERO,r('HIV Antibodies')),
 'h-pylori-stool':one('H. pylori Stool Antigen (by ICT)',SERO,r('H. pylori Stool Antigen')),
 'uric-acid':one('Uric Acid',BIO,r('Serum Uric Acid','M: 3.4 - 7.0 | F: 2.4 - 6.0','mg/dL')),
 'dengue-ns1':one('Dengue NS1 Antigen (by ICT)',SERO,r('Dengue NS1 Antigen')),
 'dengue-igm-igg':one('Dengue IgM & IgG (by ICT)',SERO,r('Dengue IgM'),r('Dengue IgG')),
 'malaria-parasite':one('Malaria Parasite - MP (by Slide)',MP,r('Malaria Parasite (MP) by Slide')),
 'malaria-ict':one('Malaria Parasite - MP (by ICT)',MP,r('Malaria Parasite (MP) by ICT')),
 'glucose-fbs-rbs':one('Blood Glucose (FBS / RBS)',BIO,r('Blood Glucose','FBS: 70 - 100\nRBS: Up to 140','mg/dL')),
 'urea':one('Urea',RFT,r('Urea','15 - 45','mg/dL')),
 'creatinine':one('Creatinine',RFT,r('Creatinine','M: 0.7 - 1.3 | F: 0.6 - 1.1','mg/dL')),
 'crp-latex':one('CRP (Qualitative)',SERO,r('C-Reactive Protein (CRP)')),
 // The laboratory supplied no form for quantitative CRP, so it has no reference value or unit here.
 'crp-quantitative':one('CRP (Quantitative)',SERO,r('C-Reactive Protein (CRP)')),
 'alt-sgpt':one('ALT (SGPT)',LFT,r('ALT (SGPT)','Up to 40','U/L')),
 'ast-sgot':one('AST (SGOT)',LFT,r('AST (SGOT)','Up to 40','U/L')),
 'cholesterol':one('Cholesterol',LIPID,r('Cholesterol','Less than 200','mg/dL')),
 'triglycerides':one('Triglyceride',LIPID,r('Triglyceride','Less than 150','mg/dL')),
 'hba1c':one('HbA1c (Glycosylated Hemoglobin)',BIO,r('HbA1c','Non-diabetic: Less than 5.7\nPre-diabetic: 5.7 - 6.4\nDiabetic: 6.5 or more','%')),
 'hdl':one('HDL Cholesterol',LIPID,r('HDL','M: > 40 | F: > 50','mg/dL')),
 'ldl':one('LDL Cholesterol',LIPID,r('LDL','Less than 100','mg/dL')),
 'serum-amylase':one('Serum Amylase',BIO,r('Serum Amylase','28 - 100','U/L')),
 'anti-hav':one('Anti-HAV (by ICT)',SERO,r('Anti-HAV Antibodies')),
 'bilirubin-total':one('Total Bilirubin',BILI,r('Total Bilirubin','0.2 - 1.2','mg/dL')),
 'bilirubin-direct':one('Direct Bilirubin',BILI,r('Direct Bilirubin','0.0 - 0.3','mg/dL')),
 'bilirubin-indirect':one('Indirect Bilirubin',BILI,r('Indirect Bilirubin','0.2 - 0.9','mg/dL')),
};
/** Tests that have a template but were not in the first starter list: added once, without a price. */
export const EXTRA_STARTER_TESTS:[string,string][]=[['malaria-ict','Malaria Parasite (ICT)'],['bilirubin-indirect','Indirect Bilirubin'],['ldl','LDL Cholesterol']];

const str=(v:unknown,label:string,min:number,max:number)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(`${label} must be ${min}–${max} characters.`);return v.trim();};
/** Validates a template sent from Manage tests. null removes the template. */
export function parseTemplate(v:unknown):Template|null{
 if(v===null)return null;
 if(!v||typeof v!=='object'||Array.isArray(v))fail('Send the report template with a title and sections.');
 const b=v as any;
 if(!Array.isArray(b.sections)||!b.sections.length||b.sections.length>20)fail('A report template needs 1–20 sections.');
 let count=0;
 // Sections with the same name are merged (in the order they first appear), so a parameter can be
 // listed only once per section — results are told apart by section and parameter.
 const sections:{name:string;rows:TemplateRow[]}[]=[];
 for(const s of b.sections){
  if(!s||typeof s!=='object'||!Array.isArray(s.rows)||!s.rows.length)fail('Each section needs at least one row.');
  const rows=s.rows.map((x:any)=>{
   if(!x||typeof x!=='object')fail('Each row needs a parameter name.');
   return {parameter:str(x.parameter,'Parameter name',1,80),reference:str(x.reference??'','Reference value',0,200),unit:str(x.unit??'','Unit',0,40)};
  });
  count+=rows.length;
  const name=str(s.name??'','Section name',0,60),same=sections.find(x=>x.name.toLowerCase()===name.toLowerCase());
  if(same)same.rows.push(...rows);else sections.push({name,rows});
 }
 for(const s of sections){const names=new Set<string>();for(const x of s.rows){const k=x.parameter.toLowerCase();if(names.has(k))fail(`"${x.parameter}" appears twice in ${s.name?`section ${s.name}`:'the rows without a section'}.`);names.add(k);}}
 if(count>100)fail('A report template can have up to 100 rows.');
 return {title:str(b.title,'Report title',2,100),sections};
}

// --- Report header and signatures, per workspace --------------------------------------------------
export type ReportSettings={heading:string;address:string;phone:string;email:string;collectedAt:string;signatures:{title:string;lines:string}[]};
const SETTING_KEYS=['heading','address','phone','email','collectedAt','signatures'];
export function parseReportSettings(b:any):ReportSettings{
 if(!b||typeof b!=='object')fail('Send the report settings.');
 const unknown=Object.keys(b).filter(k=>!SETTING_KEYS.includes(k));
 if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
 if(!Array.isArray(b.signatures)||b.signatures.length>3)fail('Add up to 3 signature blocks.');
 const email=str(b.email??'','Email',0,120);if(email&&!/^[^\s@]+@[^\s@]+$/.test(email))fail('Enter a valid email address, or leave it empty.');
 return {heading:str(b.heading??'','Report heading',0,80),address:str(b.address??'','Address',0,200),phone:str(b.phone??'','Phone',0,60),email,collectedAt:str(b.collectedAt??'','Sample collected at',0,100),
  signatures:b.signatures.map((s:any)=>({title:str(s?.title??'','Signature name',0,80),lines:str(s?.lines??'','Signature details',0,200)}))};
}

export function registerReportSettings(app:Express,store:Store,tenant:string,defaults:()=>Promise<Partial<ReportSettings>>){
 const stored=async()=>(await store.list('reportSettings',tenant)).find(x=>x.id==='settings');
 // With ?branch= the header is the one printed for that branch: its own address and phone.
 app.get('/api/report-settings',async(req,res)=>{
  const s=await stored(),base=(s?s.value:{heading:'',address:'',phone:'',email:'',collectedAt:'',signatures:[{title:'Medical Lab Technician',lines:''},{title:'',lines:''}],...await defaults(),saved:false}) as ReportSettings;
  if(req.query.branch===undefined){res.json(base);return;}
  const branch=(await branchList(store,tenant)).find(b=>b.id===req.query.branch);
  if(!branch)fail('Branch not found.',404);
  const main=branch.id===MAIN_BRANCH;
  res.json({...base,address:branch.address||(main?base.address:''),phone:branch.phone||(main?base.phone:''),collectedAt:main?base.collectedAt:branch.name});
 });
 app.put('/api/report-settings',async(req,res)=>{
  const value=parseReportSettings(req.body),at=new Date().toISOString(),existing=await stored();
  if(existing)await store.update('reportSettings',tenant,'settings',{value,updatedAt:at});else await store.add('reportSettings',tenant,{id:'settings',value,updatedAt:at});
  res.json(value);
 });
}

