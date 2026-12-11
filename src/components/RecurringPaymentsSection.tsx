import {useState} from 'react';
import {Pencil,Plus,Trash2} from 'lucide-react';
import type {CustomOptions,OptionGroup} from '../services/custom-options';
import type {Tx} from '../types';
import {CreatableCombo} from './CreatableCombo';

export type RecurringItem={id:string;name:string;amount:number;day:number;category:string;account:string;active:boolean;type?:Tx['type'];person?:string;payment?:string;merchant?:string;notes?:string;splitPerson?:string;splitGroupId?:string;paidMonth?:string;paidTransactionId?:string;writeOffMonth?:string;writeOffTransactionId?:string};
type GroupOption={id:string;label:string};
type Props={recurring:RecurringItem[];people:string[];categories:string[];payments:string[];accounts:string[];groups?:GroupOption[];customOptions:CustomOptions;money?:(amount:number)=>string;onCreateOption:(group:OptionGroup,value:string)=>Promise<boolean>;onDeleteOption:(group:OptionGroup,value:string)=>Promise<boolean>;onSave:(items:RecurringItem[])=>Promise<void>;onPaidToggle:(item:RecurringItem,paid:boolean)=>Promise<void>;onWriteOffToggle?:(item:RecurringItem,writeOff:boolean)=>Promise<void>};
const monthNow=()=>{const now=new Date();return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`};
const types:Tx['type'][]=['expense','income','transfer','refund'];

export function RecurringPaymentsSection({recurring,people,categories,payments,accounts,groups=[],customOptions,money=(amount)=>amount.toFixed(2),onCreateOption,onDeleteOption,onSave,onPaidToggle,onWriteOffToggle}:Props){
  const [editing,setEditing]=useState(''),[name,setName]=useState(''),[amount,setAmount]=useState(''),[day,setDay]=useState('1'),[type,setType]=useState<Tx['type']>('expense'),[person,setPerson]=useState('Me'),[category,setCategory]=useState(categories.includes('Bills')?'Bills':(categories[0]||'Bills')),[payment,setPayment]=useState(payments[0]||'Cash'),[merchant,setMerchant]=useState(''),[account,setAccount]=useState(''),[notes,setNotes]=useState(''),[splitPerson,setSplitPerson]=useState(''),[splitGroupId,setSplitGroupId]=useState(''),[error,setError]=useState('');
  const month=monthNow();
  const merchantOptions=[...new Set([...(customOptions.merchant||[]),name].filter(Boolean))];
  function reset(){setEditing('');setName('');setAmount('');setDay('1');setType('expense');setPerson('Me');setCategory(categories.includes('Bills')?'Bills':(categories[0]||'Bills'));setPayment(payments[0]||'Cash');setMerchant('');setAccount('');setNotes('');setSplitPerson('');setSplitGroupId('');setError('')}
  function edit(item:RecurringItem){setEditing(item.id);setName(item.name);setAmount(String(item.amount));setDay(String(item.day));setType(item.type||'expense');setPerson(item.person||'Me');setCategory(item.category||'Bills');setPayment(item.payment||'Cash');setMerchant(item.merchant||'');setAccount(item.account||'');setNotes(item.notes||'');setSplitPerson(item.splitPerson||'');setSplitGroupId(item.splitGroupId||'');setError('')}
  async function submit(){
    if(!name.trim()||!Number.isFinite(Number(amount))||Number(amount)<=0){setError('Enter a name and a positive amount.');return}
    if(type==='refund'&&(!splitPerson||(groups.length>0&&!splitGroupId))){setError('Refund schedules must include a person and split group.');return}
    const id=editing||crypto.randomUUID(),old=recurring.find(item=>item.id===editing);
    const item:RecurringItem={
      ...old,
      id,
      name:name.trim(),
      amount:Number(amount),
      day:Math.min(31,Math.max(1,Number(day)||1)),
      category,
      type,
      person,
      payment,
      merchant:merchant.trim()||name.trim(),
      account:account.trim()||'Manual entry',
      notes:notes.trim(),
      splitPerson:type==='refund'?splitPerson:undefined,
      splitGroupId:type==='refund'||(type==='expense'&&person!=='Me')?(splitGroupId||undefined):undefined,
      active:true,
    };
    await onSave(editing?recurring.map(row=>row.id===editing?item:row):[...recurring,item]);
    reset();
  }
  return <section className="panel planning-panel"><h2>Recurring payments</h2><p>Save expected bills or income with the same person, type, category, payment method, merchant, account, split mapping, and comment mapping as a normal transaction. Checking Paid adds a transaction dated today; unchecking removes it.</p>
    <div className="planning-form recurring-form">
      <label>Name<input aria-label="Recurring name" value={name} onChange={e=>setName(e.target.value)} placeholder="Internet bill"/></label>
      <label>Amount<input aria-label="Recurring amount" type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="1200"/></label>
      <label>Day of month<input aria-label="Recurring day of month" type="number" min="1" max="31" value={day} onChange={e=>setDay(e.target.value)}/></label>
      <label>Type<select aria-label="Recurring type" value={type} onChange={e=>{const next=e.target.value as Tx['type'];setType(next);if(next!=='refund')setSplitPerson('');if(next!=='refund'&&next!=='expense')setSplitGroupId('')}}>{types.map(value=><option key={value} value={value}>{value==='expense'?'Expenses':value[0].toUpperCase()+value.slice(1)}</option>)}</select></label>
      <label>Person<CreatableCombo value={person} options={people} customValues={customOptions.person||[]} onDeleteOption={value=>onDeleteOption('person',value)} onChange={value=>{setPerson(value);if(type==='expense'&&value==='Me')setSplitGroupId('')}} onCreate={value=>onCreateOption('person',value)} ariaLabel="Recurring person"/></label>
      <label>Category<CreatableCombo value={category} options={categories} customValues={customOptions.category||[]} onDeleteOption={value=>onDeleteOption('category',value)} onChange={setCategory} onCreate={value=>onCreateOption('category',value)} ariaLabel="Recurring category"/></label>
      <label>Payment method<CreatableCombo value={payment} options={payments} customValues={customOptions.payment||[]} onDeleteOption={value=>onDeleteOption('payment',value)} onChange={setPayment} onCreate={value=>onCreateOption('payment',value)} ariaLabel="Recurring payment method"/></label>
      <label>Merchant<CreatableCombo value={merchant} options={merchantOptions} customValues={customOptions.merchant||[]} onDeleteOption={value=>onDeleteOption('merchant',value)} onChange={setMerchant} onCreate={value=>onCreateOption('merchant',value)} ariaLabel="Recurring merchant" allowEmpty emptyLabel="Select merchant…"/></label>
      <label>Account / card<CreatableCombo value={account} options={accounts} customValues={customOptions.account||[]} onDeleteOption={value=>onDeleteOption('account',value)} onChange={setAccount} onCreate={value=>onCreateOption('account',value)} ariaLabel="Recurring account" allowEmpty emptyLabel="Select account…"/></label>
      <label>Comments<input aria-label="Recurring comments" value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Optional"/></label>
      {type==='refund'&&<label>Refund from / To<CreatableCombo value={splitPerson} options={people} customValues={customOptions.person||[]} onDeleteOption={value=>onDeleteOption('person',value)} onChange={setSplitPerson} onCreate={value=>onCreateOption('person',value)} ariaLabel="Recurring refund from"/></label>}
      {(type==='refund'||(type==='expense'&&person!=='Me'))&&groups.length>0&&<label>Split group<select aria-label="Recurring split group" value={splitGroupId} onChange={e=>setSplitGroupId(e.target.value)}><option value="">Choose group</option>{groups.map(group=><option key={group.id} value={group.id}>{group.label}</option>)}</select></label>}
      <div className="recurring-form-actions"><button className="btn primary" onClick={()=>void submit()}>{editing?<><Pencil size={15}/> Save changes</>:<><Plus size={15}/> Add schedule</>}</button>{editing&&<button className="btn secondary" onClick={reset}>Cancel edit</button>}</div>
    </div>{error&&<p className="split-error">{error}</p>}
    <div className="planning-list">{recurring.filter(item=>item.active).map(item=>{const due=new Date(new Date().getFullYear(),new Date().getMonth(),Math.min(item.day,new Date(new Date().getFullYear(),new Date().getMonth()+1,0).getDate()));const paid=item.paidMonth===month,writtenOff=item.writeOffMonth===month;return <div className="planning-row recurring-row" key={item.id}><span><b>{item.name}</b><small>{item.type||'expense'} · {item.person||'Me'} · {item.merchant||item.name} · {item.category} · {item.payment||'Cash'} · {item.account||'Manual entry'}{item.notes?` · ${item.notes}`:''} · This month: {due.toLocaleDateString('en-IN',{day:'numeric',month:'short'})}</small></span><b>{money(item.amount)}</b><label className="paid-check"><input type="checkbox" aria-label={`Paid ${item.name}`} checked={paid} onChange={e=>void onPaidToggle(item,e.target.checked)}/> Paid</label>{onWriteOffToggle&&<label className="paid-check"><input type="checkbox" aria-label={`Writeoff ${item.name}`} checked={writtenOff} onChange={e=>void onWriteOffToggle(item,e.target.checked)}/> Writeoff</label>}<button className="icon-btn" aria-label={`Edit recurring ${item.name}`} onClick={()=>edit(item)}><Pencil size={15}/></button><button className="icon-btn delete" aria-label={`Delete recurring ${item.name}`} onClick={()=>{if(window.confirm(`Delete recurring schedule “${item.name}”?`))void onSave(recurring.filter(row=>row.id!==item.id))}}><Trash2 size={15}/></button></div>})}</div>{!recurring.some(item=>item.active)&&<p className="empty">No recurring schedules yet.</p>}
  </section>
}
