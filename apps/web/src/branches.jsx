import React,{useState} from 'react';
import {IconButton,api,Icon,Dialog,Empty} from './ui.jsx';
import {t} from './i18n.js';
import {ALL,activeBranch,branches,branchOf,isHere} from './branch.js';

/** Branch chooser in the top bar. Someone with one branch sees its name; a clinic with one branch sees nothing. */
export function BranchSwitch({me,onChange}){
 const mine=me.branches.filter(b=>b.mine);
 if(me.branches.length<2)return null;
 if(mine.length<2)return <span className="branch-switch only"><Icon name="boxes" size={16}/><span>{mine[0]?.name}</span></span>;
 return <label className="branch-switch"><Icon name="boxes" size={16}/><span className="sr-only">{t('Branch')}</span>
  <select value={me.branch} onChange={e=>onChange(e.target.value)}>{me.role==='admin'&&<option value={ALL}>{t('All branches')}</option>}{mine.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>;
}

/** Shown instead of a page that adds records while "All branches" is chosen. */
export function ChooseBranch({me,onChange}){
 return <section className="card pad choose-branch"><Icon name="boxes" size={27}/><h2>{t('Choose a branch first')}</h2><p className="muted">{t('New records belong to one branch. "All branches" only shows them together.')}</p>
  <div className="choose-list">{me.branches.filter(b=>b.mine).map(b=><button key={b.id} type="button" className="secondary" onClick={()=>onChange(b.id)}>{b.name}</button>)}</div></section>;
}

/** Name of the record's branch: in "All branches", or when the record is from another branch than the open one. */
export function BranchTag({record}){
 const b=branchOf(record);
 return b&&(activeBranch()===ALL||!isHere(record))?<span className="sub branch-tag">{b.name}</span>:null;
}

/** Branches of a staff account. Administrators work in every branch. */
export function BranchChecks({value,onChange}){
 return <fieldset className="role-picker"><legend>{t('Branches')}</legend>
  <div className="module-checks">{branches().map(b=><label key={b.id} className={'role-option'+(value.includes(b.id)?' chosen':'')}><input type="checkbox" checked={value.includes(b.id)} onChange={e=>onChange(e.target.checked?[...value,b.id]:value.filter(id=>id!==b.id))}/><span><strong>{b.name}</strong>{b.address&&<small>{b.address}</small>}</span></label>)}</div>
  {!value.length&&<p className="field-error" role="alert">{t('Choose at least one branch.')}</p>}
 </fieldset>;
}

function BranchForm({branch,onClose,onSaved}){
 const [f,setF]=useState({name:branch?.name||'',address:branch?.address||'',phone:branch?.phone||''}),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const set=(k,v)=>{setDirty(true);setF(p=>({...p,[k]:v}));};
 const submit=async e=>{e.preventDefault();setBusy(true);setError('');try{const b=branch?await api('branches/'+branch.id,f,'PATCH'):await api('branches',f);await onSaved(branch?t('{name} updated.',{name:b.name}):t('{name} added. Choose it at the top to work in it.',{name:b.name}));}catch(err){setError(err.message);setBusy(false);}};
 return <Dialog title={branch?t('Edit branch'):t('Add branch')} description={t('The name, address and phone are printed on this branch’s slips, bills and lab reports.')} onClose={onClose} dirty={dirty} busy={busy}>
  <form className="form" onSubmit={submit}>
   <label>{t('Branch name')}<input required minLength={2} maxLength={60} value={f.name} onChange={e=>set('name',e.target.value)} autoComplete="off"/></label>
   <label>{t('Address')} <span className="optional">{t('Optional')}</span><input maxLength={200} value={f.address} onChange={e=>set('address',e.target.value)} autoComplete="off"/></label>
   <label>{t('Phone')} <span className="optional">{t('Optional')}</span><input maxLength={60} value={f.phone} onChange={e=>set('phone',e.target.value)} autoComplete="off"/></label>
   {error&&<div className="error" role="alert">{error}</div>}
   <div className="form-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button><button className="primary" disabled={busy||!dirty}>{busy?t('Saving…'):branch?t('Save changes'):t('Add branch')}</button></div>
  </form>
 </Dialog>;
}

/** Settings: the clinic's branches. Shown on plans with branches, and to clinics that already have more than one. */
export function BranchSettings({me,onChanged,notify}){
 const [editing,setEditing]=useState(null);
 return <section className="card pad settings-section" aria-labelledby="branches-head">
  <div className="card-head-inline"><h2 id="branches-head" className="card-title"><Icon name="boxes" size={18}/>{t('Branches')}</h2>{me.canAddBranches&&<button type="button" className="secondary small" onClick={()=>setEditing('new')}><Icon name="plus" size={14}/>{t('Add branch')}</button>}</div>
  <p className="muted">{t('Each branch has its own stock, bills, expenses and staff. Patients, prices, tests and doctors are shared.')}</p>
  {!me.canAddBranches&&<p className="hint">{t('Your plan has no more branches. The ones you have keep working; new ones need the Premium plan.')}</p>}
  <ul className="simple-list branch-list">{me.branches.map(b=><li key={b.id}><span><strong>{b.name}</strong><span className="sub">{[b.address,b.phone].filter(Boolean).join(' · ')||t('No address or phone yet')}</span></span><IconButton icon="edit" label={t('Edit {name}',{name:b.name})} onClick={()=>setEditing(b)}/></li>)}</ul>
  {editing&&<BranchForm branch={editing==='new'?null:editing} onClose={()=>setEditing(null)} onSaved={async msg=>{await onChanged();setEditing(null);notify(msg);}}/>}
 </section>;
}
