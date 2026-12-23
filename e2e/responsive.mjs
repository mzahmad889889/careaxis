// Page-level horizontal overflow for every screen at every width. Usage: node e2e/responsive.mjs <out.json> [lang]
import {writeFileSync} from 'node:fs';
import {chromium,cookieFor} from './browser.mjs';
import {seed,SCREENS,WIDTHS,BASE,startServer,stopServer} from './fixtures.mjs';
const SUPER=['Overview','Clinics and subscriptions','All users','Plans and sign-up'];
const out=process.argv[2]||'responsive.json',lang=process.argv[3]||'en';
await startServer();
const data=await seed(),browser=await chromium.launch(),results=[];
const screens=[...SCREENS.map(r=>['app',r]),['app','patients/view/'+data.people[0].id],['app','patients/view/'+data.people[2].id],['app','patients/edit/'+data.people[1].id],...['home','signin','signup'].map(r=>['public',r]),['super-out','superadmin'],...SUPER.map(x=>['super',x])];
const run=async list=>{
 for(const [kind,route] of list){
  const ctx=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
  await ctx.addInitScript(([l,b])=>{localStorage.setItem('careaxis.lang',l);if(b&&!sessionStorage.getItem('careaxis.branch'))sessionStorage.setItem('careaxis.branch',b);},[lang,process.env.E2E_BRANCHES==='all'?'all':'']);
  if(kind==='app')await ctx.addCookies(cookieFor(data.admin,BASE));
  if(kind==='super')await ctx.addCookies(cookieFor(data.superadmin,BASE));
  const page=await ctx.newPage();page.setDefaultTimeout(8000);const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/401/.test(m.text()))errors.push(m.text());});
  await page.goto(BASE+'/#'+(kind==='super'?'superadmin':route));await page.waitForLoadState('networkidle');
  if(kind==='super'){const i=SUPER.indexOf(route);await page.locator('.sa-tabs button').nth(i).click();await page.waitForLoadState('networkidle');}
  const row={kind,route,errors,over:{}};
  for(const w of WIDTHS){await page.setViewportSize({width:w,height:w<700?800:900});await page.waitForTimeout(60);row.over[w]=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth));
   if(w===360&&row.over[w])row.culprits=await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&&!e.closest('.tablewrap,.sidebar')).slice(0,5).map(e=>e.tagName+'.'+String(e.className.baseVal??e.className).slice(0,40)));}
  results.push(row);await ctx.close();
 }
};
const parts=Array.from({length:6},()=>[]);screens.forEach((s,i)=>parts[i%6].push(s));await Promise.all(parts.map(run));
await browser.close();stopServer();writeFileSync(out,JSON.stringify(results,null,1));
const bad=results.filter(r=>Object.values(r.over).some(Boolean));
console.log(`${results.length} screens x ${WIDTHS.length} widths (${lang}); ${bad.length} overflow; ${results.filter(r=>r.errors.length).length} with console errors`);
for(const r of bad)console.log(r.kind,r.route,JSON.stringify(r.over),(r.culprits||[]).join(' '));
for(const r of results)if(r.errors.length)console.log('ERR',r.route,r.errors.slice(0,2));
if(seed.stockError||seed.expenseError)console.log('seed notes:',seed.stockError,seed.expenseError);
