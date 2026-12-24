// Keeps the desktop app up to date from the public GitHub release. Windows downloads the new version by itself, checks
// it against the published checksum, and installs it when CareAxis closes. A Mac only installs updates by itself for
// apps signed with a paid Apple certificate, so there CareAxis says that a new version exists and offers the download.
const {app,dialog,net,shell}=require('electron');
const REPO='mzahmad889889/careaxis',DOWNLOAD=`https://github.com/${REPO}/releases/latest/download/CareAxis.dmg`;
// Only a development run may read the version from somewhere else.
const TEST=(!app.isPackaged&&process.env.CAREAXIS_LATEST)||'',LATEST=TEST||`https://api.github.com/repos/${REPO}/releases/latest`;
const FIRST=15_000,EVERY=4*3600_000;

const numbers=v=>/^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number);
/** True when version a is later than b. Anything that is not a plain x.y.z version counts as "no". */
function newer(a,b){const x=numbers(a),y=numbers(b);if(!x||!y)return false;for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false;}

let getWindow=()=>null,ready='',restarting=false,told='',busy=null,updater=null;
const say=(message,detail)=>{const w=getWindow(),o={type:'info',title:'CareAxis',message,detail,noLink:true};return w?dialog.showMessageBox(w,o):dialog.showMessageBox(o);};
// "Later" is the default, so an Enter from typing or a barcode scanner never restarts the app.
async function offer(message,detail,action){
 const w=getWindow();if(!w)return false;
 return (await dialog.showMessageBox(w,{type:'info',title:'CareAxis',message,detail,buttons:[action,'Later'],defaultId:1,cancelId:1,noLink:true})).response===0;
}

async function latestVersion(){
 const r=await net.fetch(LATEST,{headers:{Accept:'application/vnd.github+json'},credentials:'omit',signal:AbortSignal.timeout(20_000)});
 if(!r.ok)throw new Error('Update check failed: '+r.status);
 return String((await r.json()).tag_name||'').replace(/^desktop-v/,'');
}

/** Tells the user once per version; asks again when they choose "Check for updates". */
async function tell(version,asked){
 if(told===version&&!asked)return;told=version;
 if(updater){if(await offer(`CareAxis ${version} is ready.`,'It installs when you close CareAxis, or you can restart now.','Restart now'))restart();}
 else if(await offer(`CareAxis ${version} is available.`,'Download it, open the file and drag CareAxis to Applications to replace this version.','Download'))shell.openExternal(DOWNLOAD);
}
// The window closes first, so "You have unsaved entries" can still stop the restart. The installer starts only after that.
function restart(){const w=getWindow();restarting=true;if(w)w.close();else windowClosed();}
function windowClosed(){if(restarting&&updater&&ready){restarting=false;updater.quitAndInstall(true,true);}}
const stay=()=>{restarting=false;};

async function look(){
 if(updater){
  if(ready)return ready;
  const found=await updater.checkForUpdates();if(!found?.isUpdateAvailable)return '';
  await found.downloadPromise;return ready=found.updateInfo.version;
 }
 const version=await latestVersion();return newer(version,app.getVersion())?version:'';
}
/** asked: the user chose "Check for updates", so "nothing new" and problems are shown too. */
async function check(asked=false){
 if(!app.isPackaged&&!TEST)return asked&&say('Updates work only in the installed app.');
 try{
  const version=await (busy??=look().finally(()=>{busy=null;}));
  if(version)await tell(version,asked);else if(asked)await say('You have the latest version.',`Version ${app.getVersion()}`);
 }catch(e){console.error('Update check:',e.message);if(asked)await say('CareAxis could not check for updates.','Check your internet connection and try again.');}
}

function start(windowOf){
 getWindow=windowOf;
 if(app.isPackaged&&process.platform==='win32'){
  updater=require('electron-updater').autoUpdater;
  updater.autoDownload=true;updater.autoInstallOnAppQuit=true;updater.allowDowngrade=false;updater.disableDifferentialDownload=true;updater.disableWebInstaller=true;updater.logger=null;
  updater.on('error',()=>{});
 }
 if(!app.isPackaged&&!TEST)return;
 setTimeout(check,TEST?2500:FIRST);setInterval(check,EVERY).unref?.();
}
module.exports={start,check,stay,windowClosed,newer};
