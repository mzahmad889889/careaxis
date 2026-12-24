import React,{useEffect,useRef,useState} from 'react';
import {api,Icon,BrandLogo,money} from './ui.jsx';
import {t,plural} from './i18n.js';
import {DesktopDownloads,inDesktopApp} from './desktop.jsx';
import {CustomHint,ModuleChecks,PlanFeatures,customPrice,recommended} from './plans.jsx';

// Public home page. Every statement here describes what the product actually does; there are no
// testimonials, customer counts or clinical claims. Plans and the trial length come from the platform
// owner's settings (built-in plans until they are changed), never from this file.

const FEATURES=[
 ['lab','Lab orders with barcoded samples','Each test gets its own sample ID and Code 128 label. Scan or type the ID to find the sample, collect it, or reject it and issue a replacement.'],
 ['report','Results, review and verified reports','Enter numeric or text results with the reference limits your lab uses. A doctor or administrator reviews them; verified reports are locked and printable.'],
 ['users','Patient records','Register patients with age or date of birth, CNIC and contact details. Each record shows lab tests, results and medicines dispensed in one place.'],
 ['doctor','Doctor suggestions','Doctors see only their assigned patients and suggest tests and medicines. The lab and pharmacy turn a suggestion into an order or sale in one click.'],
 ['pill','Pharmacy stock and sales','Import your medicine list from a spreadsheet, sell to patients or walk-in customers, and get told when stock reaches its reorder level.'],
 ['tooth','Dental chart and treatments','Mark each tooth and its surfaces on the chart, keep treatment notes, and bill treatments or packages with a discount.'],
 ['wallet','Billing and accounts','Payments against lab and pharmacy bills, amounts due, expenses by category and a daily summary. Voided entries stay visible for audit.'],
];
const STEPS=[
 ['Register','Reception registers the patient and assigns a doctor.'],
 ['Order and label','A lab order creates one labelled sample per test.'],
 ['Collect','Staff scan each sample as it is collected.'],
 ['Enter results','The lab enters results with its own reference limits.'],
 ['Review and verify','The doctor reviews; the verified report is locked.'],
 ['Bill and dispense','Payments are recorded and suggested medicines dispensed.'],
];
const ROLES=[
 ['Receptionist','Registers patients, creates lab orders, collects samples and takes payments.'],
 ['Lab assistant','Lab worklist: sample collection and rejection, entering results.'],
 ['Doctor','Sees only assigned patients, their orders and reports; reviews and verifies results.'],
 ['Pharmacist','Medicine stock, imports and sales.'],
 ['Accountant','Accounting summary, payments and expenses.'],
 ['Administrator','Full access, including users, tests and prices.'],
];
const ROLE_ICONS=['users','lab','doctor','pill','wallet','shield'];
const WHY=[
 'Every sample has its own ID and label, so it is traceable from collection to report.',
 'Results go through review before a report is verified and locked.',
 'Each change is recorded with who made it and when.',
 'Lab, pharmacy and payments share one patient record, so nothing is entered twice.',
];
const EVERY_PLAN=[
 ['shield','Separate, private workspace per clinic'],
 ['users','Own sign-in and permissions for every role'],
 ['globe','Urdu and English, right-to-left'],
 ['moon','Light and dark mode, works on phones'],
 ['bell','Notifications for staff'],
 ['clock','Record of who changed what'],
];
const PROMISES=[
 ['globe','Urdu and English, right-to-left'],
 ['shield','Separate, private workspace per clinic'],
 ['users','Own sign-in and permissions for every role'],
 ['moon','Light and dark mode, works on phones'],
];
const FAQ=[
 ['Do I need to install anything?','No. CareAxis runs in the browser on a computer, tablet or phone. If you prefer, there is also a desktop app for Windows and Mac.'],
 ['Can other clinics see our patients?','No. Each clinic gets its own workspace, and every request is limited to the signed-in user’s workspace. Within a clinic, each role sees only what it needs; doctors see only their assigned patients.'],
 ['Does CareAxis interpret results or suggest reference ranges?','No. Results are flagged only against the limits your laboratory enters. CareAxis does not add clinical ranges or interpretations.'],
 ['How do we pay?','Choose a plan, pay by bank transfer, JazzCash or EasyPaisa, and enter the transaction ID. The CareAxis team confirms it. You can keep working while the payment is reviewed.'],
 ['Can we use it in Urdu?','Yes. Every screen switches between English and Urdu, with a right-to-left layout for Urdu. Patient, test and medicine names stay as you enter them.'],
 ['Can we bring our medicine list?','Yes. Save your list from Excel as CSV and import it on the pharmacy stock page. Existing items are skipped, and rows with problems are listed.'],
];

