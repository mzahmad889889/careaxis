import {describe,expect,it} from 'vitest';
import {parseCsv,mapCsv} from './PharmacyPage.jsx';

// Fictional medicine rows used only for tests.
describe('medicine CSV import',()=>{
 it('parses quoted fields, escaped quotes, commas, CRLF line endings and a BOM',()=>{
  const text='﻿name,strength,form,price,stock\r\n"Demo, Medicine ""A""",10 mg,Tablet,"1,250.50",40\r\n\r\nDemo B,,Syrup,80,5\n';
  expect(parseCsv(text)).toEqual([
   ['name','strength','form','price','stock'],
   ['Demo, Medicine "A"','10 mg','Tablet','1,250.50','40'],
   ['Demo B','','Syrup','80','5'],
  ]);
 });

 it('maps common header names and converts numbers, leaving validation to the server',()=>{
  const {items,problems}=mapCsv(parseCsv('Medicine Name,Dosage Form,Unit Price,Qty,Reorder Level,Expiry\nDemo A,Tablet,"1,250.50",40,5,2027-06\nDemo B,Syrup,abc,,,'));
  expect(problems).toEqual([]);
  expect(items[0]).toEqual({name:'Demo A',strength:'',form:'Tablet',price:1250.5,sellPrice:undefined,barcode:'',discount:undefined,stock:40,reorderLevel:5,expiry:'2027-06',check:''});
  expect(Number.isNaN(items[1].price)).toBe(true);
  expect(items[1].stock).toBeUndefined();
 });

 it('reports missing required columns or an empty file',()=>{
  expect(mapCsv(parseCsv('name,price\nDemo,1')).problems[0]).toMatch(/Missing columns: form, stock/);
  expect(mapCsv(parseCsv('name,form,price,stock')).problems[0]).toMatch(/at least one medicine/);
 });

 it('reads an optional discount percent and review note',()=>{
  const {items}=mapCsv(parseCsv('name,form,price,disc %,stock,check\nDemo A,Tablet,100,3%,2,Price hard to read\nDemo B,Syrup,50,,1,'));
  expect(items.map(i=>[i.discount,i.check])).toEqual([[3,'Price hard to read'],[undefined,'']]);
 });
});
