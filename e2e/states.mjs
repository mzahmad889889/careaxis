// Every screen in every state it can be in: empty, loading, slow, offline, error, no match, denied,
// session ended, invalid entry and success. Test names start with "feature/state", which is how
// docs coverage is filled in. Usage: node e2e/states.mjs [out.json] [only tests whose name contains this]
// The whole list is longer than one run may take: run the parts E2E_PART=1/4 to 4/4, together or in turn.
import {writeFileSync} from 'node:fs';
import {chromium,cookieFor} from './browser.mjs';
import {seed,BASE,OWNER,STAFF_PASSWORD,Client,startServer,stopServer} from './fixtures.mjs';
const out=process.argv[2],only=process.argv[3]||'',[part,parts]=(process.env.E2E_PART||'1/1').split('/').map(Number);
await startServer();
const data=await seed(),browser=await chromium.launch(),tests=[],results=[];
const test=(name,fn,opts={})=>name.includes(only)&&tests.push({name,fn,opts});
const ok=(cond,msg)=>{if(!cond)throw new Error(msg);};
const TECH=/failed to fetch|networkerror|load failed|unexpected token|aborterror|typeerror|undefined|\bNaN\b|\[object/i;
const EMPTY=/\bno (matching |lab |test |dental |active )?(patients|doctors|orders|tests|medicines|treatments|packages|users|clinics|payments|expenses|sales|reports|notifications)\b|catalog is empty|nothing waiting/i;
const settled=async page=>{await page.waitForLoadState('networkidle');await page.waitForTimeout(80);await page.waitForFunction(()=>!document.querySelector('.boot-screen,.skeleton,.loading-bar'));};
const open=async(page,route)=>{await page.goto(BASE+'/#'+route);await settled(page);};
const login=async(page,email=OWNER.email,password=OWNER.password)=>{await page.locator('input[name=email]').fill(email);await page.locator('input[name=password]').fill(password);await page.locator('form button.primary').click();await page.locator('.sidebar').waitFor();};
const btn=(page,name)=>page.getByRole('button',{name,exact:true});
const main=page=>page.locator('#content, .sa-content, main').first();
const text=page=>page.locator('body').innerText();
const plain=async(page,where)=>{const s=await text(page);ok(!TECH.test(s),`${where}: technical text: ${s.match(TECH)?.[0]}`);};
const session=async(email,password=STAFF_PASSWORD)=>{const c=new Client();await c.call('login',{email,password});return c;};
const expire=async page=>{const c=(await page.context().cookies(BASE)).find(x=>x.name==='careaxis');await fetch(BASE+'/api/logout',{method:'POST',headers:{cookie:'careaxis='+c.value,'Content-Type':'application/json'},body:'{}'});};
const field=(root,label)=>root.getByLabel(label,{exact:false}).first();
const fresh=await session('clinic1@example.test');// a real workspace without any records

// ---- What each screen loads ----
const P=data.people[0],saTab=i=>async page=>{await page.locator('.sa-tabs button').nth(i).click();};
const notes=async page=>{await page.locator('.bell>button').click();};
const READ=[
 ['patient-record','patients/view/'+P.id,'patients/*/record',{shows:P.name}],
 ['patient-record','patients/view/'+P.id,'patients/*/dental',{after:p=>p.getByRole('tab',{name:'Dental'}).click(),shows:'Tooth chart',label:'dental tab'}],
 ['doctors','clinic/doctors','doctors',{shows:'Dr. Sample Dentist',none:[]}],
 ['lab-orders','lab/orders','orders',{shows:P.name,none:[]}],
 ['lab-tests','lab/tests','catalog',{shows:data.priced[0].name,none:[]}],
 ['lab-packages','lab/packages','lab-packages',{shows:'Lipid Profile',none:[]}],
 ['lab-results','lab/reports','orders',{none:[],label:'reports'}],
 ['dental','dental/treatments','dental/treatments',{shows:'Treatments',none:[]}],
 ['pharmacy-stock','pharmacy/stock','medicines',{shows:data.meds[0].name,none:[]}],
 ['pharmacy-sale','pharmacy/sell','medicines',{shows:'Complete sale',none:[]}],
 ['pharmacy-sale','pharmacy/sales','pharmacy/sales',{none:[],label:'history'}],
 ['accounting','accounting/summary','accounting/summary?*',{shows:'Billed',label:'summary'}],
 ['accounting','accounting/payments','payments',{none:[],label:'payments'}],
 ['accounting','accounting/expenses','expenses',{shows:'Synthetic supplies',none:[],label:'expenses'}],
 ['users','admin/users','users',{shows:'Sample lab',none:[]}],
 ['settings','settings','report-settings',{shows:'Report heading'}],
 ['notifications-search','overview','notifications',{after:notes,none:{unread:0,items:[]},late:true}],
 ['super-admin','superadmin','superadmin/clinics',{after:saTab(1),shows:'Example Dental',none:[],sa:true,label:'clinics'}],
 ['super-admin','superadmin','superadmin/users',{after:saTab(2),shows:'Sample lab',none:[],sa:true,label:'users'}],
 ['super-admin','superadmin','superadmin/settings',{after:saTab(3),shows:'Plan name',sa:true,label:'plans'}],
];
const enter=async(page,route,after)=>{await page.goto(BASE+'/#'+route);if(after){await page.locator('.bell, .sa-tabs, [role=tablist]').first().waitFor();await after(page);}};
const seen=(page,feature)=>feature==='notifications-search'?page.locator('.bell-panel'):main(page);
const loadingMark=page=>page.locator('.skeleton, .bell-empty[role=status], .muted[role=status], .loading-bar').first();
const errorMark=page=>page.locator('.error-state, .error[role=alert], .callout[role=alert]').first();
for(const [feature,route,path,o] of READ){
 const tag=o.label?` (${o.label})`:'',opts={sa:o.sa},url='**/api/'+path;
 test(`${feature}/loading+slow${tag}: a waiting page says so and never claims to be empty`,async({page})=>{
  let go;const wait=new Promise(r=>{go=r;});await page.route(url,async r=>{if(r.request().method()==='GET')await wait;await r.continue();});
  await enter(page,route,o.after);await loadingMark(page).waitFor();const s=await seen(page,feature).innerText();
  ok(!EMPTY.test(s),'claims to be empty while loading: '+s.match(EMPTY)?.[0]);await page.getByText('The connection is slow.').waitFor({timeout:8000});await plain(page,'slow');
  go();await settled(page);await page.getByText('The connection is slow.').waitFor({state:'detached'});if(o.shows)await page.getByText(o.shows).first().waitFor();ok(!await page.locator('.error-state').count(),'error after a slow answer');
 },opts);
 test(`${feature}/error${tag}: a failed load is named and can be retried`,async({page})=>{
  let down=true;await page.route(url,r=>down&&r.request().method()==='GET'?r.abort():r.continue());
  await enter(page,route,o.after);await errorMark(page).waitFor();await page.waitForTimeout(150);await plain(page,'error');ok(!EMPTY.test(await seen(page,feature).innerText()),'claims to be empty after an error');
  down=false;await page.getByRole('button',{name:'Try again'}).first().click();await errorMark(page).waitFor({state:'detached'});await settled(page);if(o.shows)await page.getByText(o.shows).first().waitFor();
 },opts);
 test(`${feature}/offline${tag}: what is on screen stays, and the page recovers`,async({page})=>{
  await enter(page,route,o.after);await settled(page);if(o.shows)await page.getByText(o.shows).first().waitFor();
  await page.context().setOffline(true);await page.getByText('You are offline.').first().waitFor();if(o.shows)ok(await page.getByText(o.shows).count()>0,'content disappeared');await plain(page,'offline');
  await page.context().setOffline(false);await page.getByText('You are back online.').first().waitFor();await settled(page);await page.waitForFunction(()=>!document.querySelector('.error-state'));if(o.shows)ok(await page.getByText(o.shows).count()>0,'content lost after reconnecting');
 },opts);
 if(o.none!==undefined)test(`${feature}/empty${tag}: an empty list says so, without an error`,async({page})=>{
  await page.route(url,r=>r.request().method()==='GET'?r.fulfill({json:o.none}):r.continue());await enter(page,route,o.after);await settled(page);await page.waitForTimeout(100);
  const s=(feature==='notifications-search'?await page.locator('.bell-panel').innerText():await main(page).innerText());ok(/\b(no|empty|nothing|first)\b/i.test(s),'no explanation: '+s.slice(0,160));ok(!await page.locator('.error-state').count(),'shown as an error');ok(!/Nothing matches/.test(s),'shown as a failed search');await plain(page,'empty');
 },opts);
}
test('patient-record/empty: a new patient has explained, empty sections',async({page})=>{
 const p=await data.admin.call('patients',{name:'Synthetic Blank Record',sex:'Male',ageYears:40,phone:'03005550001',doctorId:data.dentist.id});
 await open(page,'patients/view/'+p.id);for(const [tab,say] of [[/Lab tests/,'No lab tests yet'],[/Medicines dispensed/,'No medicines dispensed yet'],[/Suggestions/,'No suggestions yet'],['Dental','No dental notes yet']]){await page.getByRole('tab',{name:tab}).click();await page.getByText(say).waitFor();}
 await plain(page,'empty record');
});
test('accounting/empty, settings/empty, lab-results/empty, users/empty: a brand-new workspace opens everywhere',async({page,errors})=>{
 for(const r of ['overview','patients','patients/analytics','clinic/doctors','lab/orders','lab/report','lab/reports','lab/suggested','pharmacy/sales','pharmacy/suggested','accounting/summary','accounting/payments','accounting/expenses','admin/users','settings']){await open(page,r);const s=await main(page).innerText();ok(s.trim().length>10,r+': blank');ok(!await page.locator('.error-state').count(),r+': error');await plain(page,r);}
 ok(!errors.length,errors.join('; '));
},{as:fresh});

test('overview: the pie charts add up, can be read by keyboard, and say when there is nothing',async({page})=>{
 await open(page,'overview');const pie=page.locator('.viz-card',{hasText:'Lab orders by stage'}),n=(await data.admin.call('orders')).length;await pie.locator('.viz-pie').waitFor();
 const counts=(await pie.locator('li strong').allInnerTexts()).map(Number);ok(counts.length===5&&counts.reduce((a,b)=>a+b,0)===n,'counts '+counts);
 const slice=pie.locator('.viz-hit').first();await slice.focus();ok(/\d+, (\d+|<1|>99)%/.test(await slice.getAttribute('aria-label')),'name of a part');ok(/%/.test(await pie.locator('svg').textContent()),'share not shown on focus');
 await page.getByRole('button',{name:'Custom'}).click();await page.getByLabel('From',{exact:true}).fill('2020-01-01');await page.getByLabel('To',{exact:true}).fill('2020-01-31');await page.getByText('No income in this range.').waitFor();await page.getByText('No lab orders in this range.').waitFor();await plain(page,'empty pies');
});

// ---- Search without a match ----
for(const [feature,route,after,sa,label] of [['lab-results','lab/reports'],['lab-packages','lab/packages'],['pharmacy-sale','pharmacy/sales'],['super-admin','superadmin',saTab(1),true,' clinics'],['super-admin','superadmin',saTab(2),true,' users']])test(`${feature}/no-results: ${route}${label||''}`,async({page})=>{
 if(route==='lab/reports')await page.route('**/api/orders',async r=>{const a=await r.fetch(),b=await a.json();await r.fulfill({response:a,json:b.map(x=>({...x,status:'Review',results:x.results||[]}))});});
 if(route==='pharmacy/sales')await data.admin.call('pharmacy/sales',{items:[{medicineId:data.meds[4].id,quantity:1}]}).catch(e=>{throw new Error('setup '+e.message);});
 await enter(page,route,after);await settled(page);const box=main(page).locator('.search input').first();await box.fill('zzqqxx');await page.locator('.no-match').waitFor();ok(/zzqqxx/.test(await page.locator('.no-match').innerText()),'search not named');
 await page.locator('.no-match button').first().click();ok(await box.inputValue()===''&&!await page.locator('.no-match').count(),'not cleared');
},{sa});
test('patient-record/no-results: searching tests while suggesting',async({page})=>{
 await open(page,'patients/view/'+P.id);await btn(page,'Suggest tests / medicines').click();const d=page.getByRole('dialog');await d.getByLabel('Search tests').fill('zzqqxx');await d.getByText('No tests found').waitFor();
});
test('notifications-search/normal+no-results: search finds people, orders and pages, and names a failed search',async({page})=>{
 await open(page,'overview');const box=page.getByRole('combobox',{name:/Search pages/});await page.keyboard.press('Control+k');ok(await box.evaluate(e=>e===document.activeElement),'Ctrl+K');
 await box.fill('zzqqxx');await page.getByText('No matches for “zzqqxx”').waitFor();await box.fill(data.orders[0].number);await page.getByRole('option').first().waitFor();
 await box.fill('Synthetic Patient Two');await page.getByRole('option').first().waitFor();await page.keyboard.press('Enter');await page.waitForURL('**/#patients/view/'+data.people[1].id);
});
test('notifications-search/denied: search and bell show only what the role may see',async({page})=>{
 await open(page,'overview');const box=page.getByRole('combobox',{name:/Search pages/});await box.fill(data.orders[0].number);await page.getByText(/No matches for/).waitFor();await box.fill('Users');await page.waitForTimeout(100);ok(!/Administration/.test(await page.locator('.search-results').innerText()),'admin page offered');
},{as:()=>session(data.users.pharmacy)});
test('notifications-search/success+expired: a notification opens its record; an ended session leads to sign-in',async({page})=>{
 await data.admin.call(`patients/${data.people[2].id}/suggestions`,{testIds:[data.priced[0].id],medicines:[],note:'Synthetic'});await open(page,'overview');await notes(page);const item=page.locator('.bell-item').first();await item.waitFor();const unread=page.locator('.bell-item.unread'),n=await unread.count();ok(n>0,'nothing unread');await item.click();await settled(page);ok(!page.url().endsWith('#overview'),'nothing opened');
 await page.waitForTimeout(200);await notes(page);await page.locator('.bell-item').first().waitFor();ok(await unread.count()<n,'still unread');await page.keyboard.press('Escape');
 await expire(page);await notes(page);await page.getByText('Your session has ended.').first().waitFor();
},{as:()=>session(data.users.lab)});

test('accounting/no-results: a period without records shows zero and says so',async({page})=>{
 await open(page,'accounting/summary');await page.getByLabel('From',{exact:true}).fill('2020-01-01');await page.getByLabel('To',{exact:true}).fill('2020-01-31');await page.getByText('No activity in this range.').waitFor();ok(!await page.locator('.error-state').count(),'shown as an error');await plain(page,'empty period');
});
test('pharmacy-import/no-results: no rows left to check is said, and all rows can be shown again',async({page})=>{
 const d=await dialog(page,'pharmacy/import');await csv(page,'name,form,price,stock\nSynthetic Row,Tablet,4,5');await d.getByRole('button',{name:/^Rows to check/}).click();await d.getByText('No rows left to check.').waitFor();await d.getByRole('button',{name:'All rows'}).click();ok(await d.getByLabel('Name, row 1').inputValue()==='Synthetic Row','row gone');
});
test('notifications-search/invalid: unusual text is searched as plain text',async({page})=>{
 await open(page,'overview');const box=page.getByRole('combobox',{name:/Search pages/});for(const s of ['((','[a','\\','<img src=x onerror=alert(1)>','%00','x'.repeat(500)]){await box.fill(s);await page.getByText(/No matches for/).waitFor();ok(!await page.locator('.search-results img').count(),'run as markup');}
 await box.fill('   ');await page.waitForTimeout(100);ok(!await page.getByText(/No matches for/).count(),'searches for blanks');
});

test('notifications-search/success (slow refresh): a notification that was opened does not come back as unread',async({page})=>{
 const c=await session(data.users.pharmacy);await data.admin.call(`patients/${data.people[3].id}/suggestions`,{testIds:[],medicines:[{medicineId:data.meds[0].id,quantity:1,instructions:''}],note:'Synthetic'});
 await page.context().clearCookies();await page.context().addCookies(cookieFor(c,BASE));await open(page,'overview');
 let go;const wait=new Promise(r=>{go=r;});await page.route('**/api/notifications',async r=>{const a=await r.fetch();await wait;await r.fulfill({response:a});});
 await notes(page);const read=page.waitForResponse(r=>r.url().endsWith('/api/notifications/read'));await page.locator('.bell-item.unread').first().click();await read;go();await page.waitForTimeout(500);
 ok(!await page.locator('.bell-count').count(),'unread again');
});

// ---- Not allowed ----
test('patient-record/denied: a doctor cannot open a patient of someone else',async({page})=>{
 await open(page,'patients/view/'+P.id);await page.getByText('Patient not available').waitFor();ok(!(await text(page)).includes(P.name),'name shown');
},{as:()=>session(data.users.doctor)});
test('settings/denied: staff see their own profile, not the report header',async({page})=>{
 await open(page,'settings');await page.getByText('My profile').waitFor();ok(!await page.getByText('Lab report header').count(),'report header shown');
 const c=await session(data.users.reception);const e=await c.call('report-settings',{heading:'x'},'PUT').catch(x=>x);ok(e.status===403,'server allowed it: '+e.status);
},{as:()=>session(data.users.reception)});
test('pharmacy-import/denied: only pharmacy staff can import',async({page})=>{
 await open(page,'pharmacy/import');await page.getByText('Not available for your role').waitFor();ok(!await page.getByRole('dialog').count(),'dialog opened');
 const c=await session(data.users.lab);const e=await c.call('medicines/import',{rows:[],existing:'add'}).catch(x=>x);ok(e.status===403,'server allowed it: '+e.status);
},{as:()=>session(data.users.lab)});
test('super-admin/denied: a clinic administrator only gets the sign-in',async({page})=>{
 await open(page,'superadmin');await page.getByText('Super admin sign-in').waitFor();for(const p of ['clinics','users','settings','overview']){const e=await data.admin.call('superadmin/'+p).catch(x=>x);ok(e.status===401||e.status===403,p+' open to a clinic: '+e.status);}
});
test('super-admin/expired: an ended session returns to the sign-in',async({page})=>{
 await enter(page,'superadmin',saTab(0));await settled(page);await page.context().clearCookies();await saTab(1)(page);await page.getByText('Super admin sign-in').waitFor();ok(!/Example Dental/.test(await text(page)),'records still shown');
},{sa:true});

// ---- Forms ----
// open: brings the form up and returns it. fill: valid entries. keep: [label, value] that must survive.
// bad: an entry the browser is told not to check, so the answer has to come from CareAxis.
const dialog=async(page,route,button)=>{await open(page,route);if(button)await page.getByRole('button',{name:button}).first().click();const d=page.getByRole('dialog');await d.waitFor();return d;};
const has=async(path,name,key='name')=>(await data.admin.call(path)).filter(x=>x[key]===name).length;
const FORMS=[
 {f:'doctors',path:'doctors',open:p=>dialog(p,'clinic/doctors','Add doctor'),keep:['Full name','Dr. Synthetic Form'],fill:async()=>{},bad:['Phone','12'],saved:()=>has('doctors','Dr. Synthetic Form'),draft:true},
 {f:'patient-registration',path:'patients',open:async p=>{await open(p,'patients/new');return p.locator('#content form').first();},keep:['Full name','Synthetic Form Person'],fill:async r=>{await field(r,'Gender').selectOption('Female');await r.getByLabel('Age in years').fill('30');await r.getByLabel(/^Phone/).first().fill('03004440001');},bad:['Full name','x'],saved:()=>has('patients','Synthetic Form Person'),draft:true},
 {f:'lab-orders',path:'orders',open:p=>dialog(p,'lab/orders','New lab order'),keep:['Patient',data.people[4].id],select:true,fill:async r=>{await r.locator('.choice',{hasText:data.priced[2].name}).locator('input:not(:disabled)').last().check();},saved:async()=>(await data.admin.call('orders')).filter(o=>o.patientId===data.people[4].id).length,draft:true},
 {f:'lab-tests',path:'catalog',open:p=>dialog(p,'lab/tests','Add test'),keep:['Test name','Synthetic Form Test'],fill:async r=>{for(const [n,v] of [['code','synthetic-form'],['department','Sample dept'],['sample','Blood'],['tat','1 day'],['price','450']])await r.locator(`[name=${n}]`).fill(v);},bad:['Price (Rs.)','0'],saved:()=>has('catalog','Synthetic Form Test')},
 {f:'lab-packages',path:'lab-packages',open:p=>dialog(p,'lab/packages','Add package'),keep:['Package name','Synthetic Form Package'],fill:async r=>{await r.getByLabel(/^Package price/).first().fill('900');await r.locator('input[type=checkbox]').first().check();},bad:['Package price','0'],saved:()=>has('lab-packages','Synthetic Form Package')},
 {f:'dental',path:'dental/treatments',open:p=>dialog(p,'dental/treatments','Add treatment'),keep:['Treatment name','Synthetic Form Treatment'],fill:async r=>{await r.getByLabel('Price (Rs.)',{exact:true}).fill('800');},bad:['Price (Rs.)','-5'],saved:()=>has('dental/treatments','Synthetic Form Treatment'),draft:true},
 {f:'pharmacy-stock',path:'medicines',open:p=>dialog(p,'pharmacy/stock','Add medicine'),keep:['Medicine name','Synthetic Form Medicine'],fill:async r=>{await r.locator('[name=form]').fill('Tablet');await r.locator('[name=price]').fill('12');await r.locator('[name=stock]').fill('7');},bad:['Retail price','-1'],saved:()=>has('medicines','Synthetic Form Medicine'),draft:true},
 {f:'accounting',path:'expenses',open:p=>dialog(p,'accounting/expenses','Add expense'),keep:['Description','Synthetic form expense'],fill:async r=>{await r.locator('[name=category]').selectOption('Supplies');await r.locator('[name=amount]').fill('55');},bad:['Amount (Rs.)','-3'],saved:()=>has('expenses','Synthetic form expense','description'),draft:true},
 {f:'users',path:'users',open:p=>dialog(p,'admin/users','Add user'),keep:['Full name','Synthetic Form User'],fill:async r=>{await field(r,'Email').fill('form-user@example.test');for(const x of await r.locator('input[type=password]').all())await x.fill(STAFF_PASSWORD);},bad:['Email','not-an-email'],saved:()=>has('users','Synthetic Form User')},
 {f:'settings',path:'report-settings',method:'PUT',open:async p=>{await open(p,'settings');return p.locator('section[aria-labelledby=report-head] form');},keep:['Report heading','Synthetic Heading LABORATORY'],fill:async()=>{},bad:['Email','not-an-email'],saved:async()=>(await data.admin.call('report-settings')).heading==='Synthetic Heading LABORATORY'?1:0,draft:true},
 {f:'patient-record',path:'patients/*/dental/notes',open:async p=>{await open(p,'patients/view/'+P.id);await p.getByRole('tab',{name:'Dental'}).click();const r=p.locator('form',{hasText:'New treatment note'});await r.waitFor();return r;},keep:['Note','Synthetic form note'],exact:true,fill:async r=>{await r.getByLabel(/^Teeth/).fill('36');},saved:async()=>(await data.admin.call(`patients/${P.id}/dental`)).notes.filter(n=>n.note==='Synthetic form note').length,draft:true},
 {f:'super-admin',path:'superadmin/settings',method:'PUT',sa:true,open:async p=>{await enter(p,'superadmin',saTab(3));const r=p.locator('form.settings-section');await r.waitFor();return r;},keep:['How to pay','Synthetic form instructions'],fill:async()=>{},bad:['Free trial length','999'],saved:async()=>(await data.superadmin.call('superadmin/settings')).paymentInstructions==='Synthetic form instructions'?1:0},
];
const setKeep=async(x,r)=>{const el=x.exact?r.locator('textarea'):field(r,x.keep[0]);if(x.select)await el.selectOption(x.keep[1]);else await el.fill(x.keep[1]);return el;};
const submitOf=r=>r.locator('button.primary').last();
const watchWrites=(page,x)=>{const seen=[];page.on('request',q=>{if(!['GET','HEAD'].includes(q.method())&&/\/api\//.test(q.url())&&!/logout|login|read$/.test(q.url()))seen.push(q.method()+' '+q.url().split('/api/')[1]);});return seen;};
for(const x of FORMS){
 test(`${x.f}/invalid: missing and wrong entries are explained, nothing is saved`,async({page})=>{
  const writes=watchWrites(page,x),r=await x.open(page);
  // Nothing entered: either the button waits, or the first missing field gets the focus.
  if(await submitOf(r).isEnabled()){await submitOf(r).click();ok(await page.evaluate(()=>document.activeElement?.matches(':invalid'))||await r.locator('[role=alert],.field-error').count(),'missing entries not pointed out');}
  ok(!writes.length,'sent anyway: '+writes);
  if(!x.bad)return;
  const kept=await setKeep(x,r);await x.fill(r);const wrong=field(r,x.bad[0]);await wrong.fill(x.bad[1]);
  await submitOf(r).click();ok(await wrong.evaluate(e=>!e.checkValidity()||e.closest('form').querySelector('[role=alert],.field-error')!==null),'browser accepts '+x.bad[1]);
  await r.locator('xpath=descendant-or-self::form').first().evaluate(f=>{f.noValidate=true;});await submitOf(r).click();
  const says=r.locator('[role=alert],.field-error').first();await says.waitFor();const s=await says.innerText();ok(s.trim().length>8&&!TECH.test(s),'message: '+s);
  if(x.bad[0]!==x.keep[0])ok(await kept.inputValue()===x.keep[1],'entries lost');ok(await x.saved()===0,'saved although wrong');
 },{sa:x.sa,first:true});
 test(`${x.f}/success: saved once and confirmed`,async({page})=>{
  const before=await x.saved(),r=await x.open(page);await setKeep(x,r);await x.fill(r);await submitOf(r).click();
  await page.locator('.toast, .success-mark').first().waitFor();const s=await page.locator('.toast, .success-mark').first().innerText();ok(!TECH.test(s),s);ok(await x.saved()===before+1,'saved '+(await x.saved()-before)+' times');
 },{sa:x.sa,last:true});
 test(`${x.f}/offline (saving): the entry stays and the user is told`,async({page})=>{
  const before=await x.saved(),r=await x.open(page),kept=await setKeep(x,r);await x.fill(r);await page.context().setOffline(true);await page.getByText('You are offline.').first().waitFor();await submitOf(r).click();
  const says=r.locator('[role=alert]').first();await says.waitFor();ok(!TECH.test(await says.innerText()),'message: '+await says.innerText());ok(await kept.inputValue()===x.keep[1],'entry lost');ok(await x.saved()===before,'saved while offline');
 },{sa:x.sa});
 if(!x.sa)test(`${x.f}/expired: ${x.draft?'the form comes back after signing in':'the user returns to the page and is told'}`,async({page})=>{
  const before=await x.saved(),r=await x.open(page),hash=new URL(page.url()).hash;await setKeep(x,r);await x.fill(r);if(x.draft)await page.getByText(/Draft kept/).first().waitFor();
  await expire(page);await submitOf(r).click();await page.getByText('Your session has ended.').first().waitFor();ok(await x.saved()===before,'saved without a session');await login(page);await settled(page);ok(new URL(page.url()).hash===hash,'other page: '+page.url());
  if(!x.draft)return;if(x.f==='patient-record')await page.getByRole('tab',{name:'Dental'}).click();
  await page.getByText(/Your unfinished entry from/).waitFor();const again=(x.exact?page.locator('form',{hasText:'New treatment note'}):page.getByRole('dialog').or(page.locator('#content form')).last()).getByLabel(new RegExp('^'+x.keep[0])).first();ok(await again.inputValue()===x.keep[1],'entry lost');
 });
}
test('patient-record/success: a tooth is saved and shown again',async({page})=>{
 await open(page,'patients/view/'+P.id);await page.getByRole('tab',{name:'Dental'}).click();await page.getByRole('button',{name:/^Tooth 26/}).click();const f=page.locator('.tooth-form');await f.getByLabel('Status').selectOption('Filled');await btn(page,'Save tooth').click();await page.getByText('Tooth 26 saved.').waitFor();
 ok((await data.admin.call(`patients/${P.id}/dental`)).teeth['26'].status==='Filled','not saved');await page.getByRole('button',{name:/^Tooth 26: Filled/}).waitFor();
});
test('patient-record/error (saving a tooth): the reason is shown in the tooth form',async({page})=>{
 await page.route('**/dental/teeth/*',r=>r.abort());await open(page,'patients/view/'+P.id);await page.getByRole('tab',{name:'Dental'}).click();await page.getByRole('button',{name:/^Tooth 27/}).click();const f=page.locator('.tooth-form');await f.getByLabel('Status').selectOption('Filled');await btn(page,'Save tooth').click();await f.locator('[role=alert]').waitFor();ok(await f.getByLabel('Status').inputValue()==='Filled','entry lost');await plain(page,'tooth');
});
test('patient-record/invalid: teeth that do not exist are refused',async({page})=>{
 await open(page,'patients/view/'+P.id);await page.getByRole('tab',{name:'Dental'}).click();const r=page.locator('form',{hasText:'New treatment note'});await r.getByLabel('Note',{exact:true}).fill('Synthetic');await r.getByLabel(/^Teeth/).fill('99');await r.getByText('Teeth must be FDI numbers such as 36, 37.').waitFor();ok(await btn(page,'Save note').isDisabled(),'can be saved');
});
test('users/invalid: a used email and a weak password are refused',async({page})=>{
 const d=await dialog(page,'admin/users','Add user');await field(d,'Full name').fill('Synthetic Twin');await field(d,'Email').fill(data.users.lab);const pw=await d.locator('input[type=password]').all();for(const x of pw)await x.fill('aaaaaaaaaaaa');await submitOf(d).click();await d.locator('[role=alert]').waitFor();
 for(const x of pw)await x.fill(STAFF_PASSWORD);await submitOf(d).click();await page.waitForTimeout(300);ok(/already|exist|use/i.test(await d.locator('[role=alert]').innerText()),'message: '+await d.locator('[role=alert]').innerText());ok(await has('users','Synthetic Twin')===0,'saved');
});
test('accounting/success+invalid: a payment cannot exceed the bill and is recorded once',async({page})=>{
 await open(page,'accounting/summary');await btn(page,'Record payment').first().click();const d=page.getByRole('dialog'),a=d.locator('input[type=number]').first(),due=Number(await a.inputValue());await a.fill(String(due+1));ok(await submitOf(d).isDisabled(),'more than due accepted');
 const before=(await data.admin.call('payments')).length;await a.fill('1');await submitOf(d).click();await d.waitFor({state:'detached'});ok((await data.admin.call('payments')).length===before+1,'not recorded once');
});
test('pharmacy-stock/success: set quantity is confirmed and recorded',async({page})=>{
 const m=data.meds[5];await open(page,'pharmacy/stock');await main(page).locator('.search input').fill(m.name);await page.getByRole('button',{name:'Set quantity of '+m.name}).first().click();const d=page.getByRole('dialog');await d.getByLabel('New quantity').fill('33');await submitOf(d).click();await page.locator('.toast').waitFor();
 ok((await data.admin.call('medicines')).find(x=>x.id===m.id).stock===33,'quantity');
});
test('pharmacy-sale/invalid: more than the stock is refused and nothing changes',async({page})=>{
 const m=data.meds[3],stock=async()=>(await data.admin.call('medicines')).find(x=>x.id===m.id).stock,before=await stock();await open(page,'pharmacy/sell');await page.getByLabel('Medicine 1',{exact:true}).selectOption(m.id);await page.getByLabel('Quantity 1',{exact:true}).fill('9999');
 const go=btn(page,'Complete sale');if(await go.isEnabled()){await go.click();await main(page).locator('[role=alert],.field-error').first().waitFor();}else ok(await main(page).locator('.field-error,[role=alert],.warn-text,.callout').count(),'button off without a reason');ok(await stock()===before,'stock changed');await plain(page,'sale');
});

// ---- Import ----
const csv=(page,body)=>page.getByRole('dialog').locator('input[type=file]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(body)});
test('pharmacy-import/empty+invalid: empty, wrong and incomplete files are explained',async({page})=>{
 const d=await dialog(page,'pharmacy/import'),go=d.locator('button.primary').last();
 await csv(page,'');await d.locator('[role=alert]').waitFor();ok(/header row/.test(await d.locator('[role=alert]').innerText()),'empty file');ok(await go.isDisabled(),'empty import possible');
 await csv(page,'colour,size\nred,5');await d.getByText(/Missing columns/).waitFor();ok(await go.isDisabled(),'wrong import possible');
 await csv(page,'name,form,price,stock\nSynthetic Row,Tablet,-4,5');await d.getByText('Fix the highlighted cell').waitFor();ok(await go.isDisabled(),'wrong price accepted');await d.getByLabel('Price, row 1').fill('4');ok(await go.isEnabled(),'still blocked after the fix');
});
test('pharmacy-import/loading+slow+offline: progress is shown and an offline import keeps its rows',async({page})=>{
 const d=await dialog(page,'pharmacy/import'),go=d.locator('button.primary').last();await csv(page,'name,form,price,stock\nSynthetic Slow Import,Tablet,4,5');
 await page.context().setOffline(true);await go.click();await d.locator('[role=alert], .callout.warn').first().waitFor();await plain(page,'offline');ok(await d.getByLabel('Name, row 1').inputValue()==='Synthetic Slow Import','rows lost');await page.context().setOffline(false);await page.getByText('You are back online.').waitFor();
 let release;const wait=new Promise(r=>{release=r;});await page.route('**/api/medicines/import',async r=>{await wait;await r.continue();});await go.click();await d.getByText(/Importing…/).first().waitFor();ok(await go.isDisabled(),'can be pressed twice');await page.getByText('The connection is slow.').waitFor({timeout:8000});
 release();await d.getByText(/1 added/).waitFor();ok(await has('medicines','Synthetic Slow Import')===1,'not imported once');
});
test('pharmacy-import/expired: an ended session is explained and nothing is saved',async({page})=>{
 const d=await dialog(page,'pharmacy/import');await csv(page,'name,form,price,stock\nSynthetic Expired Import,Tablet,4,5');await expire(page);await d.locator('button.primary').last().click();await page.getByText('Your session has ended.').first().waitFor();ok(await has('medicines','Synthetic Expired Import')===0,'saved');
 await login(page);await page.getByRole('dialog').locator('input[type=file]').waitFor();
});

// ---- Laboratory, from sample to verified report ----
test('lab-results/normal+success+invalid: collect, process, enter, return, verify',async({page})=>{
 const o=data.orders[0];await open(page,'lab/orders');await page.locator('#content tr',{hasText:o.number}).getByRole('button').first().click();const d=page.getByRole('dialog');await d.getByRole('tab',{name:/^Samples/}).click();
 for(let i=0;i<2;i++){await d.getByRole('button',{name:/^Mark .* collected/}).first().click();await btn(d,'Confirm collection').click();await d.getByText(`${i+1} of 2 collected`).waitFor();}
 await d.getByRole('tab',{name:/^Results/}).click();await btn(d,'Start processing').click();const inputs=d.getByLabel(/^Result for /);await inputs.first().waitFor();
 await d.locator('.dialog-actions button.primary').click();await d.locator('[role=alert]').waitFor();ok(/at least one result/i.test(await d.locator('[role=alert]').innerText()),'missing results not named');
 const n=await inputs.count();for(let i=0;i<n;i++)await inputs.nth(i).fill('Synthetic');await d.locator('.dialog-actions button.primary').click();await btn(d,'Confirm submission').click();await d.getByText('Review before verification').waitFor();
 ok(await d.getByRole('button',{name:/Verify and lock/}).isDisabled(),'can be verified unread');await btn(d,'Return for correction').click();ok(await d.locator('.review-confirm button.primary').isDisabled(),'returned without a reason');await d.getByLabel(/Reason for correction/).fill('Synthetic reason');await d.locator('.review-confirm button.primary').click();await d.getByText('Returned for correction').first().waitFor();
 await d.locator('.dialog-actions button.primary').click();await btn(d,'Confirm submission').click();await d.getByLabel(/I have reviewed/).check();await d.getByRole('button',{name:/Verify and lock/}).click();await d.getByText('Verified · read-only').waitFor();
 ok((await data.admin.call('orders')).find(x=>x.id===o.id).status==='Verified','not verified');await plain(page,'report');
});
test('lab-results/invalid: a sample is only rejected with a category and a reason, then replaced',async({page})=>{
 const o=data.orders[1];await open(page,'lab/orders');await page.locator('#content tr',{hasText:o.number}).getByRole('button').first().click();const d=page.getByRole('dialog');await d.getByRole('tab',{name:/^Samples/}).click();await d.getByRole('button',{name:/^Mark .* collected/}).first().click();await btn(d,'Confirm collection').click();await d.getByText('1 of 2 collected').waitFor();
 await d.getByRole('button',{name:/^Reject /}).first().click();const go=btn(d,'Reject and request recollection');ok(await go.isDisabled(),'no reason needed');await d.getByLabel(/^Rejection category/).selectOption('Other');await d.getByLabel(/^Rejection reason/).fill('Synthetic reason');await go.click();await d.getByText(/1 rejected/).waitFor();ok(/attempt 2/.test(await d.innerText()),'no replacement');
});
test('lab-results/expired: a test report comes back after signing in',async({page})=>{
 await open(page,'lab/report');const c=main(page);await c.locator('label',{hasText:/^Patient/}).locator('select').selectOption(data.people[3].id);await c.getByLabel(/^Sample ID/).fill('SYN-1');await page.getByText(/Draft kept/).waitFor();await expire(page);await open(page,'overview');
 await page.getByText('Your session has ended.').first().waitFor();await login(page);await open(page,'lab/report');await page.getByText(/Your unfinished entry from/).waitFor();ok(await c.getByLabel(/^Sample ID/).inputValue()==='SYN-1','lost');
});

// ---- Before signing in ----
const PUBLIC={public:true};
const hold=async(page,url)=>{let go;const wait=new Promise(r=>{go=r;});await page.route(url,async r=>{await wait;await r.continue().catch(()=>{});});return go;};
test('patient-registration/loading+slow: saving is shown and cannot be pressed twice',async({page})=>{
 const x=FORMS.find(f=>f.f==='patient-registration'),r=await x.open(page);await field(r,'Full name').fill('Synthetic Slow Person');await x.fill(r);await r.getByLabel(/^Phone/).first().fill('03004440002');const go=await hold(page,'**/api/patients');await submitOf(r).click();ok(await submitOf(r).isDisabled(),'can be pressed twice');await page.getByText('The connection is slow.').waitFor({timeout:8000});go();await page.locator('.success-mark').waitFor();ok(await has('patients','Synthetic Slow Person')===1,'not saved once');
});
test('sign-in/loading+slow+success: progress, then the workspace',async({page})=>{
 await open(page,'signin');const go=await hold(page,'**/api/login');await page.locator('input[name=email]').fill(OWNER.email);await page.locator('input[name=password]').fill(OWNER.password);await page.locator('form button.primary').click();await page.getByText('Signing in…').waitFor();ok(await page.locator('form button.primary').isDisabled(),'can be pressed twice');await page.getByText('The connection is slow.').waitFor({timeout:8000});go();await page.locator('.sidebar').waitFor();
},PUBLIC);
test('sign-in/invalid+offline: a wrong password and no connection are explained',async({page})=>{
 await open(page,'signin');await page.locator('form button.primary').click();ok(await page.evaluate(()=>document.activeElement?.matches(':invalid')),'missing email not pointed out');
 await page.locator('input[name=email]').fill('nobody@example.test');await page.locator('input[name=password]').fill('Wrong-pass-2026');await page.locator('form button.primary').click();const a=page.locator('.login [role=alert]');await a.waitFor();const s=await a.innerText();ok(!/no such|not found|unknown/i.test(s)&&!TECH.test(s),'message: '+s);
 await page.context().setOffline(true);await page.getByText('You are offline.').waitFor();await page.locator('form button.primary').click();await page.waitForTimeout(300);await plain(page,'offline');ok(await page.locator('input[name=email]').inputValue()==='nobody@example.test','entry lost');
},PUBLIC);
const PLAN='Basic plan',ALL=['clinic','lab','pharmacy','dental','accounting'];
test('public-site/loading+slow+error: the home page stays useful without its plans',async({page})=>{
 const go=await hold(page,'**/api/signup/options');await page.goto(BASE+'/#home');await page.locator('h1').first().waitFor();await plain(page,'loading');ok(!/not published/i.test(await text(page)),'claims there are no plans while loading');go();await page.getByText(PLAN).first().waitFor();
 await page.unroute('**/api/signup/options');await page.route('**/api/signup/options',r=>r.abort());await page.reload();await page.locator('h1').first().waitFor();await page.waitForLoadState('networkidle');await plain(page,'error');ok(!/not published/i.test(await text(page)),'claims there are no plans after an error');
},PUBLIC);
test('public-site/empty+offline: the built-in plans and the custom plan, and no connection',async({page})=>{
 await page.route('**/api/signup/options',async r=>{const a=await r.fetch();await r.fulfill({response:a,json:{...await a.json(),plans:[['basic','Basic',3000,['clinic','lab']],['pro','Pro',5000,ALL],['premium','Premium',15000,ALL]].map(([id,name,price,modules])=>({id,name,price,modules,description:'',branches:id==='premium'}))}});});await page.goto(BASE+'/#home');await page.waitForLoadState('networkidle');await plain(page,'no plans');ok(!(await text(page)).includes(PLAN),'plan shown');
 const cards=await page.locator('.lp-plan').allInnerTexts();ok(cards.length===4&&['3,000','5,000','15,000','1,500'].every((p,i)=>cards[i].includes(p)&&cards[i].includes('20,000')),'price cards: '+cards);ok(/Multiple branches/.test(cards[2])&&!/Multiple branches/.test(cards[1])&&!/Coming soon/.test(cards.join()),'branches belong to Premium only');ok(cards.slice(0,3).every(c=>c.includes('Tooth chart with tooth surfaces'))&&(cards[0].match(/Not included/g)||[]).length===3&&!/Not included/.test(cards[1]+cards[2]),'features of each plan');
 const custom=page.locator('.lp-custom'),total=custom.locator('.lp-price strong'),box=n=>custom.getByRole('checkbox',{name:n});await box(/^Pharmacy/).check();ok((await total.innerText()).includes('3,000'),'two modules');await box(/^Dental/).check();await box(/^Accounting/).check();ok((await total.innerText()).includes('5,000'),'costs more than Pro');await custom.getByText('The Pro plan has more modules').waitFor();for(const n of [/^Clinic/,/^Pharmacy/,/^Dental/,/^Accounting/])await box(n).uncheck();ok(await btn(custom,'Start free trial').isDisabled(),'no module chosen');
 await page.context().setOffline(true);await page.waitForTimeout(200);ok((await text(page)).length>400,'page lost offline');await plain(page,'offline');
},PUBLIC);
const signup=async(page,n)=>{await open(page,'signup');for(const [l,v] of [['Business name','Synthetic Form Clinic '+n],['Your name','Sample Owner'],['Email',`form-clinic${n}@example.test`],['Phone','03001230000']])await field(page,l).fill(v);const pw=page.locator('input[type=password]');await pw.nth(0).fill(STAFF_PASSWORD);await pw.nth(1).fill(STAFF_PASSWORD);};
test('public-site/invalid: sign-up explains mismatched passwords and a used email',async({page})=>{
 await signup(page,'A');await page.locator('input[type=password]').nth(1).fill('Different-pass-1');await page.getByText('Passwords do not match.').first().waitFor();await btn(page,'Next').click();await field(page,'Business name').waitFor();
 await page.locator('input[type=password]').nth(1).fill(STAFF_PASSWORD);await field(page,'Email').fill('clinic0@example.test');await btn(page,'Next').click();await btn(page,'Next').click();await btn(page,'Create account').click();await page.locator('[role=alert]').waitFor();ok(await field(page,'Business name').inputValue()==='Synthetic Form Clinic A','entries lost');await plain(page,'used email');
},PUBLIC);
test('public-site/success+error: plans can be retried, then a new clinic opens its workspace',async({page})=>{
 let down=true;await page.route('**/api/signup/options',r=>down?r.abort():r.continue());await signup(page,'B');await btn(page,'Next').click();await btn(page,'Next').click();await page.getByText('Plans could not be loaded').waitFor();ok(await btn(page,'Create account').isDisabled(),'can continue without plans');await plain(page,'plans');down=false;await btn(page,'Try again').click();
 await btn(page,'Create account').click();await page.locator('.sidebar').waitFor();ok((await text(page)).includes('Synthetic Form Clinic B'),'other workspace');
},PUBLIC);
test('public-site/success: a custom plan chosen on the home page follows to sign-up and the workspace',async({page})=>{
 await page.goto(BASE+'/#home');const c=page.locator('.lp-custom');await c.getByRole('checkbox',{name:/^Clinic/}).uncheck();await c.getByRole('checkbox',{name:/^Pharmacy/}).check();await btn(c,'Start free trial').click();
 for(const [l,v] of [['Business name','Synthetic Only Pharmacy'],['Your name','Sample Owner'],['Email','only-pharmacy@example.test'],['Phone','03001230000']])await field(page,l).fill(v);const pw=page.locator('input[type=password]');await pw.nth(0).fill(STAFF_PASSWORD);await pw.nth(1).fill(STAFF_PASSWORD);await btn(page,'Next').click();await btn(page,'Next').click();
 ok(await page.getByRole('radio',{name:/^Custom/}).isChecked()&&await page.getByRole('checkbox',{name:/^Pharmacy/}).isChecked(),'choice lost');await btn(page,'I have paid').click();ok(await field(page,'Amount paid (Rs.)').inputValue()==='21500','first payment');await btn(page,'Start free trial, pay later').click();
 await btn(page,'Create account').click();await page.locator('.sidebar').waitFor();await page.goto(BASE+'/#settings');await page.getByText('Your plan: Custom').waitFor();await plain(page,'settings plan');
},PUBLIC);
test('super-admin/success: a clinic is moved to another plan',async({page})=>{
 await enter(page,'superadmin',saTab(1));const card=page.locator('.org-card',{hasText:'Example Dental'});ok(/Plan: Pro/.test(await card.innerText()),'not on Pro');await btn(card,'Change plan').click();const d=page.getByRole('dialog');await d.getByRole('radio',{name:/^Custom/}).check();await d.getByRole('checkbox',{name:/^Clinic/}).uncheck();ok(await btn(d,'Save plan').isDisabled(),'no module chosen');await d.getByRole('checkbox',{name:/^Dental/}).check();await btn(d,'Save plan').click();await page.getByText(/Plan of .* changed\./).waitFor();await card.getByText('Plan: Custom').waitFor();
},{sa:true});
test('super-admin/invalid: a wrong sign-in is explained',async({page})=>{
 await open(page,'superadmin');await page.locator('input[name=email]').fill('nobody@example.test');await page.locator('input[name=password]').fill('Wrong-pass-2026');await page.locator('form button.primary').click();await page.locator('[role=alert]').waitFor();await plain(page,'super sign-in');
},PUBLIC);
test('super-admin/success: a clinic is suspended and opened again',async({page})=>{
 await enter(page,'superadmin',saTab(1));const card=page.locator('.org-card',{hasText:'Northside Example'});await card.getByRole('button',{name:'Change status'}).click();const d=page.getByRole('dialog');await d.getByRole('radio').last().check();await btn(d,'Suspend clinic').click();await page.getByText(/is suspended\./).waitFor();
 const c=await session('clinic0@example.test');ok(Array.isArray(await c.call('patients')),'a suspended clinic may still read');const add=()=>c.call('doctors',{name:'Dr. Synthetic Suspended',specialty:'General Medicine',phone:'',fee:0});ok((await add().catch(x=>x)).status===402,'suspended clinic can still change records');
 await card.getByRole('button',{name:'Change status'}).click();await btn(page.getByRole('dialog'),'Save status').click();await page.getByText(/is active\./).waitFor();ok((await add()).id,'not opened again');
},{sa:true});

const run=async({name,fn,opts})=>{
 const started=Date.now(),ctx=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'}),errors=[];await ctx.addInitScript(()=>localStorage.setItem('careaxis.lang','en'));let page;
 try{
  if(!opts.public){const who=typeof opts.as==='function'?await opts.as():opts.as||(opts.sa?null:await session(OWNER.email,OWNER.password));if(who)await ctx.addCookies(cookieFor(who,BASE));if(opts.sa)await ctx.addCookies(cookieFor(data.superadmin,BASE));}
  page=await ctx.newPage();page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(e.message));await fn({page,errors});ok(!errors.length,'script error: '+errors[0]);results.push({name,status:'pass',ms:Date.now()-started});
 }catch(e){const seen=page?(await page.locator('[role=dialog], #content, main').last().innerText().catch(()=>'')).replace(/\s+/g,' ').slice(0,260):'';results.push({name,status:'fail',reason:e.message.split('\n').slice(0,3).join(' '),seen,ms:Date.now()-started});}
 await ctx.close();if(out)writeFileSync(out,JSON.stringify(results,null,1));
};
// Checks that nothing was saved run before the ones that save the same record.
const mine=tests.filter((_,i)=>i%parts===part-1),inOrder=[mine.filter(t=>t.opts.first),mine.filter(t=>!t.opts.first&&!t.opts.last),mine.filter(t=>t.opts.last)];
for(const group of inOrder)await Promise.all(Array.from({length:4},async()=>{while(group.length)await run(group.shift());}));
await browser.close();stopServer();
const failed=results.filter(r=>r.status==='fail');console.log(`${results.length-failed.length} of ${results.length} passed`);
for(const f of failed)console.log('FAIL',f.name,'\n   ',f.reason,'\n   ',f.seen);
process.exit(failed.length?1:0);