/** Pick modules one by one; the price follows. */
function CustomPlan({options,signupOpen,onSignUp}){
 const [modules,setModules]=useState(['clinic']);
 return <article className="lp-plan lp-custom reveal"><div className="lp-custom-pick"><h3>{t('Custom')}</h3><p>{t('Need only a clinic, a pharmacy or dental? Choose only the modules you need.')}</p>
   <ModuleChecks options={options} value={modules} onChange={setModules}/></div>
  <div className="lp-custom-total"><p className="lp-price" aria-live="polite"><strong>{money(modules.length?customPrice(modules,options):0)}</strong><span>{t('per month')}</span></p>
   {options.setupFee>0&&<p className="lp-setup"><strong>{money(options.setupFee)}</strong> {t('one-time installation and setup')}</p>}
   <CustomHint options={options} modules={modules}/>
   {signupOpen&&<button className="secondary block" disabled={!modules.length} onClick={()=>onSignUp({planId:'custom',modules})}>{t('Start free trial')}</button>}</div>
 </article>;
}

/**
 * Fades sections in as they scroll into view. Content is hidden only once this runs (the can-reveal
 * class), content added later (plans from the server) is picked up, and everything already on screen
 * shows at once. Skipped entirely when the visitor prefers reduced motion.
 */
function useReveal(){
 const ref=useRef(null);
 useEffect(()=>{
  const root=ref.current;if(!root||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
  let frame=0;
  const check=()=>{frame=0;const limit=window.innerHeight*0.94;root.querySelectorAll('.reveal:not(.shown)').forEach(el=>{if(el.getBoundingClientRect().top<limit)el.classList.add('shown');});};
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(check);};
  root.classList.add('can-reveal');check();
  const mo=new MutationObserver(schedule);mo.observe(root,{childList:true,subtree:true});
  window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);
  return()=>{mo.disconnect();window.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);if(frame)cancelAnimationFrame(frame);};
 },[]);
 return ref;
}

/** Small decorations for the feature cards. They show no figures or results. */
const ART={
 lab:<div className="lp-art-label"><span className="lp-bars"/><span className="mono">SMP-7K3M9Q2XRT</span></div>,
 tooth:<div className="lp-art-teeth">{[18,17,16,15,14,13,12,11].map(n=><span key={n} className={n===16?'a':n===13?'b':''}>{n}</span>)}</div>,
 wallet:<div className="lp-art-chart">{[38,56,44,70,60,84,74].map((h,i)=><span key={i} style={{height:h+'%'}}/>)}</div>,
};

/** Illustration of the lab worklist built from page elements (not a screenshot, no real data). */
function ProductPreview(){
 const rows=[['LAB-1042','Sample A','Awaiting collection','Ordered'],['LAB-1041','Sample B','Processing','Processing'],['LAB-1040','Sample C','Awaiting review','Review'],['LAB-1039','Sample D','Verified','Verified']];
 return <div className="lp-preview" role="img" aria-label={t('Illustration of the CareAxis lab worklist')}>
  <div className="lp-preview-bar" aria-hidden="true"><span/><span/><span/></div>
  <div className="lp-preview-body" aria-hidden="true">
   <aside>{['dashboard','users','lab','pill','wallet'].map(i=><span key={i} className={i==='lab'?'on':''}><Icon name={i} size={16}/></span>)}</aside>
   <div>
    <div className="lp-preview-kpis">{[['Awaiting collection','4'],['In processing','2'],['Awaiting review','3']].map(([l,v])=><div key={l}><small>{t(l)}</small><strong>{v}</strong></div>)}</div>
    <ul>{rows.map(([n,s,label,st])=><li key={n}><span className="mono">{n}</span><span>{t(s)}</span><span className={'status-badge '+st}><span/>{t(label)}</span></li>)}</ul>
   </div>
   <div className="lp-preview-side"><div><small>{t('Income by source')}</small><span className="lp-ring"/><p><i/>{t('Laboratory')}</p><p><i/>{t('Pharmacy')}</p><p><i/>{t('Dental')}</p></div></div>
  </div>
 </div>;
}

