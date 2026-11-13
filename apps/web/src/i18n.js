import UR from './ur.js';

// Language and colour theme, remembered per browser.
// t() takes the English text and returns it in the current language; English is the fallback for any
// text without a translation. Patient, medicine and test names are data and are never translated.
const read=(key,allowed,fallback)=>{try{const v=localStorage.getItem(key);return allowed.includes(v)?v:fallback;}catch{return fallback;}};
const write=(key,value)=>{try{localStorage.setItem(key,value);}catch{/* storage unavailable */}};

let lang=read('careaxis.lang',['en','ur'],'en');
export const getLang=()=>lang;
export function applyLang(next){
 lang=next==='ur'?'ur':'en';write('careaxis.lang',lang);
 if(typeof document!=='undefined'){document.documentElement.lang=lang;document.documentElement.dir=lang==='ur'?'rtl':'ltr';}
}
export function t(text,params){
 const template=lang==='ur'&&Object.prototype.hasOwnProperty.call(UR,text)?UR[text]:text;
 return params?template.replace(/\{(\w+)\}/g,(m,k)=>params[k]??m):template;
}
/** Count-aware text: plural(n,'{n} test','{n} tests'). */
export const plural=(n,one,many,params={})=>t(n===1?one:many,{n,...params});

let theme=read('careaxis.theme',['system','light','dark'],'system');
export const getTheme=()=>theme;
export function applyTheme(next){
 theme=['light','dark'].includes(next)?next:'system';write('careaxis.theme',theme);
 if(typeof document==='undefined')return;
 if(theme==='system')delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=theme;
}
applyLang(lang);applyTheme(theme);
