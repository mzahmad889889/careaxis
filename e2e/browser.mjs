// Playwright is not a project dependency. Point PLAYWRIGHT_DIR at any folder whose node_modules has it.
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import path from 'node:path';
const dirs=[process.env.PLAYWRIGHT_DIR,process.cwd()].filter(Boolean);
let pw=null;for(const d of dirs){try{pw=createRequire(path.join(path.resolve(d),'x.js'))('playwright');break;}catch{/* next */}}
if(!pw)throw new Error('Playwright not found. Set PLAYWRIGHT_DIR to a folder that has it installed.');
export const {chromium,firefox,webkit}=pw;
export const cookieFor=(client,base)=>Object.entries(client.cookies).map(([name,value])=>({name,value,url:base+(name==='careaxis_sa'?'/api/superadmin':'')}));
