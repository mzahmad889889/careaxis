// Runs the desktop window against a small local server; it never contacts the live site. Usage: npm test
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import {mkdtempSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {_electron} from 'playwright-core';
const dir=path.dirname(path.dirname(fileURLToPath(import.meta.url))),electron=createRequire(import.meta.url)('electron');
const results=[],check=(name,ok,note='')=>{results.push(ok);console.log((ok?'ok   ':'FAIL ')+name+(ok?'':' '+note));};
let status=200,release='';
const server=http.createServer((q,r)=>{
 if(q.url==='/latest'){r.writeHead(release?200:500,{'Content-Type':'application/json'});return r.end(JSON.stringify({tag_name:release}));}
 if(q.url==='/leave'){r.writeHead(302,{Location:'https://example.com/redirected'});return r.end();}
 r.writeHead(status,{'Content-Type':'text/html','Set-Cookie':'careaxis=test; HttpOnly; SameSite=Strict; Path=/'});
 r.end('<title>CareAxis test page</title><h1>Test page</h1><a id="out" href="https://example.com/a">out</a><a id="redirect" href="/leave">r</a><a id="tab" target="_blank" href="https://example.com/tab">tab</a><a id="file" target="_blank" href="file:///C:/Windows/win.ini">file</a>');
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const port=server.address().port,base='http://127.0.0.1:'+port,profile=mkdtempSync(path.join(os.tmpdir(),'careaxis-desktop-'));
const start=(more={})=>_electron.launch({executablePath:electron,args:[dir,'--user-data-dir='+profile],env:{...process.env,CAREAXIS_URL:base,...more}});
let app=await start(),page=await app.firstWindow();
await page.waitForSelector('h1');
check('opens on the sign-in page',page.url()===base+'/#signin',page.url());
check('page has no access to the computer',await page.evaluate(()=>typeof require==='undefined'&&typeof process==='undefined'&&typeof module==='undefined'));
const prefs=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
check('sandbox and isolation are on',prefs.sandbox===true&&prefs.contextIsolation===true&&prefs.nodeIntegration===false&&prefs.webSecurity!==false,JSON.stringify(prefs));
await app.evaluate(({shell,dialog})=>{globalThis.opened=[];globalThis.asked=[];globalThis.answer=0;shell.openExternal=u=>{globalThis.opened.push(u);return Promise.resolve();};dialog.showMessageBoxSync=(_w,o)=>{globalThis.asked.push(o.message);return globalThis.answer;};});
for(const id of ['out','tab','redirect','file']){await page.evaluate(i=>document.getElementById(i).click(),id);await page.waitForTimeout(400);}
const opened=await app.evaluate(()=>globalThis.opened);
check('outside links open in the normal browser',['a','tab','redirected'].every(x=>opened.includes('https://example.com/'+x)),opened.join());
check('file links are refused',!opened.some(u=>u.startsWith('file:')),opened.join());
check('the window stays on CareAxis',page.url().startsWith(base)&&app.windows().length===1,page.url());
const media=await page.evaluate(()=>navigator.mediaDevices?.getUserMedia({audio:true}).then(()=>'allowed',e=>e.name));
check('microphone is refused',media!=='allowed',media);
check('location is refused',await page.evaluate(()=>new Promise(ok=>navigator.geolocation.getCurrentPosition(()=>ok(false),()=>ok(true),{timeout:3000}))));
check('copying text works',await page.evaluate(()=>navigator.clipboard.writeText('x').then(()=>true,()=>false)));
check('menu has Edit, View and Help',await app.evaluate(({Menu})=>['editmenu','help'].every(r=>Menu.getApplicationMenu().items.some(i=>i.role?.toLowerCase()===r))));
// Unsaved entries: "Stay" keeps the window, "Leave" closes it.
await page.evaluate(()=>{addEventListener('beforeunload',e=>e.preventDefault());});await page.click('h1');
await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());await page.waitForTimeout(500);
check('asks before unsaved entries are lost, and Stay keeps the window',(await app.evaluate(()=>globalThis.asked.length))===1&&!page.isClosed());
// The server being updated, then back.
await app.evaluate(()=>{globalThis.answer=1;});status=503;
await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].reload()).catch(()=>{});
await page.waitForSelector('#again',{timeout:8000});check('server error shows the "could not be reached" page',true);
status=200;await page.evaluate(()=>document.getElementById('again').click());await page.waitForFunction(()=>document.title==='CareAxis test page');
check('Try again returns to CareAxis',page.url()===base+'/#signin',page.url());
// A second copy focuses the first one and ends.
const second=await start().then(a=>a.waitForEvent('close',{timeout:8000}).then(()=>'ended'),()=>'ended').catch(()=>'still open');
check('a second copy does not open',second==='ended'&&app.windows().length===1,second);
await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setBounds({x:60,y:60,width:900,height:640}));
await app.close();
// A new version: told once, never pushed; the menu check always answers.
release='desktop-v99.0.0';app=await start({CAREAXIS_LATEST:base+'/latest'});page=await app.firstWindow();
await app.evaluate(({shell,dialog})=>{globalThis.said=[];globalThis.opened=[];globalThis.pick=1;dialog.showMessageBox=(...a)=>{const o=a.at(-1);globalThis.said.push(o);return Promise.resolve({response:globalThis.pick});};shell.openExternal=u=>{globalThis.opened.push(u);return Promise.resolve();};});
const said=()=>app.evaluate(()=>globalThis.said.map(o=>({message:o.message,safe:!o.buttons||o.defaultId===1})));
const ask=async()=>{const n=(await said()).length;await app.evaluate(({Menu})=>{Menu.getApplicationMenu().items.flatMap(i=>i.submenu?.items||[]).find(i=>i.label==='Check for updates').click();});for(let i=0;i<40&&(await said()).length===n;i++)await page.waitForTimeout(100);return (await said()).slice(n).map(s=>s.message).join('|');};
for(let i=0;i<60&&!(await said()).length;i++)await page.waitForTimeout(100);
const first=await said();check('says that a new version exists, with Later as the safe default',first.length===1&&/99\.0\.0/.test(first[0].message)&&first[0].safe,JSON.stringify(first));
check('Later opens nothing',(await app.evaluate(()=>globalThis.opened.length))===0);
await app.evaluate(()=>{globalThis.pick=0;});await ask();check('Download opens the published file',(await app.evaluate(()=>globalThis.opened.join()))==='https://github.com/mzahmad889889/careaxis/releases/latest/download/CareAxis.dmg');
const answers={};for(const v of ['desktop-v0.0.1','desktop-v'+(await app.evaluate(({app})=>app.getVersion())),'desktop-v99.0','latest<b>']){release=v;answers[v]=await ask();}
check('older, same and malformed versions are not offered',Object.values(answers).every(a=>a==='You have the latest version.'),JSON.stringify(answers));
release='';check('a failed check says so',/could not check/.test(await ask()));
await app.close();
// Offline from the start; the window comes back where it was.
await new Promise(ok=>{server.closeAllConnections();server.close(ok);});
app=await start();page=await app.firstWindow();await page.waitForSelector('#again',{timeout:15000});
check('no connection shows the "could not be reached" page',true);
const size=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getNormalBounds());
check('window size is remembered',Math.abs(size.width-900)<4&&Math.abs(size.height-640)<4,JSON.stringify(size));
await app.close();rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const failed=results.filter(x=>!x).length;console.log(`${results.length-failed}/${results.length} passed`);process.exit(failed?1:0);
