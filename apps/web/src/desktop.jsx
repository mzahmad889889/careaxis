import React from 'react';
import {Icon} from './ui.jsx';
import {t} from './i18n.js';

// The installers are files of the latest GitHub release, built by .github/workflows/desktop.yml.
const RELEASE='https://github.com/mzahmad889889/careaxis/releases/latest/download/';
const FILES=[['win','Download for Windows','CareAxis-Setup.exe'],['mac','Download for Mac','CareAxis.dmg']];
const agent=typeof navigator==='undefined'?'':navigator.userAgent;
/** True inside the desktop app, where offering the download makes no sense. */
export const inDesktopApp=/\bElectron\//.test(agent);
const mine=/Windows/.test(agent)?'win':/Macintosh/.test(agent)?'mac':'';

export function DesktopDownloads({large}){
 return <div className="desktop-downloads">
  <div className="desktop-buttons">{FILES.map(([id,label,file])=><a key={id} className={(id===mine?'primary':'secondary')+(large?' lp-cta':'')} href={RELEASE+file}><Icon name="download" size={18}/>{t(label)}</a>)}</div>
  <details><summary>{t('Opening it for the first time')}</summary>
   <ul>
    <li>{t('Windows: if a blue box appears, choose “More info”, then “Run anyway”.')}</li>
    <li>{t('Mac: drag CareAxis to Applications and open it. If it is blocked, go to System Settings, Privacy & Security, and choose “Open Anyway”.')}</li>
    <li>{t('Do this only for the file you downloaded from this page.')}</li>
   </ul></details>
 </div>;
}
