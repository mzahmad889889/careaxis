import {describe,expect,it} from 'vitest';
import {encodeBarcode} from './barcode.js';

// Independent Code 128 reference: the symbol patterns for the characters used in sample IDs,
// taken from the Code 128 specification (bar/space widths), not from the encoding library.
const WIDTHS={104:'211214',106:'2331112'};
const CODE_B=' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PATTERNS=['212222','222122','222221','121223','121322','131222','122213','122312','132212','221213','221312','231212','112232','122132','122231','113222','123122','123221','223211','221132','221231','213212','223112','312131','311222','321122','321221','312212','322112','322211','212123','212321','232121','111323','131123','131321','112313','132113','132311','211313','231113','231311','112133','112331','132131','113123','113321','133121','313121','211331','231131','213113','213311','213131','311123','311321','331121','312113','312311','332111','314111','221411','431111','111224','111422','121124','121421','141122','141221','112214','112412','122114','122411','142112','142211','241211','221114','413111','241112','134111','111242','121142','121241','114212','124112','124211','411212','421112','421211','212141','214121','412121','111143','111341','131141','114113','114311','411113','411311','113141','114131','311141','411131'];
const toModules=w=>[...w].map((n,i)=>(i%2?'0':'1').repeat(Number(n))).join('');

function decode(modules){
 const symbols=[];
 for(let i=0;i<modules.length-13;i+=11){
  const chunk=modules.slice(i,i+11),value=[...PATTERNS,WIDTHS[104]].findIndex(p=>toModules(p)===chunk);
  if(value<0)throw new Error('Unknown symbol at module '+i);
  symbols.push(value===PATTERNS.length?104:value);
 }
 if(modules.slice(-13)!==toModules(WIDTHS[106]))throw new Error('Missing stop pattern');
 const [start,...rest]=symbols,check=rest.pop(),data=rest;
 if(start!==104)throw new Error('Expected Code 128 start B');
 const sum=data.reduce((s,v,i)=>s+v*(i+1),start)%103;
 if(sum!==check)throw new Error('Checksum mismatch');
 return data.map(v=>CODE_B[v]).join('');
}

describe('sample barcodes',()=>{
 it('encode sample IDs as valid Code 128 that decodes back to the same text',()=>{
  for(const id of ['SMP-7K3M9Q2XRT','SMP-0000000000','SMP-ZZZZZZZZZZ']){
   const modules=encodeBarcode(id);
   expect(modules).toMatch(/^[01]+$/);
   expect(modules.length).toBe(11*(id.length+2)+13);
   expect(decode(modules)).toBe(id);
  }
 });
 it('detects a corrupted pattern instead of decoding it',()=>{
  const modules=encodeBarcode('SMP-7K3M9Q2XRT');
  const flipped=modules.slice(0,40)+(modules[40]==='1'?'0':'1')+modules.slice(41);
  expect(()=>decode(flipped)).toThrow();
 });
});
