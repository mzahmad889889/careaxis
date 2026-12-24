// The back arrows: each is named, has a tip, goes one step back, and points the right way in Urdu. Usage: node e2e/back.mjs [screenshot folder]
import {mkdirSync} from 'node:fs';
import {chromium} from './browser.mjs';
import {seed,BASE,startServer,stopServer} from './fixtures.mjs';
const shots=process.argv[2];if(shots)mkdirSync(shots,{recursive:true});setTimeout(()=>{console.log('Stopped after 80 seconds');process.exit(1);},80000);
process.on('unhandledRejection',e=>{console.log('FAIL',e.message);process.exit(1);});
await startServer();await seed();
const browser=await chromium.launch(),failed=[];let count=0;const ok=(n,c,seen='')=>{count++;if(!c)failed.push(n+' '+JSON.stringify(seen));};
for(const [lang,width] of [['en',1280],['ur',320]]){
 const ctx=await browser.newContext({viewport:{width,height:800},reducedMotion:'reduce'});ctx.setDefaultTimeout(9000);await ctx.addInitScript(l=>localStorage.setItem('careaxis.lang',l),lang);
 const page=await ctx.newPage(),back=page.locator('.back-btn'),n=lang+' ';
 const check=async(name,label)=>{await back.waitFor();const s=await back.evaluate(b=>({label:b.getAttribute('aria-label'),tip:b.dataset.tip,text:b.innerText.trim(),w:b.offsetWidth,h:b.offsetHeight,flip:getComputedStyle(b.querySelector('svg')).transform,fits:document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.role-option')].every(o=>{const a=o.getBoundingClientRect(),b=o.parentElement.getBoundingClientRect();return a.left>=b.left&&a.right<=b.right;})}));
  ok(n+name,s.label&&s.label===s.tip&&!s.text&&s.w===40&&s.h===40&&s.fits&&(lang==='ur'?s.flip==='matrix(-1, 0, 0, 1, 0, 0)':s.label===label&&s.flip==='none'),s);
  await back.hover();if(shots)await page.screenshot({path:`${shots}/${lang}-${name.replace(/\W+/g,'-')}.png`});};
 await page.goto(BASE+'/#signin');await check('sign in','Back to home');await back.click();await page.locator('.lp-header-row,.lp-brand').first().waitFor();ok(n+'sign in goes home',true);
 await page.goto(BASE+'/#superadmin');await check('super admin','Back to home');await back.press('Enter');await page.locator('.lp-brand').first().waitFor();ok(n+'super admin goes home',true);
 await page.goto(BASE+'/#signup');await check('step 1','Back to sign in');
 const f=page.locator('form input');for(const [i,v] of ['Sample Clinic','Sample Owner','back@example.test','03000000097','Synthetic-pass-123','Synthetic-pass-123'].entries())await f.nth(i).fill(v);
 const next=page.locator('.form-actions .primary');await next.click();await page.locator('.logo-picker').waitFor();await check('step 2','Back');
 await next.click();await page.locator('.logo-picker').waitFor({state:'detached'});await check('step 3','Back');
 await back.click();await page.locator('.logo-picker').waitFor();await back.click();ok(n+'details are kept',await f.nth(0).inputValue()==='Sample Clinic');
 await back.click();await page.locator('input[type=password]').first().waitFor();ok(n+'step 1 goes to sign in',await page.locator('input[type=password]').count()===1);await ctx.close();
}
await browser.close();stopServer();console.log(`${count-failed.length} of ${count} passed`);for(const f of failed)console.log('FAIL',f);process.exit(failed.length?1:0);
