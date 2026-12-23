import {expect,it} from 'vitest';
import {nextTab} from './keys.js';
it('moves between tabs with the arrow keys and wraps around',()=>{
 expect([nextTab('ArrowRight',0,3,false),nextTab('ArrowRight',2,3,false),nextTab('ArrowLeft',0,3,false)]).toEqual([1,0,2]);
});
it('mirrors the arrows in right-to-left languages',()=>{
 expect([nextTab('ArrowLeft',0,3,true),nextTab('ArrowRight',0,3,true)]).toEqual([1,2]);
});
it('jumps with Home and End and leaves other keys alone',()=>{
 expect([nextTab('Home',2,3,false),nextTab('End',0,3,true),nextTab('Tab',0,3,false),nextTab('a',0,3,false)]).toEqual([0,2,null,null]);
});
