// Branches in a real browser, with synthetic records on an in-memory server. Usage: node e2e/branches.mjs [out.json] [name filter] [screenshot folder]
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium,cookieFor} from './browser.mjs';
import {seed,BASE,OWNER,STAFF_PASSWORD,Client,startServer,stopServer} from './fixtures.mjs';
const [,,out,only='',shots]=process.argv;if(shots)mkdirSync(shots,{recursive:true});
await startServer();
const data=await seed(),browser=await chromium.launch(),results=[],tests=[];
const test=(name,fn,opts={})=>name.includes(only)&&tests.push({name,fn,opts}),ok=(c,m)=>{if(!c)throw new Error(m);};
const settled=async p=>{await p.waitForLoadState('networkidle');await p.waitForTimeout(80);await p.waitForFunction(()=>!document.querySelector('.boot-screen,.skeleton,.loading-bar'));};
const open=async(p,r)=>{await p.goto(BASE+'/#'+r);await settled(p);};
const main=p=>p.locator('#content'),picker=p=>p.locator('.branch-switch select'),btn=(p,n)=>p.getByRole('button',{name:n,exact:true});
const choose=async(p,label)=>{await picker(p).selectOption({label});await settled(p);};
const signed=async(email,password=STAFF_PASSWORD)=>{const c=new Client();await c.call('login',{email,password});return c;};
const run=async({name,fn,opts})=>{
 const ctx=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'}),errors=[];let page;await ctx.addInitScript(l=>localStorage.setItem('careaxis.lang',l),opts.lang||'en');
 try{const c=opts.as?await signed(opts.as):await signed(OWNER.email,OWNER.password);await ctx.addCookies(cookieFor(c,BASE));page=await ctx.newPage();page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(e.message));await fn(page,ctx);ok(!errors.length,'page error: '+errors[0]);results.push({name,status:'pass'});}
 catch(e){results.push({name,status:'fail',reason:e.message.split('\n').slice(0,3).join(' '),seen:page?(await page.locator('body').innerText().catch(()=>'')).replace(/\s+/g,' ').slice(0,300):''});if(shots&&page)await page.screenshot({path:`${shots}/fail-${results.length}.png`}).catch(()=>{});}
 await ctx.close();
};

// --- One branch: nothing about branches on the working screens ---
await run({name:'one branch: nothing about branches is shown',opts:{},fn:async page=>{
 for(const r of ['overview','lab/orders','pharmacy/stock','accounting/summary','admin/users','patients/view/'+data.people[0].id]){await open(page,r);ok(!/branch/i.test(await page.locator('body').innerText()),r+' mentions branches');}
 ok(!await picker(page).count(),'picker shown');
}});
// --- Created through the screen, then used by the tests below ---
await run({name:'settings: add a branch, with errors shown, and edit the main one',opts:{},fn:async page=>{
 await open(page,'settings');await btn(page,'Add branch').click();const d=page.getByRole('dialog');
 await d.getByLabel('Branch name').fill('main BRANCH');await btn(d,'Add branch').click();await d.getByText('Another branch already has this name.').waitFor();
 await d.getByLabel('Branch name').fill('City branch');await d.getByLabel(/^Address/).fill('Synthetic Road 12');await d.getByLabel(/^Phone/).fill('0300-0000012');await btn(d,'Add branch').click();
 await d.waitFor({state:'detached'});await page.locator('.branch-list').getByText('City branch').waitFor();await picker(page).waitFor();
 ok((await picker(page).locator('option').allInnerTexts()).join()==='All branches,Main branch,City branch','options');
 await btn(page,'Edit Main branch').click();await d.getByLabel(/^Phone/).fill('0300-0000001');await btn(d,'Save changes').click();await d.waitFor({state:'detached'});await page.locator('.branch-list').getByText('0300-0000001').waitFor();
 if(shots)await page.screenshot({path:shots+'/settings.png',fullPage:true});
}});
await run({name:'buying a plan with branches opens them once the payment is approved',opts:{as:'clinic1@example.test'},fn:async page=>{
 const s=data.superadmin,all=[{id:'plus',name:'Plus plan',price:9000,description:'',branches:false},{id:'premium',name:'Premium',price:15000,description:'',branches:true}];
 await s.call('superadmin/settings',{trialDays:14,signupOpen:true,paymentInstructions:'Synthetic instructions',plans:all},'PUT');
 await open(page,'settings');ok(!await btn(page,'Add branch').count(),'offered without the plan');
 const box=page.locator('section',{has:page.locator('#sub-head')});await box.getByRole('radio',{name:/^Premium/}).check();
 await box.getByLabel(/^Reference|reference/i).first().fill('SYNTHETIC-REFERENCE-0002');const how=box.locator('select');if(await how.count())await how.first().selectOption({index:1});
 await box.locator('button.primary').click();await page.getByText('Payment sent for review.').waitFor();await page.reload();await settled(page);ok(!await btn(page,'Add branch').count(),'opened before approval');
 const org=(await s.call('superadmin/clinics')).find(c=>c.email==='clinic1@example.test'),pay=org.payments.at(-1);await s.call(`superadmin/clinics/${org.id}/payments/${pay.id}/approve`,{months:1});
 await page.reload();await settled(page);await btn(page,'Add branch').click();const d=page.getByRole('dialog');await d.getByLabel('Branch name').fill('Second clinic');await btn(d,'Add branch').click();await d.waitFor({state:'detached'});await picker(page).waitFor();
}});
const B=(await data.admin.call('branches')).find(b=>b.name==='City branch')?.id;
const inB=await signed(OWNER.email,OWNER.password);inB.branch=B;

