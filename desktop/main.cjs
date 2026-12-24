// CareAxis desktop: a locked-down window onto the hosted app. It holds no clinic data and no secrets of its own;
// signing in, permissions and records stay on the server, and the page gets no access to the computer.
const {app,BrowserWindow,Menu,dialog,nativeTheme,screen,session,shell}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const updates=require('./update.cjs');

// Only a development run may point at another server; an installed app always opens the live site.
const HOME=new URL((!app.isPackaged&&process.env.CAREAXIS_URL)||'https://careaxis.themz.tech');
const START=HOME.origin+'/#signin';
const inApp=url=>{try{return new URL(url).origin===HOME.origin;}catch{return false;}};
const openOutside=url=>{try{if(['https:','mailto:','tel:'].includes(new URL(url).protocol))shell.openExternal(url);}catch{/* not a link */}};

let win=null;
const stateFile=()=>path.join(app.getPath('userData'),'window.json');
/** Last size and place of the window, if it is still on a connected screen. */
function lastPlace(){
 const fallback={width:1320,height:860};
 try{
  const {x,y,width,height,maximized}=JSON.parse(fs.readFileSync(stateFile(),'utf8'));
  if(![x,y,width,height].every(Number.isFinite))return fallback;
  const seen=screen.getAllDisplays().some(({workArea:a})=>x<a.x+a.width-80&&x+width>a.x+80&&y>=a.y-10&&y<a.y+a.height-80);
  return seen?{x,y,width,height,maximized}:fallback;
 }catch{return fallback;}
}
const savePlace=()=>{try{fs.writeFileSync(stateFile(),JSON.stringify({...win.getNormalBounds(),maximized:win.isMaximized()}));}catch{/* keep the old one */}};
const showOffline=()=>win?.loadFile('offline.html',{query:{to:START}});

function createWindow(){
 const {maximized,...place}=lastPlace();
 win=new BrowserWindow({...place,minWidth:380,minHeight:560,show:false,title:'CareAxis',backgroundColor:nativeTheme.shouldUseDarkColors?'#151515':'#f4f6f8',
  webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false,devTools:!app.isPackaged,spellcheck:false}});
 if(maximized)win.maximize();
 const page=win.webContents;
 win.once('ready-to-show',()=>win.show());
 win.on('close',savePlace);win.on('closed',()=>{win=null;updates.windowClosed();});
 // No internet, or the server is being updated: show a page with "Try again" instead of a blank window.
 page.on('did-fail-load',(_e,code,_text,url,main)=>{if(main&&code!==-3&&inApp(url))showOffline();});
 page.on('did-navigate',(_e,url,status)=>{if(status>=500&&inApp(url))showOffline();});
 // The web page asks before unsaved entries are lost; without this the window would just refuse to close.
 page.on('will-prevent-unload',e=>{
  const answer=dialog.showMessageBoxSync(win,{type:'warning',title:'CareAxis',message:'You have unsaved entries.',detail:'If you leave now, they may be lost.',buttons:['Stay','Leave'],defaultId:0,cancelId:0,noLink:true});
  if(answer===1)e.preventDefault();else updates.stay();
 });
 win.loadURL(START);
}

// The window may only show CareAxis. Any other link opens in the normal browser.
app.on('web-contents-created',(_e,contents)=>{
 const guard=(e,url)=>{if(!inApp(url)){e.preventDefault();openOutside(url);}};
 contents.on('will-navigate',guard);contents.on('will-redirect',guard);
 contents.on('will-attach-webview',e=>e.preventDefault());
 contents.setWindowOpenHandler(({url})=>{openOutside(url);return {action:'deny'};});
});

function menu(){
 const mac=process.platform==='darwin';
 return Menu.buildFromTemplate([
  ...(mac?[{role:'appMenu'}]:[{label:'&File',submenu:[{role:'quit'}]}]),
  {role:'editMenu'},
  {label:'&View',submenu:[{label:'Reload',accelerator:'CmdOrCtrl+R',click:()=>win&&(inApp(win.webContents.getURL())?win.webContents.reload():win.loadURL(START))},{type:'separator'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{type:'separator'},{role:'togglefullscreen'},...(app.isPackaged?[]:[{role:'toggleDevTools'}])]},
  {role:'windowMenu'},
  {role:'help',submenu:[{label:'Open CareAxis in the browser',click:()=>openOutside(HOME.origin)},{label:'Check for updates',click:()=>updates.check(true)},{type:'separator'},{label:'About CareAxis',click:()=>dialog.showMessageBox(win,{type:'info',title:'About CareAxis',message:'CareAxis',detail:`Desktop version ${app.getVersion()}`,noLink:true})}]},
 ]);
}

if(!app.requestSingleInstanceLock())app.quit();
else{
 app.on('second-instance',()=>{if(!win)return createWindow();if(win.isMinimized())win.restore();win.show();win.focus();});
 app.whenReady().then(()=>{
  // The page may copy text (the sign-in set-up code). Camera, microphone, location and the rest are refused.
  const allowed=(permission,url)=>permission==='clipboard-sanitized-write'&&inApp(url);
  session.defaultSession.setPermissionRequestHandler((contents,permission,done)=>done(allowed(permission,contents?.getURL()||'')));
  session.defaultSession.setPermissionCheckHandler((_c,permission,origin)=>allowed(permission,origin));
  Menu.setApplicationMenu(menu());createWindow();updates.start(()=>win);
  app.on('activate',()=>{if(!win)createWindow();});
 });
 app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
}
