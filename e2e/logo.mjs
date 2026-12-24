// The CareAxis logo on every screen without a clinic logo, and the clinic's own logo where it has one. Usage: node e2e/logo.mjs [screenshot folder]
import {mkdirSync} from 'node:fs';
import {chromium,cookieFor} from './browser.mjs';
import {seed,BASE,OWNER,STAFF_PASSWORD,Client,startServer,stopServer} from './fixtures.mjs';
const shots=process.argv[2];setTimeout(()=>{console.log('Stopped after 80 seconds');process.exit(1);},80000);process.on('unhandledRejection',e=>{console.log('FAIL',e.message);process.exit(1);});if(shots)mkdirSync(shots,{recursive:true});
await startServer();
const data=await seed(),browser=await chromium.launch(),failed=[];let count=0;
const OWN='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const signed=async(email,password)=>{const c=new Client();await c.call('login',{email,password});return c;};
const ok=(name,c,seen='')=>{count++;if(!c)failed.push(name+' '+JSON.stringify(seen));};
const context=async client=>{const c=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce'});c.setDefaultTimeout(9000);if(client)await c.addCookies(cookieFor(client,BASE));return c;};
// Every logo on the page: it has loaded, is square, and is not squeezed.
const logos=page=>page.evaluate(()=>[...document.querySelectorAll('img.logo,img.org-logo')].map(i=>({cls:i.className,own:i.src.includes('/api/organization/logo?v='),loaded:i.complete&&i.naturalWidth>0,w:i.offsetWidth,h:i.offsetHeight})));
const visit=async(ctx,url,name,own=false)=>{
 const page=await ctx.newPage();await page.goto(BASE+url);await page.locator('img.logo,img.org-logo').first().waitFor();await page.waitForLoadState('networkidle');
 const l=await logos(page);ok(name,l.length&&l.every(x=>x.loaded&&x.own===own&&x.w===32&&x.h===32),l);
 if(shots)await page.screenshot({path:`${shots}/${name.replace(/\W+/g,'-')}.png`});return page;
};
const out=await context();
const home=await visit(out,'/','landing');
const icon=await home.evaluate(async()=>{const r=[];for(const l of document.querySelectorAll('link[rel=icon],link[rel=apple-touch-icon]')){const x=await fetch(l.href);r.push([x.status,x.headers.get('content-type')]);}return r;});
ok('browser tab icons',JSON.stringify(icon).includes('image/svg+xml')&&JSON.stringify(icon).includes('image/png')&&icon.every(x=>x[0]===200),icon);
await visit(out,'/#signin','sign in');await visit(out,'/#signup','sign up');await visit(out,'/#superadmin','super admin');
const owner=await context(await signed(OWNER.email,OWNER.password));await visit(owner,'/#overview','workspace without a logo');
const clinic=new Client();await clinic.call('signup',{organizationName:'Own Logo Clinic',ownerName:'Sample Owner',email:'ownlogo@example.test',phone:'03000000098',password:STAFF_PASSWORD,logo:OWN});
await visit(await context(clinic),'/#overview','workspace with its own logo',true);
// The A4 report of a workspace without a logo carries the CareAxis one.
const page=await owner.newPage();await page.addInitScript(()=>{window.__printed=[];new MutationObserver(l=>{for(const m of l)for(const n of m.addedNodes)if(n.tagName==='IFRAME')window.__printed.push(n);}).observe(document,{childList:true,subtree:true});});
// Only the print button matters here, so the first order is shown as verified with a synthetic result.
await page.route('**/api/orders',async r=>{const x=await r.fetch(),l=await x.json();Object.assign(l[0],{status:'Verified',results:[{testId:l[0].tests[0].id,parameter:'Synthetic',value:'1',unit:'',reference:''}]});await r.fulfill({response:x,json:l});});
const first=(await data.admin.call('orders'))[0];
await page.goto(BASE+'/#lab/orders');await page.locator('#content tr',{hasText:first.number}).getByRole('button').first().click();await page.getByRole('button',{name:/A4/}).first().click();await page.waitForFunction(()=>window.__printed.length);await page.waitForTimeout(300);
const html=await page.evaluate(()=>window.__printed.map(f=>f.srcdoc||f.contentDocument?.documentElement.outerHTML||'').join());
ok('A4 report',/<div class="head"><img src="data:image\/svg/.test(html),html.slice(html.indexOf('class="head"'),html.indexOf('class="head"')+120));
if(shots){await page.setContent(html);await page.setViewportSize({width:800,height:700});await page.screenshot({path:shots+'/a4.png'});}
// Settings: a chosen file is previewed, saved, shown at once in the sidebar and on the report, then removed again.
{
 const c=await context(await signed(OWNER.email,OWNER.password)),p=await c.newPage(),file={name:'logo.png',mimeType:'image/png',buffer:Buffer.from(OWN.split(',')[1],'base64')};
 await p.goto(BASE+'/#settings');const box=p.locator('section[aria-labelledby=logo-head]'),input=box.locator('input[type=file]'),b=n=>box.getByRole('button',{name:n,exact:true}),side=p.locator('.sidebar-brand img');
 await box.getByText('Upload logo').waitFor();
 await input.setInputFiles({...file,name:'x.svg',mimeType:'image/svg+xml'});ok('settings: wrong type',await box.getByText('Choose a PNG, JPEG or WebP image.').isVisible().catch(()=>false)||await box.getByRole('alert').innerText());
 await input.setInputFiles({...file,buffer:Buffer.from('not an image')});await box.getByText('The file could not be read.').waitFor();ok('settings: broken file cannot be saved',!await b('Save changes').count());
 await input.setInputFiles(file);await b('Save changes').waitFor();ok('settings: not saved before the button',(await side.getAttribute('class'))==='logo');
 await b('Cancel').click();ok('settings: cancel',!await b('Save changes').count());
 await input.setInputFiles(file);await b('Save changes').click();await p.getByText('Logo saved.').waitFor();ok('settings: sidebar changes at once',(await side.getAttribute('class'))==='org-logo'&&await side.evaluate(i=>i.decode().then(()=>true,()=>false)));
 const first=await side.getAttribute('src');if(shots)await p.screenshot({path:shots+'/settings-logo.png'});
 await p.waitForTimeout(20);await input.setInputFiles(file);await b('Save changes').click();await p.waitForFunction(s=>document.querySelector('.sidebar-brand img').getAttribute('src')!==s,first);ok('settings: a second change has a new address',true);
 await b('Remove').click();await b('Save changes').click();await p.getByText('Logo removed.').waitFor();ok('settings: removed',(await side.getAttribute('class'))==='logo');
 if(shots){await p.setViewportSize({width:320,height:700});await p.evaluate(()=>document.querySelector('#logo-head').scrollIntoView());await p.screenshot({path:shots+'/settings-logo-phone.png'});}
}
await browser.close();stopServer();console.log(`${count-failed.length} of ${count} passed`);for(const f of failed)console.log('FAIL',f);
process.exit(failed.length?1:0);
