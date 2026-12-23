// Behaviour tests in a real browser, with synthetic records on an in-memory server.
// Usage: node e2e/flows.mjs [out.json] [only tests whose name contains this]
import {writeFileSync} from 'node:fs';
import {chromium,cookieFor} from './browser.mjs';
import {seed,BASE,OWNER,STAFF_PASSWORD,Client,startServer,stopServer} from './fixtures.mjs';
const out=process.argv[2],only=process.argv[3]||'';
await startServer();
const data=await seed(),browser=await chromium.launch(),tests=[],results=[];
const test=(name,fn,opts={})=>name.includes(only)&&tests.push({name,fn,opts});
const ok=(cond,msg)=>{if(!cond)throw new Error(msg);};
const TECH=/failed to fetch|networkerror|load failed|unexpected token|aborterror|typeerror/i;
const signIn=async(email=OWNER.email,password=OWNER.password)=>{const c=new Client();await c.call('login',{email,password});return c;};
// A page is ready when its code has arrived and nothing is still loading.
const settled=async page=>{await page.waitForLoadState('networkidle');await page.waitForTimeout(80);await page.waitForFunction(()=>!document.querySelector('.boot-screen,.skeleton,.loading-bar'));};
const open=async(page,route)=>{await page.goto(BASE+'/#'+route);await settled(page);};
const text=page=>page.locator('body').innerText();
const login=async(page,email=OWNER.email,password=OWNER.password)=>{await page.locator('input[name=email]').fill(email);await page.locator('input[name=password]').fill(password);await page.locator('form button.primary').click();await page.locator('.sidebar').waitFor();};
const stored=page=>page.evaluate(()=>JSON.stringify({...sessionStorage,...localStorage}));
const btn=(page,name)=>page.getByRole('button',{name,exact:true});

// ---- 1. One failing list must not affect the others ----
const LISTS={patients:['patients','Synthetic Patient One'],doctors:['clinic/doctors','Dr. Sample Dentist'],orders:['lab/orders','Synthetic Patient One'],catalog:['lab/tests',data.priced[0].name],medicines:['pharmacy/stock',data.meds[0].name],'dental/treatments':['dental/treatments',null],'lab-packages':['lab/packages',null]};
const EMPTY=/no patients (yet|found)|no doctors (yet|found)|no lab orders|no tests (yet|found)|no medicines (yet|found)|no treatments (yet|found)|no packages (yet|found)|no orders/i;
for(const broken of Object.keys(LISTS))for(const how of ['500','offline answer'])test(`list ${broken} fails alone (${how})`,async({page})=>{
 let down=true;
 await page.route('**/api/'+broken,r=>r.request().method()!=='GET'||!down?r.continue():how==='500'?r.fulfill({status:500,contentType:'application/json',body:'{"error":"Something went wrong."}'}):r.abort());
 for(const [k,[route,sample]] of Object.entries(LISTS)){
  await open(page,route);const main=page.locator('#content');
  if(k===broken){
   ok(await main.locator('.error-state').count(),`${route}: no error state`);
   ok(!EMPTY.test(await main.innerText()),`${route}: claims to be empty`);
   ok(!TECH.test(await main.innerText()),`${route}: technical text`);
  }else{
   ok(!await main.locator('.error-state').count(),`${route}: broken by ${broken}`);
   if(sample)ok((await main.innerText()).includes(sample),`${route}: records missing`);
  }
 }
 down=false;await open(page,LISTS[broken][0]);
 if(await page.locator('#content .error-state').count())await page.locator('#content .error-state button').first().click();
 await page.locator('#content .error-state').waitFor({state:'detached'});
 if(LISTS[broken][1])await page.locator('#content').getByText(LISTS[broken][1]).first().waitFor();
});
test('slow lists show placeholders, not "empty", and a slow notice',async({page})=>{
 let go;const wait=new Promise(r=>{go=r;});
 await page.route('**/api/patients',async r=>{await wait;await r.continue();});
 await page.goto(BASE+'/#patients');await page.locator('#content .skeleton').waitFor();
 ok(!EMPTY.test(await text(page)),'claims to be empty while loading');
 await page.getByText('The connection is slow.').waitFor({timeout:8000});
 go();await page.getByText('Synthetic Patient One').first().waitFor();
});
test('samples of an order: an error is not shown as loading, and can be retried',async({page})=>{
 let down=true;await page.route('**/api/orders/*/samples',r=>down?r.abort():r.continue());
 await open(page,'lab/orders');await page.locator('#content tr',{hasText:data.orders[0].number}).getByRole('button').first().click();
 const box=page.getByRole('dialog');await box.getByRole('tab',{name:/^Samples/}).click();
 const retry=box.getByRole('button',{name:'Reload samples'});await retry.waitFor();
 const said=await box.innerText();ok(!/Loading samples/.test(said),'still says loading');ok(!TECH.test(said),'technical text');
 down=false;await retry.click();await box.getByText(/of 2 collected/).waitFor();ok(!await retry.count(),'error stays after a retry');
});
test('a failed refresh keeps the list and says it is old',async({page})=>{
 await open(page,'patients');await page.route('**/api/patients',r=>r.abort());
 await page.context().setOffline(true);await page.getByText('You are offline.').waitFor();
 await page.context().setOffline(false);await page.getByText(/Patients could not be refreshed/).waitFor();
 ok((await text(page)).includes('Synthetic Patient One'),'list disappeared');
});

