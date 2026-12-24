// Accessibility basics, contrast and phone landscape on every screen. Usage: node e2e/quality.mjs <out.json> [screenshot folder]
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium,cookieFor} from './browser.mjs';
import {seed,SCREENS,BASE,startServer,stopServer} from './fixtures.mjs';
const [,,out,shots]=process.argv;await startServer();if(shots)mkdirSync(shots,{recursive:true});
const data=await seed(),browser=await chromium.launch(),rows=[];
const SUPER=[0,1,2,3],pages=[...SCREENS.map(r=>['app',r]),['app','patients/view/'+data.people[0].id],...['home','signin','signup'].map(r=>['public',r]),...SUPER.map(i=>['super',i])];
const inspect=()=>{
 const seen=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';},issues=[];
 const label=e=>(e.getAttribute('aria-label')||(e.getAttribute('aria-labelledby')||'').split(' ').map(i=>document.getElementById(i)?.textContent||'').join('')||[...(e.labels||[])].map(l=>l.textContent).join('')||e.textContent||e.title||'').trim();
 const where=e=>e.tagName.toLowerCase()+'.'+String(e.className.baseVal??e.className).split(' ').slice(0,2).join('.')+' "'+(e.textContent||'').trim().slice(0,28)+'"';
 for(const e of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea'))if(seen(e)&&!label(e))issues.push('unnamed '+where(e));
 const ids={};for(const e of document.querySelectorAll('[id]'))ids[e.id]=(ids[e.id]||0)+1;for(const [k,n] of Object.entries(ids))if(n>1)issues.push('duplicate id '+k);
 for(const e of document.querySelectorAll('[aria-controls],[aria-labelledby],[aria-describedby]'))for(const a of ['aria-controls','aria-labelledby','aria-describedby'])for(const i of (e.getAttribute(a)||'').split(' ').filter(Boolean))if(!document.getElementById(i)&&e.getAttribute('aria-expanded')!=='false')issues.push(a+' points nowhere '+where(e));
 if(document.querySelectorAll('h1').length!==1)issues.push(document.querySelectorAll('h1').length+' h1');
 for(const e of document.querySelectorAll('button,a[href],input,select'))if(seen(e)&&!e.closest('p,li')){const r=(e.type==='file'&&e.closest('label')||e).getBoundingClientRect();if((r.width<24||r.height<24)&&e.type!=='checkbox'&&e.type!=='radio')issues.push(`small target ${Math.round(r.width)}x${Math.round(r.height)} `+where(e));}
 const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true}),rgba=v=>{c.clearRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);const d=c.getImageData(0,0,1,1).data;return [d[0],d[1],d[2],d[3]/255];};
 const over=(t,u)=>[0,1,2].map(i=>t[i]*t[3]+u[i]*(1-t[3])).concat(1),lum=v=>{const f=v.slice(0,3).map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4;});return .2126*f[0]+.7152*f[1]+.0722*f[2];};
 const bg=e=>{const stack=[];for(let x=e;x;x=x.parentElement){const s=getComputedStyle(x);if(s.backgroundImage!=='none')return null;const b=rgba(s.backgroundColor);if(b[3]>0)stack.push(b);if(b[3]===1)break;}return stack.reverse().reduce((u,t)=>over(t,u),[255,255,255,1]);};
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),done=new Set();
 while(walker.nextNode()){const e=walker.currentNode.parentElement;if(!walker.currentNode.nodeValue.trim()||done.has(e)||!seen(e)||e.closest('[aria-hidden=true],svg,:disabled,option,.sr-only'))continue;done.add(e);
  let dim=1;for(let x=e;x;x=x.parentElement)dim*=+getComputedStyle(x).opacity;if(dim<1)continue;
  const s=getComputedStyle(e),b=bg(e);if(!b)continue;const f=over(rgba(s.color),b),[hi,lo]=[lum(f),lum(b)].sort((x,y)=>y-x),ratio=(hi+.05)/(lo+.05),big=parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=18.66&&+s.fontWeight>=700);
  if(ratio<(big?3:4.5)-.01)issues.push(`contrast ${ratio.toFixed(2)} `+where(e));}
 return [...new Set(issues)];
};
const work=pages.flatMap(p=>['light','dark'].map(theme=>[...p,theme]));
await Promise.all(Array.from({length:6},async()=>{while(work.length){
 const [kind,route,theme]=work.shift(),ctx=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce',colorScheme:theme});
 await ctx.addInitScript(()=>localStorage.setItem('careaxis.lang','en'));if(kind==='app')await ctx.addCookies(cookieFor(data.admin,BASE));if(kind==='super')await ctx.addCookies(cookieFor(data.superadmin,BASE));
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push('page error '+e.message));page.on('response',r=>{if(r.status()>=400&&r.status()!==401)errors.push(r.status()+' '+r.url());});
 await page.goto(BASE+'/#'+(kind==='super'?'superadmin':route));await page.waitForLoadState('networkidle');if(kind==='super'){await page.locator('.sa-tabs button').nth(route).click();await page.waitForLoadState('networkidle');}
 await page.waitForTimeout(100);await page.waitForFunction(()=>!document.querySelector('.boot-screen,.skeleton'),null,{timeout:8000}).catch(()=>errors.push('still loading'));
 const issues=[...errors,...await page.evaluate(inspect)];
 if(theme==='light'){await page.setViewportSize({width:740,height:360});await page.waitForTimeout(60);const o=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);if(o>0)issues.push('landscape overflow '+o);}
 if(shots){await page.setViewportSize({width:1280,height:900});await page.screenshot({path:`${shots}/${kind}-${String(route).replace(/\W+/g,'-').slice(0,24)}-${theme}.png`});}
 rows.push({kind,route,theme,issues});await ctx.close();
}}));
await browser.close();stopServer();writeFileSync(out,JSON.stringify(rows,null,1));
const all={};for(const r of rows)for(const i of r.issues)(all[i.replace(/".*"/,'')+' ['+r.theme+']']??=[]).push(r.route+' '+(i.match(/".*"/)||[''])[0]);
console.log(rows.length+' screen/theme pairs, '+rows.filter(r=>r.issues.length).length+' with findings');
for(const [k,v] of Object.entries(all).sort((a,b)=>b[1].length-a[1].length))console.log(v.length,k,'|',v.slice(0,2).join(' ; '));
process.exit(0);