test('switching shows only that branch, and a reload stays in it',async page=>{
 await open(page,'lab/orders');await main(page).getByText(data.orders[0].number).waitFor();
 const o=await inB.call('orders',{patientId:data.people[3].id,testIds:[data.priced[0].id],packageIds:[]});
 await choose(page,'City branch');await main(page).getByText(o.number).waitFor();ok(!await main(page).getByText(data.orders[0].number).count(),'other branch visible');
 await page.reload();await settled(page);ok(await picker(page).inputValue()===B,'branch lost');await main(page).getByText(o.number).waitFor();
 await choose(page,'All branches');await main(page).getByText(data.orders[0].number).waitFor();ok(/City branch/.test(await main(page).locator('tr',{hasText:o.number}).innerText()),'branch name missing');
 ok(!await btn(main(page),'New lab order').count(),'can add in All branches');
});
test('a slow answer of the old branch never appears in the new one',async page=>{
 await open(page,'overview');let hold=true;const late=[];
 await page.route('**/api/orders',async r=>{if(hold&&r.request().headers()['x-branch']==='main'){await new Promise(go=>late.push(go));}await r.continue().catch(()=>{});});
 await page.goto(BASE+'/#lab/orders');await page.reload();await picker(page).waitFor();await page.waitForTimeout(300);ok(late.length,'nothing was held');
 hold=false;await picker(page).selectOption({label:'City branch'});await page.waitForTimeout(400);late.forEach(go=>go());await settled(page);await page.waitForTimeout(300);
 ok(!await main(page).getByText(data.orders[0].number).count(),'late answer shown');
});
test('two tabs work in two branches',async(page,ctx)=>{
 await open(page,'pharmacy/stock');const two=await ctx.newPage();await two.goto(BASE+'/#pharmacy/stock');await settled(two);await choose(two,'City branch');
 const sent=[];for(const p of [page,two])p.on('request',r=>{if(/api\/orders$/.test(r.url()))sent.push(r.headers()['x-branch']);});
 await page.reload();await settled(page);await two.reload();await settled(two);ok(sent.join()==='main,'+B,'headers '+sent);
});
test('an unfinished form asks before the branch changes',async page=>{
 await open(page,'patients/new');await page.locator('#content input').first().fill('Synthetic Draft');await page.waitForTimeout(300);
 await picker(page).selectOption({label:'City branch'});const d=page.getByRole('dialog');await d.getByText('You have an unfinished form.',{exact:false}).waitFor();
 await btn(d,'Keep working').click();ok(await picker(page).inputValue()==='main','changed anyway');ok(await page.locator('#content input').first().inputValue()==='Synthetic Draft','entry lost');
 await picker(page).selectOption({label:'City branch'});await btn(d,'Change branch and delete it').click();await settled(page);
 ok(await picker(page).inputValue()===B,'not changed');ok(await page.locator('#content input').first().inputValue()==='','draft came into the other branch');
});
test('"All branches" asks for a branch before adding, then opens the page',async page=>{
 await open(page,'overview');await choose(page,'All branches');
 for(const r of ['patients/new','pharmacy/sell','lab/new','lab/report','pharmacy/import']){await open(page,r);await main(page).getByText('Choose a branch first').waitFor();}
 if(shots)await page.screenshot({path:shots+'/choose.png'});
 await open(page,'pharmacy/sell');await main(page).getByRole('button',{name:'City branch'}).click();await settled(page);ok(await picker(page).inputValue()===B,'not switched');ok(!await main(page).getByText('Choose a branch first').count(),'still asking');
 await choose(page,'All branches');for(const r of ['overview','patients','pharmacy/stock','pharmacy/sales','accounting/summary','accounting/payments','accounting/expenses','admin/users','settings','clinic/doctors','lab/tests','dental/treatments']){await open(page,r);ok(!await main(page).locator('.error-state').count(),r+' fails');}
 await open(page,'accounting/expenses');ok(!await btn(main(page),'Add expense').count(),'expense can be added');
});
test('stock is sent to another branch and both sides show it',async page=>{
 const before=(await data.admin.call('medicines')).find(m=>m.id===data.meds[1].id).stock,name=data.meds[1].name;
 await open(page,'pharmacy/stock');await page.getByLabel(/^Search/).last().fill(name);await main(page).getByRole('button',{name:`Send ${name} to another branch`}).first().click();
 const d=page.getByRole('dialog'),q=d.getByLabel('Quantity to send');await q.fill(String(before+1));ok(await btn(d,'Send').isDisabled(),'too many allowed');
 await q.fill('7');if(shots)await page.screenshot({path:shots+'/transfer.png'});await btn(d,'Send').click();await d.waitFor({state:'detached'});await page.getByText(`7 of ${name} sent to City branch.`).waitFor();
 ok((await data.admin.call('medicines')).find(m=>m.id===data.meds[1].id).stock===before-7,'main stock');ok((await inB.call('medicines')).find(m=>m.id===data.meds[1].id).stock===7,'city stock');
 await choose(page,'All branches');await page.getByLabel(/^Search/).last().fill(name);await main(page).getByText(`Main branch: ${before-7} · City branch: 7`).waitFor();
});
test('accounts: one branch, and all of them side by side',async page=>{
 await inB.call('expenses',{category:'Rent',amount:321,method:'Cash',description:'Synthetic rent',date:new Date().toISOString().slice(0,10)});
 await open(page,'accounting/expenses');ok(!await main(page).getByText('Synthetic rent').count(),'other branch expense');await choose(page,'City branch');await main(page).getByText('Synthetic rent').waitFor();
 await open(page,'accounting/summary');ok(!await main(page).getByText('By branch').count(),'table in one branch');await choose(page,'All branches');await main(page).getByText('By branch').waitFor();ok(/City branch[\s\S]*321/.test(await main(page).innerText()),'city expenses');
 if(shots)await page.screenshot({path:shots+'/accounts.png',fullPage:true});
});
test('a staff account gets its branches and sees only them',async(page,ctx)=>{
 await open(page,'admin/users');await btn(main(page),'Add user').click();const d=page.getByRole('dialog');
 await d.getByLabel(/^Full name|^Name/).first().fill('Sample City Accountant');await d.getByLabel(/^Email/).fill('city-accounts@example.test');await d.getByRole('radio',{name:/^Accountant|^Accounts/}).check();
 for(const p of await d.locator('input[type=password]').all())await p.fill(STAFF_PASSWORD);
 const save=d.locator('.form-actions button.primary');ok(await save.isDisabled(),'saved without a branch');await d.getByRole('checkbox',{name:/^City branch/}).check();if(shots)await page.screenshot({path:shots+'/user.png'});await save.click();await d.waitFor({state:'detached'});
 ok(/City branch/.test(await main(page).locator('tr',{hasText:'Sample City Accountant'}).innerText()),'branch not listed');
 await ctx.clearCookies();await ctx.addCookies(cookieFor(await signed('city-accounts@example.test'),BASE));await open(page,'accounting/expenses');await page.reload();await settled(page);
 ok(!await picker(page).count(),'can choose');ok(await page.locator('.branch-switch').innerText()==='City branch','own branch not named');ok(!await main(page).getByText('Synthetic supplies').count(),'sees the main branch');
});
test('patient history is shared: another branch is named, without its prices or its order page',async page=>{
 const p=data.people[4],o=await inB.call('orders',{patientId:p.id,testIds:[data.priced[1].id],packageIds:[]});
 await open(page,'patients/view/'+p.id);const box=page.locator('#content');for(const n of await box.getByRole('tab').all()){await n.click();if(await box.getByText(o.number).count())break;}
 ok(/City branch/.test(await box.innerText()),'branch not named');ok(!await btn(box,'Open order').count(),'opens an order of another branch');
},{as:'lab@example.test'});
test('the receipt prints the branch',async page=>{
 await inB.call(`medicines/${data.meds[2].id}/stock`,{quantity:5,reason:'e2e stock'},'PUT');const s=await inB.call('pharmacy/sales',{items:[{medicineId:data.meds[2].id,quantity:1}]});
 await page.addInitScript(()=>{const seen=[];window.__printed=seen;new MutationObserver(l=>{for(const m of l)for(const n of m.addedNodes)if(n.tagName==='IFRAME')seen.push(n);}).observe(document,{childList:true,subtree:true});});
 await open(page,'pharmacy/sales');await choose(page,'City branch');const row=main(page).locator('tr',{hasText:s.number});await row.getByRole('button',{name:/print|receipt/i}).first().click();await page.waitForTimeout(300);
 const html=await page.evaluate(()=>window.__printed.map(f=>f.srcdoc||f.contentDocument?.documentElement.outerHTML||'').join());ok(/City branch<br>Synthetic Road 12<br>0300-0000012/.test(html),'address missing: '+html.slice(0,80));
});
test('phone, Urdu: the picker fits and works',async page=>{
 await page.setViewportSize({width:320,height:700});await open(page,'overview');await picker(page).waitFor();ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow');
 if(shots)await page.screenshot({path:shots+'/phone.png'});await choose(page,'City branch');ok(await picker(page).inputValue()===B,'not switched');
},{lang:'ur'});
await Promise.all(Array.from({length:4},async()=>{while(tests.length)await run(tests.shift());}));
await browser.close();stopServer();if(out)writeFileSync(out,JSON.stringify(results,null,1));
const failed=results.filter(r=>r.status==='fail');console.log(`${results.length-failed.length} of ${results.length} passed`);for(const f of failed)console.log('FAIL',f.name,'\n   ',f.reason,'\n   ',f.seen);
process.exit(failed.length?1:0);