// ---- 2. Unfinished work survives an ended session ----
const expire=async page=>{const c=(await page.context().cookies(BASE)).find(x=>x.name==='careaxis');await fetch(BASE+'/api/logout',{method:'POST',headers:{cookie:'careaxis='+c.value,'Content-Type':'application/json'},body:'{}'});};
const fillPatient=async(page,name)=>{await page.getByLabel('Full name').fill(name);await page.getByLabel(/^Phone/).first().fill('03001112233');await page.locator('#content select[required]').first().selectOption('Female');await page.getByLabel('Age in years').fill('31');await page.getByText(/Draft kept in this tab/).waitFor();};
const savePatient=page=>page.locator('#content form button.primary').last().click();
test('patient registration returns after the session ended',async({page})=>{
 const name='Synthetic Returning Person';await open(page,'patients/new');await fillPatient(page,name);
 ok(!/Synthetic Returning|03001112233/.test(await stored(page)),'readable patient data in browser storage');
 await expire(page);await savePatient(page);
 await page.getByText('Your session has ended.').first().waitFor();await login(page);
 await page.getByText(/Your unfinished entry from/).waitFor();
 ok(await page.getByLabel('Full name').inputValue()===name,'name lost');ok(page.url().endsWith('#patients/new'),'other page: '+page.url());
 await savePatient(page);await page.locator('.success-mark').waitFor();
 ok((await data.admin.call('patients')).filter(p=>p.name===name).length===1,'not saved exactly once');
 await page.reload();await open(page,'patients/new');await page.waitForTimeout(300);ok(!await page.getByLabel('Full name').inputValue(),'draft kept after saving');
});
test('another user never gets the draft',async({page})=>{
 await open(page,'patients/new');await fillPatient(page,'Synthetic Secret Person');await expire(page);await savePatient(page);
 await page.getByText('Your session has ended.').first().waitFor();await login(page,data.users.reception,STAFF_PASSWORD);
 await open(page,'patients/new');await page.waitForTimeout(400);
 ok(!await page.getByLabel('Full name').inputValue(),'draft of another user shown');
 ok(!/careaxis\.draft/.test(await stored(page)),'draft of another user still stored');
});
test('a draft survives a reload of the same session',async({page})=>{
 await open(page,'patients/new');await fillPatient(page,'Synthetic Reload Person');page.on('dialog',d=>d.accept());await page.reload();
 await page.getByText(/Your unfinished entry from/).waitFor();ok(await page.getByLabel('Full name').inputValue()==='Synthetic Reload Person','lost');
 await btn(page,'Discard it').click();ok(!await page.getByLabel('Full name').inputValue(),'not discarded');
});
test('signing out asks first, then deletes the draft',async({page})=>{
 await open(page,'patients/new');await fillPatient(page,'Synthetic Leaving Person');
 await page.locator('.signout').first().click();await btn(page,'Keep working').click();ok(await page.getByLabel('Full name').inputValue(),'form lost');
 await page.locator('.signout').first().click();await btn(page,'Sign out and delete it').click();
 await page.locator('input[name=email], .landing').first().waitFor();ok(!/draft/.test(await stored(page)),'draft left behind');
});
for(const kind of ['treatment','package'])test(`dental ${kind} form returns after the session ended`,async({page})=>{
 const name='Synthetic dental '+kind;await open(page,'dental/treatments');
 if(kind==='package')await page.getByRole('tab',{name:/Packages/}).click();
 await page.locator('.page-actions, .toolbar').getByRole('button',{name:kind==='package'?/Add package/:/Add treatment/}).first().click();
 const d=page.getByRole('dialog');await d.getByLabel(kind==='package'?'Package name':'Treatment name').fill(name);await d.getByLabel('Price (Rs.)',{exact:true}).fill('700');
 await d.getByText(/Draft kept/).waitFor();await expire(page);await d.locator('button.primary').click();
 await page.getByText('Your session has ended.').first().waitFor();await login(page);
 await d.getByText(/Your unfinished entry from/).waitFor();ok(await d.getByLabel(kind==='package'?'Package name':'Treatment name').inputValue()===name,'name lost');
 await d.locator('button.primary').click();await d.waitFor({state:'detached'});
 ok((await data.admin.call('dental/treatments')).filter(x=>x.name===name).length===1,'not saved exactly once');
});
test('expense form returns after the session ended',async({page})=>{
 await open(page,'accounting/expenses');await btn(page,'Add expense').first().click();const d=page.getByRole('dialog');
 await d.locator('select[name=category]').selectOption({index:1});await d.locator('input[name=description]').fill('Synthetic draft expense');await d.locator('input[name=amount]').fill('75');
 await d.getByText(/Draft kept/).waitFor();await expire(page);await d.locator('button.primary').click();await page.getByText('Your session has ended.').first().waitFor();await login(page);
 await d.getByText(/Your unfinished entry from/).waitFor();ok(await d.locator('input[name=description]').inputValue()==='Synthetic draft expense','lost');ok(await d.locator('input[name=amount]').inputValue()==='75','amount lost');
});
test('a warning appears before the session ends',async({page})=>{
 await page.route('**/api/me',async r=>{const a=await r.fetch(),b=await a.json();await r.fulfill({response:a,json:{...b,sessionEndsIn:240_000}});});
 await open(page,'overview');await page.getByText(/Your session ends in 4 minutes/).waitFor();
});

