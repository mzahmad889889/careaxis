// The desktop app download in the header and the left panel. Usage: node e2e/desktop.mjs [screenshot folder]
import {mkdirSync} from 'node:fs';
import {chromium,cookieFor} from './browser.mjs';
import {seed,BASE,OWNER,Client,startServer,stopServer} from './fixtures.mjs';
const shots=process.argv[2];process.on('unhandledRejection',e=>{console.log('FAIL',e.message);process.exit(1);});if(shots)mkdirSync(shots,{recursive:true});
await startServer();await seed();
const c=new Client();await c.call('login',OWNER);
const browser=await chromium.launch(),failed=[];let count=0;const ok=(name,v,seen='')=>{count++;if(!v)failed.push(name+' '+JSON.stringify(seen));};
const open=async(width,{lang='en',theme='dark',agent}={})=>{
 const x=await browser.newContext({viewport:{width,height:800},reducedMotion:'reduce',colorScheme:theme,...(agent?{userAgent:agent}:{})});x.setDefaultTimeout(9000);await x.addCookies(cookieFor(c,BASE));
 // Never really download: answer the GitHub address with a small synthetic file.
 await x.route('https://github.com/**',r=>r.fulfill({status:200,headers:{'Content-Disposition':'attachment; filename="test.bin"'},body:'x'}));
 const p=await x.newPage();await p.goto(BASE+'/#overview');await p.locator('.topbar').waitFor();if(lang==='ur'){await p.locator('.topbar button',{hasText:'اردو'}).click();await p.locator('html[dir=rtl]').waitFor();}
 await p.waitForLoadState('networkidle');return p;
};
const head='.topbar .get-app',side='.sidebar-app button';
for(const [w,lang,theme] of [[1822,'en','dark'],[1440,'ur','dark'],[1280,'en','light'],[1000,'ur','light'],[390,'en','dark']]){
 const p=await open(w,{lang,theme}),id=`${w} ${lang}`;
 ok(id+' header',(await p.locator(head).isVisible())===(w>900));ok(id+' header text',(await p.locator(head+' span').isVisible())===(w>1360));
 const m=await p.evaluate(()=>({over:document.documentElement.scrollWidth-innerWidth,bar:document.querySelector('.topbar').offsetHeight}));ok(id+' fits on one line',m.over<=0&&(w<=900||m.bar<=57),m);
 if(w<=900)await p.locator('.menu-toggle').click();
 ok(id+' left panel',await p.locator(side).isVisible());if(shots)await p.screenshot({path:`${shots}/${w}-${lang}.png`});
 await p.locator(side).click();const d=p.locator('dialog[open]');await d.waitFor();
 ok(id+' both files',(await d.locator('a').evaluateAll(a=>a.map(x=>x.href.split('/').pop()))).join()==='CareAxis-Setup.exe,CareAxis.dmg');
 if(lang==='ur')ok(id+' translated',!/Download|desktop app/i.test(await d.innerText()),await d.innerText());
 if(shots)await p.screenshot({path:`${shots}/${w}-${lang}-open.png`});
 await p.keyboard.press('Escape');await d.waitFor({state:'detached'});ok(id+' Escape closes it',true);
 if(w>900){await p.locator(head).click();await d.waitFor();await d.getByRole('button',{name:/Close dialog|بند/}).first().click();await d.waitFor({state:'detached'});ok(id+' focus returns to the button',await p.evaluate(()=>document.activeElement.classList.contains('get-app')));}
 await p.context().close();
}
// An unfinished form survives a download, without a "Leave site?" question.
const p=await open(1440);let asked=0;p.on('dialog',d=>{asked++;d.dismiss();});
await p.goto(BASE+'/#patients/new');const name=p.locator('main form input:not([type=hidden]):not([readonly])').first();await name.fill('Synthetic Person');
await p.locator(head).click();const files=[];p.on('download',d=>files.push(d.url()));p.context().on('page',t=>t.on('download',d=>files.push(d.url())));
await p.locator('dialog[open] a').first().click();for(let i=0;i<50&&!files.length;i++)await p.waitForTimeout(100);
ok('download starts',files.length===1&&files[0].endsWith('CareAxis-Setup.exe'),files);await p.keyboard.press('Escape');ok('form keeps its text and nothing is asked',!asked&&(await name.inputValue())==='Synthetic Person',asked);
const inside=await open(1440,{agent:'Mozilla/5.0 (Windows NT 10.0) Chrome/140 Electron/45.8.2'});ok('hidden inside the desktop app',await inside.locator(head+','+side).count()===0);
await browser.close();stopServer();for(const f of failed)console.log('FAIL',f);console.log(`${count-failed.length}/${count} passed`);process.exit(failed.length?1:0);