export default function Landing({lang,onLang,theme,onTheme,onSignIn,onSignUp,demo,LangToggle}){
 const ref=useReveal();
 const [options,setOptions]=useState(null),[menu,setMenu]=useState(false);
 useEffect(()=>{api('signup/options').then(setOptions).catch(()=>setOptions(null));},[]);
 const jump=id=>e=>{e.preventDefault();setMenu(false);document.getElementById(id)?.scrollIntoView({behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});};
 const nav=[['features','Features'],['workflow','How it works'],['roles','Roles'],['pricing','Pricing'],['faq','FAQ']];
 const signupOpen=options?.open!==false;
 return <div className="landing" ref={ref}>
  <a className="skip-link" href="#lp-main" onClick={jump('lp-main')}>{t('Skip to content')}</a>
  <header className="lp-header">
   <div className="lp-wrap lp-header-row">
    <a className="lp-brand" href="#home" onClick={jump('lp-main')}><BrandLogo/><strong>CareAxis</strong></a>
    <nav className={'lp-nav'+(menu?' open':'')} aria-label={t('Main navigation')}>{nav.map(([id,l])=><a key={id} href={'#'+id} onClick={jump(id)}>{t(l)}</a>)}<div className="lp-nav-extra"><button className="secondary" onClick={onSignIn}>{t('Sign in')}</button><LangToggle lang={lang} onChange={onLang}/></div></nav>
    <div className="lp-actions">
     <LangToggle lang={lang} onChange={onLang}/>
     <button className="ghost icon" onClick={onTheme} aria-label={t('Theme: {name}. Change theme',{name:t(theme==='dark'?'Dark':theme==='light'?'Light':'System')})}><Icon name={theme==='dark'?'moon':theme==='light'?'sun':'monitor'} size={18}/></button>
     <button className="secondary lp-signin" onClick={onSignIn}>{t('Sign in')}</button>
     {signupOpen&&<button className="primary lp-cta-small" onClick={onSignUp}>{t('Create account')}</button>}
     <button className="ghost icon lp-menu" aria-label={menu?t('Close navigation'):t('Open navigation')} aria-expanded={menu} onClick={()=>setMenu(!menu)}><Icon name={menu?'close':'menu'} size={20}/></button>
    </div>
   </div>
  </header>

  <main id="lp-main" tabIndex={-1}>
   <section className="lp-hero">
    <div className="lp-wrap lp-hero-center">
     <div className="lp-hero-copy">
      <p className="lp-eyebrow">{t('Clinic, laboratory, pharmacy and dental software')}</p>
      <h1>{t('Run your lab, clinic and pharmacy from one screen')}</h1>
      <p className="lp-lead">{t('From registration and barcoded samples to verified reports, prescriptions and payments — every step recorded, every role with its own access.')}</p>
      <div className="lp-cta-row">
       {signupOpen&&<button className="primary lp-cta" onClick={onSignUp}>{t('Create your workspace')}<Icon name="arrow" size={18}/></button>}
       <button className="secondary lp-cta" onClick={onSignIn}>{demo?t('Sign in or try the demo'):t('Sign in')}</button>
      </div>
      {options&&signupOpen&&<p className="lp-note"><Icon name="check" size={16}/>{plural(options.trialDays,'{n}-day free trial. No card needed to start.','{n}-day free trial. No card needed to start.')}</p>}
     </div>
     <ProductPreview/>
    </div>
    <div className="lp-wrap">
     <ul className="lp-promises">{PROMISES.map(([i,l])=><li key={l}><Icon name={i} size={18}/>{t(l)}</li>)}</ul>
    </div>
   </section>

   <section className="lp-section lp-problem">
    <div className="lp-wrap lp-two">
     <div className="reveal"><p className="lp-eyebrow">{t('Why CareAxis')}</p><h2>{t('Less paper, fewer lost samples, clearer accounts')}</h2></div>
     <ol className="lp-why reveal">{WHY.map((x,i)=><li key={x}><span aria-hidden="true">{i+1}</span><p>{t(x)}</p></li>)}</ol>
    </div>
   </section>

   <section className="lp-section" id="features" aria-labelledby="features-h">
    <div className="lp-wrap">
     <div className="lp-head center reveal"><p className="lp-eyebrow">{t('Features')}</p><h2 id="features-h">{t('Everything your clinic runs on, in one place')}</h2></div>
     <div className="lp-grid">{FEATURES.map(([i,h,d])=><article key={h} className={'lp-card reveal is-'+i}><span className="lp-icon"><Icon name={i} size={22}/></span><h3>{t(h)}</h3><p>{t(d)}</p>{ART[i]&&<div className="lp-art" aria-hidden="true">{ART[i]}</div>}</article>)}</div>
    </div>
   </section>

   <section className="lp-section lp-alt" id="workflow" aria-labelledby="workflow-h">
    <div className="lp-wrap">
     <div className="lp-head center reveal"><p className="lp-eyebrow">{t('How it works')}</p><h2 id="workflow-h">{t('One patient, one path through your clinic')}</h2></div>
     <ol className="lp-steps">{STEPS.map(([h,d],i)=><li key={h} className="reveal"><span className="lp-step-n">{i+1}</span><h3>{t(h)}</h3><p>{t(d)}</p></li>)}</ol>
    </div>
   </section>

   <section className="lp-section" id="roles" aria-labelledby="roles-h">
    <div className="lp-wrap lp-two">
     <div className="reveal"><p className="lp-eyebrow">{t('Roles')}</p><h2 id="roles-h">{t('Everyone signs in with their own account')}</h2><p className="lp-lead lp-sub">{t('The server checks every action against the person’s role. Screens show only what each role can use, and every record shows who did what.')}</p></div>
     <ul className="lp-roles reveal">{ROLES.map(([r,d],i)=><li key={r}><span className="lp-icon"><Icon name={ROLE_ICONS[i]} size={18}/></span><strong>{t(r)}</strong><span>{t(d)}</span></li>)}</ul>
    </div>
   </section>

   <section className="lp-section lp-pricing" id="pricing" aria-labelledby="pricing-h">
    <div className="lp-wrap">
     <div className="lp-head center reveal"><p className="lp-eyebrow">{t('Pricing')}</p><h2 id="pricing-h">{t('Start free, then choose a monthly plan')}</h2>
      {options&&<p className="lp-lead lp-sub">{plural(options.trialDays,'Every workspace starts with a {n}-day free trial. Pay by bank transfer, JazzCash or EasyPaisa.','Every workspace starts with a {n}-day free trial. Pay by bank transfer, JazzCash or EasyPaisa.')}</p>}</div>
     {options?.plans?.length?<><div className="lp-plans">{options.plans.map(p=>{const main=options.plans.length>1&&p.id===recommended(options.plans);return <article key={p.id} className={'lp-plan reveal'+(main?' featured':'')}>
       <div className="lp-plan-name"><h3>{t(p.name)}</h3>{main&&<span className="lp-badge">{t('Recommended')}</span>}</div>{p.description&&<p className="lp-plan-for">{t(p.description)}</p>}<p className="lp-price"><strong>{money(p.price)}</strong><span>{t('per month')}</span></p>
       {options.setupFee>0&&<p className="lp-setup"><strong>{money(options.setupFee)}</strong> {t('one-time installation and setup')}</p>}
       {signupOpen&&<button className={main?'primary block':'secondary block'} onClick={()=>onSignUp({planId:p.id})}>{t('Start free trial')}</button>}
       <PlanFeatures plan={p}/>
      </article>;})}</div><CustomPlan options={options} signupOpen={signupOpen} onSignUp={onSignUp}/>
      <div className="lp-every reveal"><h3>{t('Every plan includes')}</h3><ul>{EVERY_PLAN.map(([i,l])=><li key={l}><Icon name={i} size={17}/>{t(l)}</li>)}</ul></div></>
     :<div className="lp-plan-empty reveal"><p>{t('Plans and prices are announced when you create your account. Start with the free trial; you only pay when you choose a plan.')}</p>{signupOpen&&<button className="primary" onClick={onSignUp}>{t('Start free trial')}</button>}</div>}
    </div>
   </section>

   {!inDesktopApp&&<section className="lp-section" id="desktop" aria-labelledby="desktop-h">
    <div className="lp-wrap lp-card lp-desktop reveal">
     <div><p className="lp-eyebrow">{t('Desktop app')}</p><h2 id="desktop-h">{t('CareAxis on your desktop')}</h2><p className="lp-lead lp-sub">{t('Open CareAxis from its own icon, in its own window. It uses the same account and records, and needs the internet.')}</p></div>
     <DesktopDownloads large/>
    </div>
   </section>}

   <section className="lp-section" id="faq" aria-labelledby="faq-h">
    <div className="lp-wrap lp-two lp-faq-grid">
     <div className="reveal"><p className="lp-eyebrow">{t('FAQ')}</p><h2 id="faq-h">{t('Questions clinics ask')}</h2></div>
     <div className="lp-faq">{FAQ.map(([q,a])=><details key={q} className="reveal"><summary>{t(q)}<Icon name="chevron" size={16}/></summary><p>{t(a)}</p></details>)}</div>
    </div>
   </section>

   <section className="lp-final">
    <div className="lp-wrap lp-final-box reveal">
     <h2>{t('Set up your clinic workspace today')}</h2>
     <p>{t('Add your tests, staff and medicines, and register your first patient in minutes.')}</p>
     <div className="lp-cta-row center">{signupOpen&&<button className="lp-cta lp-cta-light" onClick={onSignUp}>{t('Create account')}</button>}<button className="lp-cta lp-cta-ghost" onClick={onSignIn}>{t('Sign in')}</button></div>
    </div>
   </section>
  </main>

  <footer className="lp-footer">
   <div className="lp-wrap lp-footer-row">
    <span className="lp-brand"><BrandLogo/><strong>CareAxis</strong></span>
    <p>{t('Clinic and laboratory management. Results are flagged only against limits your laboratory enters; CareAxis does not provide medical advice.')}</p>
    <span className="muted">© {new Date().getFullYear()} CareAxis</span>
   </div>
  </footer>
 </div>;
}