// ---- 3. Connection problems ----
test('offline: clear message, entries kept, saved once after reconnecting',async({page})=>{
 const name='Synthetic Offline Person';await open(page,'patients/new');await fillPatient(page,name);
 await page.context().setOffline(true);await page.getByText('You are offline.').first().waitFor();await savePatient(page);
 await page.locator('#content form [role=alert]').first().waitFor();ok(!TECH.test(await text(page)),'technical text');
 ok(await page.getByLabel('Full name').inputValue()===name,'form lost');
 await page.context().setOffline(false);await page.getByText('You are back online.').waitFor();await savePatient(page);await page.locator('.success-mark').waitFor();
 ok((await data.admin.call('patients')).filter(p=>p.name===name).length===1,'not saved exactly once');
});
const addExpense=async(page,label,amount)=>{await open(page,'accounting/expenses');await btn(page,'Add expense').first().click();const d=page.getByRole('dialog');await d.locator('select[name=category]').selectOption({index:1});await d.locator('input[name=description]').fill(label);await d.locator('input[name=amount]').fill(amount);return d;};
const expensesNamed=async label=>(await data.admin.call('expenses')).filter(x=>x.description===label);
test('lost answer to a save is found out, not repeated',async({page})=>{
 const label='Synthetic lost answer';let posts=0;const d=await addExpense(page,label,'40');
 await page.route('**/api/expenses',async r=>{if(r.request().method()!=='POST')return r.continue();posts++;await r.fetch();await r.abort();});
 await d.locator('button.primary').click();await d.waitFor({state:'detached'});
 ok(posts===1,posts+' posts');ok((await expensesNamed(label)).length===1,'not saved exactly once');
});
test('lost answer and no connection: pressing save again does not double it',async({page})=>{
 const label='Synthetic lost twice';let down=true;const d=await addExpense(page,label,'41');
 await page.route('**/api/expenses',async r=>{if(r.request().method()!=='POST'||!down)return r.continue();await r.fetch();await r.abort();});
 await page.route('**/api/requests/**',r=>down?r.abort():r.continue());
 await d.locator('button.primary').click();await d.getByText(/The connection was lost before CareAxis confirmed this/).waitFor();
 down=false;await d.locator('button.primary').click();await d.waitFor({state:'detached'});ok((await expensesNamed(label)).length===1,'not saved exactly once');
});
test('double click saves once',async({page})=>{
 const label='Synthetic double click',d=await addExpense(page,label,'42');await d.locator('button.primary').dblclick();await d.waitFor({state:'detached'});ok((await expensesNamed(label)).length===1,'saved twice');
});
test('sign-in explains a connection problem',async({page})=>{
 await page.route('**/api/login',r=>r.abort());await open(page,'signin');await page.locator('input[name=email]').fill(OWNER.email);await page.locator('input[name=password]').fill('x');await page.locator('form button.primary').click();
 const m=await page.locator('.login [role=alert]').innerText();ok(!TECH.test(m)&&/could not be reached/.test(m),m);
},{public:true});

