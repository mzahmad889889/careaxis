import {describe,expect,it} from 'vitest';
import {headingOf,limitsFor,numberOf,reportPages,reportA4Html,reportSlipHtml} from './labReport.js';

// Fictional order and patient used only for tests.
describe('report reference limits',()=>{
 it('reads ranges, one-sided limits and limits by sex from the reference text',()=>{
  expect(limitsFor('15 - 45')).toEqual({low:15,high:45});
  expect(limitsFor('Less than 200')).toEqual({low:null,high:200});
  expect(limitsFor('Up to 40')).toEqual({low:null,high:40});
  expect(limitsFor('M: > 40 | F: > 50','Female')).toEqual({low:50,high:null});
  expect(limitsFor('M: 0.7 - 1.3 | F: 0.6 - 1.1','Male')).toEqual({low:0.7,high:1.3});
  expect(limitsFor('M: 0.7 - 1.3 | F: 0.6 - 1.1','Other')).toEqual({low:null,high:null});
  for(const x of ['Negative','Nil','FBS: 70 - 100\nRBS: Up to 140','45 - 15','',undefined])expect(limitsFor(x,'Male')).toEqual({low:null,high:null});
 });
 it('reads typed results as numbers only when they are numbers',()=>{
  expect([numberOf('1,200'),numberOf('.5'),numberOf('-2'),numberOf(' 6.04 ')]).toEqual([1200,0.5,-2,6.04]);
  for(const x of ['Negative','<0.1','2-4','1,20'])expect(numberOf(x)).toBeNull();
 });
});

describe('printed reports',()=>{
 const order={number:'LAB-EXAMPLE',patientName:'Example <Patient>',createdAt:'2026-11-25T04:24:00Z',verifiedAt:'2026-11-25T06:00:00Z',reportNotes:'Example note',
  packages:[{id:'rft',name:'RFT (Renal Function Test)'}],
  tests:[{id:'urea',name:'Urea',packageId:'rft'},{id:'creatinine',name:'Creatinine',packageId:'rft'},{id:'hdl',name:'HDL',template:{title:'HDL Cholesterol'}}],
  results:[{testId:'urea',section:'RENAL FUNCTION TEST',parameter:'Urea',value:50,unit:'mg/dL',reference:'15 - 45',flag:'High'},{testId:'creatinine',section:'RENAL FUNCTION TEST',parameter:'Creatinine',value:1,unit:'mg/dL',reference:'M: 0.7 - 1.3 | F: 0.6 - 1.1',flag:'Within range'},{testId:'hdl',section:'LIPID PROFILE',parameter:'HDL',value:45,unit:'mg/dL',reference:'M: > 40 | F: > 50',flag:'Within range'}]};
 it('prints a package as one page and each single test on its own page, titled from the template',()=>{
  expect(reportPages(order).map(p=>[p.title,p.results.length])).toEqual([['RFT (Renal Function Test)',2],['HDL Cholesterol',1]]);
 });
 it('fills the patient details, escapes every value and marks results outside the reference',()=>{
  const html=reportA4Html({order,patient:{mrn:'MR-1',sex:'Male',ageText:'30 years'},doctorName:'Dr Example',organization:'Example Lab',settings:{address:'Example Road',phone:'0300',email:'lab@example.test',collectedAt:'',signatures:[{title:'Medical Lab Technician',lines:'DMLT'}]}});
  expect(html).toContain('Example &lt;Patient&gt;');expect(html).not.toContain('<Patient>');
  expect(html).toContain('30 years / Male');expect(html).toContain('MR-1');expect(html).toContain('Dr Example');
  expect(html).toContain('50 ↑');expect(html).toContain('Medical Lab Technician');expect(html).toContain('Example note');
  expect(html.match(/class="page"/g)).toHaveLength(2);
  const slip=reportSlipHtml({order,patient:{mrn:'MR-1',sex:'Male',ageText:'30 years'},organization:'Example Lab',sampleIds:['SMP-EXAMPLE']});
  expect(slip).toContain('size:80mm');expect(slip).toContain('SMP-EXAMPLE');expect(slip).toContain('Ref. Range');
 });
 it('follows the report form: profile title and section, heading, notes line and the awaiting-verification mark',()=>{
  const p={...order,reportNotes:'',packages:[{id:'rft',name:'RFT',reportTitle:'Renal Function Tests (RFTs)',reportSection:'RENAL FUNCTION TESTS (RFTs)'}]};
  expect(reportPages(p)[0].title).toBe('Renal Function Tests (RFTs)');
  expect(new Set(reportPages(p)[0].results.map(r=>r.section))).toEqual(new Set(['RENAL FUNCTION TESTS (RFTs)']));
  expect(headingOf('','Example Care Clinic')).toEqual(['Example Care ','LABORATORY']);
  expect(headingOf('My Own Centre','Example')).toEqual(['My Own Centre','']);
  for(const make of [reportA4Html,reportSlipHtml]){
   expect(make({order:{...p,status:'Review'},organization:'Example'})).toContain('AWAITING VERIFICATION');
   expect(make({order:{...p,status:'Verified'},organization:'Example'})).not.toContain('AWAITING VERIFICATION');
  }
  expect(reportA4Html({order:p,organization:'<b>x</b>',settings:{heading:'<i>y</i> LABORATORY'}})).not.toMatch(/<b>x|<i>y/);
  expect(reportA4Html({order:p,organization:'Example'})).toContain('Notes:</b>____');
 });
});
