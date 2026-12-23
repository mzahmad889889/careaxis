import {readFileSync,readdirSync} from 'node:fs';
import {expect,it} from 'vitest';
import UR from './ur.js';

// Every fixed text on screen needs an Urdu version; data such as names is never translated.
it('has an Urdu text for every t() and plural() text',()=>{
 const dir=new URL('./',import.meta.url),missing=new Set(),quoted="'((?:[^'\\\\]|\\\\.)*)'";
 const add=raw=>{const k=raw.replace(/\\(.)/g,'$1');if(!(k in UR))missing.add(k);};
 for(const f of readdirSync(dir))if(/\.jsx?$/.test(f)&&!/\.test\.|^ur\./.test(f)){
  const s=readFileSync(new URL(f,dir),'utf8');
  for(const m of s.matchAll(new RegExp('\\bt\\(\\s*'+quoted+'(?=\\s*[,)])','g')))add(m[1]);
  for(const m of s.matchAll(new RegExp('\\bplural\\([^,]+,\\s*'+quoted+'\\s*,\\s*'+quoted,'g'))){add(m[1]);add(m[2]);}
 }
 expect([...missing]).toEqual([]);
});
it('keeps the placeholders of every translated text',()=>{
 const holes=s=>[...s.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort().join();
 expect(Object.entries(UR).filter(([en,ur])=>holes(ur)!==holes(en)).map(([en])=>en)).toEqual([]);
});