// ---- 4. Tabs with the keyboard ----
const TABBED=['dental/treatments','pharmacy/stock','accounting/summary','patients/view/'+data.people[0].id];
for(const lang of ['en','ur'])test(`tabs work with the keyboard (${lang})`,async({page})=>{
 for(const route of TABBED){
  await open(page,route);const list=page.getByRole('tablist').first(),tabs=list.getByRole('tab'),n=await tabs.count();ok(n>1,route+': no tabs');
  const at=async()=>{const i=await tabs.evaluateAll(els=>els.findIndex(e=>e===document.activeElement));const el=tabs.nth(i);ok(i>=0,route+': focus left the tabs');
   ok(await el.getAttribute('aria-selected')==='true',route+': focused tab not selected');
   const panel=page.locator('#'+await el.getAttribute('aria-controls'));ok(await panel.count()===1&&await panel.getAttribute('role')==='tabpanel',route+': no panel');
   ok(await panel.getAttribute('aria-labelledby')===await el.getAttribute('id'),route+': panel not named by its tab');
   ok(await tabs.evaluateAll(els=>els.filter(e=>e.tabIndex===0).length)===1,route+': more than one tab stop');return i;};
  const [next,prev]=lang==='ur'?['ArrowLeft','ArrowRight']:['ArrowRight','ArrowLeft'];
  await tabs.first().focus();await page.keyboard.press('Home');ok(await at()===0,route+': Home');
  await page.keyboard.press(next);ok(await at()===1,route+': next');await page.keyboard.press(prev);ok(await at()===0,route+': previous');
  await page.keyboard.press(prev);ok(await at()===n-1,route+': wrap');await page.keyboard.press('Home');await page.keyboard.press('End');ok(await at()===n-1,route+': End');
  ok(await tabs.nth(n-1).evaluate(e=>getComputedStyle(e).outlineStyle!=='none'),route+': focus not visible');
 }
},{lang});
test('dialogs trap focus, close with Escape and give focus back',async({page})=>{
 await open(page,'dental/treatments');const opener=page.locator('.page-actions, .toolbar').getByRole('button',{name:/Add treatment/}).first();await opener.click();
 const d=page.getByRole('dialog');await d.waitFor();for(let i=0;i<25;i++)await page.keyboard.press('Tab');
 ok(await d.evaluate(e=>e.contains(document.activeElement)),'focus left the dialog');await page.keyboard.press('Escape');await d.waitFor({state:'detached'});
 ok(await opener.evaluate(e=>e===document.activeElement),'focus not returned');
});

