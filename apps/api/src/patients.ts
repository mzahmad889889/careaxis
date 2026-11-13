// Patient registration fields. Only name, sex and an age (years/months/days or date of birth) are
// required; contact and identity details are optional, as at a busy reception desk.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const FIELDS=['name','sex','ageYears','ageMonths','ageDays','age','dob','phone','whatsapp','email','cnic','passport','guardianName','address','doctorId'];
const PHONE=/^\+?[0-9]{10,15}$/,EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,PASSPORT=/^[A-Z0-9]{5,20}$/;
const empty=(v:unknown)=>v===undefined||v===null||v==='';
const text=(v:unknown,label:string,max:number)=>{if(empty(v))return '';if(typeof v!=='string'||v.trim().length>max)fail(`${label} must be up to ${max} characters.`);return v.trim().replace(/\s+/g,' ');};
const part=(v:unknown,label:string,max:number)=>{if(empty(v))return 0;if(typeof v!=='number'||!Number.isInteger(v)||v<0||v>max)fail(`${label} must be a whole number from 0 to ${max}.`);return v;};

/** Whole years, months and days between a date of birth and today (UTC calendar dates). */
export function ageFromDob(dob:string,today=new Date()){
 const [by,bm,bd]=dob.split('-').map(Number),ty=today.getUTCFullYear(),tm=today.getUTCMonth()+1,td=today.getUTCDate();
 let years=ty-by,months=tm-bm,days=td-bd;
 if(days<0){months--;days+=new Date(Date.UTC(ty,tm-1,0)).getUTCDate();}
 if(months<0){years--;months+=12;}
 return {years,months,days};
}
function validDob(v:unknown){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)fail('Date of birth must be a valid date (YYYY-MM-DD).');
 const today=new Date().toISOString().slice(0,10);
 if(v>today)fail('Date of birth cannot be in the future.');
 if(ageFromDob(v).years>120)fail('Date of birth gives an age over 120 years.');
 return v;
}

export function parsePatient(body:any){
 if(!body||typeof body!=='object')fail('Send the patient details.');
 const unknown=Object.keys(body).filter(k=>!FIELDS.includes(k));
 if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
 const name=text(body.name,'Patient name',100);
 if(name.length<2)fail('Enter the patient’s full name (at least 2 characters).');
 if(!['Female','Male','Other'].includes(body.sex))fail('Choose the patient’s gender.');
 let dob:string|null=null,ageYears:number,ageMonths:number,ageDays:number;
 if(!empty(body.dob)){dob=validDob(body.dob);({years:ageYears,months:ageMonths,days:ageDays}=ageFromDob(dob));}
 else{
  ageYears=part(empty(body.ageYears)?body.age:body.ageYears,'Age in years',120);
  ageMonths=part(body.ageMonths,'Age in months',11);
  ageDays=part(body.ageDays,'Age in days',30);
  if(!ageYears&&!ageMonths&&!ageDays)fail('Enter the age in years, months or days, or the date of birth.');
 }
 const phone=text(body.phone,'Phone',15),whatsapp=text(body.whatsapp,'WhatsApp number',15);
 if(phone&&!PHONE.test(phone))fail('Phone must be 10–15 digits, optionally starting with +.');
 if(whatsapp&&!PHONE.test(whatsapp))fail('WhatsApp number must be 10–15 digits, optionally starting with +.');
 const email=text(body.email,'Email',120).toLowerCase();
 if(email&&!EMAIL.test(email))fail('Enter a valid email address.');
 const cnicDigits=empty(body.cnic)?'':typeof body.cnic==='string'?body.cnic.replace(/[\s-]/g,''):'x';
 if(cnicDigits&&!/^\d{13}$/.test(cnicDigits))fail('CNIC must have 13 digits (XXXXX-XXXXXXX-X).');
 const cnic=cnicDigits?`${cnicDigits.slice(0,5)}-${cnicDigits.slice(5,12)}-${cnicDigits.slice(12)}`:'';
 const passport=text(body.passport,'Passport number',20).toUpperCase().replace(/\s/g,'');
 if(passport&&!PASSPORT.test(passport))fail('Passport number must be 5–20 letters or digits.');
 return {name,sex:body.sex as string,age:ageYears,ageYears,ageMonths,ageDays,dob,phone,whatsapp,email,cnic,passport,guardianName:text(body.guardianName,'Guardian name',100),address:text(body.address,'Address',200),doctorId:body.doctorId};
}
