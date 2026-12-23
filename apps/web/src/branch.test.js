import {beforeEach,expect,it} from 'vitest';
import {branchOf,isHere,printBranch,setBranches} from './branch.js';
import {checkoutHtml,receiptHtml,slipHtml} from './receipt.js';
import {reportSlipHtml} from './labReport.js';

const LIST=[{id:'main',name:'Main branch',address:'',phone:''},{id:'b',name:'City <b>',address:'Sample "Road" 1',phone:'0300'}];
beforeEach(()=>setBranches([],'main'));
it('says nothing about branches while a clinic has one',()=>{
 setBranches(LIST.slice(0,1),'main');
 expect([branchOf({}),printBranch(),isHere({})]).toEqual([null,null,true]);
});
it('knows the branch of a record and whether it belongs to the open one',()=>{
 setBranches(LIST,'b');
 expect([branchOf({}).id,branchOf({branchId:'b'}).id,branchOf({branchId:'gone'})]).toEqual(['main','b',null]);
 expect([isHere({}),isHere({branchId:'b'}),printBranch().id]).toEqual([false,true,'b']);
 setBranches(LIST,'all');expect([isHere({}),isHere({branchId:'b'})]).toEqual([true,true]);
});
it('prints the name, address and phone of the branch, escaped, and nothing extra without one',()=>{
 const sale={number:'RX-1',createdAt:'2026-01-01T00:00:00Z',items:[],total:0},order={number:'L-1',createdAt:'2026-01-01T00:00:00Z',status:'Verified',tests:[],results:[]};
 const make={receipt:branch=>receiptHtml({organization:'Example',branch,sale}),slip:branch=>slipHtml({organization:'Example',branch,title:'Slip',number:'1',createdAt:sale.createdAt,patient:{},lines:[],total:0}),
  checkout:branch=>checkoutHtml({organization:'Example',branch,checkout:{number:'RC-1',createdAt:sale.createdAt,bills:[],total:0,received:0}}),lab:branch=>reportSlipHtml({order,organization:'Example',branch})};
 for(const [name,html] of Object.entries(make)){
  expect([name,html(LIST[1]).includes('City &lt;b&gt;<br>Sample &quot;Road&quot; 1<br>0300')]).toEqual([name,true]);
  expect(html(LIST[1])).not.toContain('City <b>');
  expect(html(null)).toBe(html(undefined));expect(html(null)).toContain('<h1>Example</h1>\n');
 }
});