// ---- 5. Search ----
test('dental search names what is searched and keeps each tab apart',async({page})=>{
 await open(page,'dental/treatments');const box=page.locator('#content .search input');
 await box.fill('zzz');await page.getByText('No treatments found').waitFor();await page.getByRole('tab',{name:/Packages/}).click();
 ok(await box.inputValue()===''&&/packages/i.test(await box.getAttribute('placeholder')),'package search wrong');
 await box.fill('zzz');await page.getByText('No packages found').waitFor();await page.locator('.search-clear').click();ok(await box.inputValue()===''&&!await page.getByText('No packages found').count(),'not cleared');
});
test('pharmacy tells an unmatched search from an empty stock',async({page})=>{
 await open(page,'pharmacy/stock');const box=page.locator('#content .search input');await box.fill('zzzz');await page.getByText('No medicines found').waitFor();ok(/zzzz/.test(await page.locator('.no-match').innerText()),'query not named');
 await page.locator('.no-match button').click();await page.getByText(data.meds[0].name).first().waitFor();
 await page.route('**/api/medicines',r=>r.fulfill({json:[]}));await page.reload();await page.waitForLoadState('networkidle');const s=await page.locator('#content').innerText();ok(!/No medicines found/.test(s)&&/no medicines/i.test(s),'empty stock text: '+s.slice(0,200));
});
for(const [route,none] of [['patients','No matching patients'],['clinic/doctors','No doctors found'],['lab/tests','No tests found'],['lab/packages',null],['admin/users','No users found'],['lab/orders',null]])test('search without a match on '+route,async({page})=>{
 await open(page,route);const box=page.locator('#content .search input').first();if(!await box.count()){ok(!none,'no search field');return;}await box.fill('zzqqxx');await page.locator('.no-match').waitFor();if(none)await page.getByText(none).first().waitFor();
 await page.locator('.no-match button').first().click();ok(await box.inputValue()==='','not cleared');ok(!await page.locator('.no-match').count(),'still no match');
});

// ---- 6. Super Admin on a phone ----
test('super admin clinics work at 360px',async({page})=>{
 await page.context().addCookies(cookieFor(data.superadmin,BASE));await page.setViewportSize({width:360,height:780});await open(page,'superadmin');await page.locator('.sa-tabs button').nth(1).click();await page.locator('.org-card').first().waitFor();
 ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'page scrolls sideways');
 for(const b of await page.locator('.org-card button').all()){const r=await b.boundingBox();if(r)ok(r.x>=0&&r.x+r.width<=360||await b.evaluate(e=>!!e.closest('.tablewrap,.segmented.scroll')),'button outside: '+await b.innerText());}
 const f=page.locator('.segmented.scroll button');await f.last().click();ok((await f.last().boundingBox()).x<360,'last filter not reachable');await f.first().click();
 await page.locator('.search input').fill('northside');ok(await page.locator('.org-card').count()===1,'search');
 await page.route('**/api/superadmin/clinics',r=>r.abort());await page.locator('.sa-tabs button').nth(0).click();await page.locator('.sa-tabs button').nth(1).click();await page.locator('.error-state').waitFor();ok(!TECH.test(await text(page)),'technical text');
});

// ---- 7. Daily work ----
const stockOf=async id=>(await data.admin.call('medicines')).find(x=>x.id===id).stock;
const chooseSale=async(page,m,n)=>{await page.getByLabel('Medicine 1',{exact:true}).selectOption(m.id);await page.getByLabel('Quantity 1',{exact:true}).fill(String(n));};
test('sale: a lost answer lowers stock once and still shows the receipt',async({page})=>{
 const m=data.meds[1],before=await stockOf(m.id);let posts=0;await open(page,'pharmacy/sell');await chooseSale(page,m,2);
 await page.route('**/api/checkout',async r=>{posts++;await r.fetch();await r.abort();});
 await btn(page,'Complete sale').click();await page.locator('.receipt-total').waitFor();
 ok(posts===1,posts+' posts');ok(await stockOf(m.id)===before-2,'stock wrong');ok(!await page.getByLabel('Medicine 1',{exact:true}).inputValue(),'sale not cleared');
 await open(page,'pharmacy/sales');ok((await page.locator('#content table').innerText()).includes(m.name),'not in history');
});
test('sale returns after the session ended',async({page})=>{
 const m=data.meds[2],before=await stockOf(m.id);await open(page,'pharmacy/sell');await chooseSale(page,m,3);await page.getByText(/Draft kept/).waitFor();
 await expire(page);await btn(page,'Complete sale').click();await page.getByText('Your session has ended.').first().waitFor();await login(page);await page.getByText(/Your unfinished entry from/).waitFor();
 ok(await page.getByLabel('Medicine 1',{exact:true}).inputValue()===m.id&&await page.getByLabel('Quantity 1',{exact:true}).inputValue()==='3','sale lost');ok(await stockOf(m.id)===before,'stock changed too early');
 await btn(page,'Complete sale').click();await page.locator('.receipt-total').waitFor();ok(await stockOf(m.id)===before-3,'stock wrong');
});
test('medicine import interrupted half way never adds stock twice',async({page})=>{
 const csv='name,form,price,stock\n'+Array.from({length:150},(_,i)=>`Synthetic Import ${i+1},Tablet,10,5`).join('\n');
 await open(page,'pharmacy/import');const d=page.getByRole('dialog');await d.locator('input[type=file]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 let n=0,down=true;await page.route('**/api/medicines/import',async r=>{n++;if(n===2&&down){await r.fetch();return r.abort();}await r.continue();});await page.route('**/api/requests/**',r=>down?r.abort():r.continue());
 const go=d.locator('button.primary').last();await go.click();await d.getByText(/100 medicines from this file are already saved/).waitFor();ok(await d.locator('fieldset.plain-fieldset').evaluate(e=>e.disabled),'rows can still be changed');
 down=false;await go.click();await d.getByText(/already saved/).waitFor({state:'detached'});await page.waitForLoadState('networkidle');
 const got=(await data.admin.call('medicines')).filter(m=>/^Synthetic Import /.test(m.name));ok(got.length===150,got.length+' medicines');ok(got.every(m=>m.stock===5),'stock added twice');
});
for(const role of ['reception','lab','doctor','pharmacy','accounts'])test(`${role}: own pages work, others explain`,async({page,errors})=>{
 await open(page,'signin');await login(page,data.users[role],STAFF_PASSWORD);await page.waitForLoadState('networkidle');
 const links=await page.locator('.sidebar a[href^="#"], .sidebar nav button').count();ok(links>0,'no navigation');
 for(const r of ['overview','patients','clinic/doctors','lab/orders','lab/report','lab/tests','lab/packages','dental/treatments','pharmacy/stock','pharmacy/sell','accounting/summary','accounting/payments','admin/users','settings']){await open(page,r);await page.waitForTimeout(80);
  ok(!await page.locator('#content .error-state').count(),r+': error state');ok((await page.locator('#content').innerText()).trim().length>10,r+': blank');}
 await open(page,'admin/users');await page.getByText('Not available for your role').waitFor();ok(!errors.length,errors.join('; '));
},{public:true});

const run=async({name,fn,opts})=>{
 const started=Date.now(),ctx=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'}),errors=[];await ctx.addInitScript(l=>localStorage.setItem('careaxis.lang',l),opts.lang||'en');
 let page;
 try{
  if(!opts.public)await ctx.addCookies(cookieFor(await signIn(),BASE));
  page=await ctx.newPage();page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(e.message));await fn({page,errors});results.push({name,status:'pass',ms:Date.now()-started});
 }catch(e){const seen=page?(await page.locator('body').innerText().catch(()=>'')).replace(/\s+/g,' ').slice(0,240):'';results.push({name,status:'fail',reason:e.message.split('\n').slice(0,3).join(' ')+(errors.length?' | page: '+errors[0]:''),seen,ms:Date.now()-started});}
 await ctx.close();
};
await Promise.all(Array.from({length:6},async()=>{while(tests.length)await run(tests.shift());}));
await browser.close();stopServer();if(out)writeFileSync(out,JSON.stringify(results,null,1));
const failed=results.filter(r=>r.status==='fail');console.log(`${results.length-failed.length} of ${results.length} passed`);
for(const f of failed)console.log('FAIL',f.name,'\n   ',f.reason,'\n   ',f.seen);
process.exit(failed.length?1:0);
