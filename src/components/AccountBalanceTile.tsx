import {useEffect,useState} from 'react';
import {CreditCard} from 'lucide-react';
import type {Account} from '../types';
import type {CreditBillDue} from '../services/account-balances';
import {MaskedValue} from './MaskedValue';

export function AccountBalanceTile({account,balance,available,spent=0,transactionCount,billDue,isBillPaid=false,onPayBill,mask,reveal,money,onOpen}:{account:Account;balance:number;available?:number;spent?:number;transactionCount:number;billDue?:CreditBillDue|null;isBillPaid?:boolean;onPayBill?:(paid:boolean,amount:number)=>Promise<void>;mask?:{balance?:boolean;available?:boolean;spent?:boolean;all?:boolean};reveal?:{keys:Set<string>;onToggle:(key:string)=>void};money:(amount:number)=>string;onOpen:()=>void}){
  const [localReveal,setLocalReveal]=useState<Set<string>>(()=>new Set());
  const keys=reveal?.keys??localReveal;
  const toggle=(key:string)=>{
    if(reveal){reveal.onToggle(key);return}
    setLocalReveal(cur=>{const next=new Set(cur);if(next.has(key))next.delete(key);else next.add(key);return next});
  };
  const balanceLabel=account.type==='credit'?'Available credit':'Current balance';
  const totalAvailable=available??account.balance;
  const balanceKey=`account:${account.id}:balance`,availableKey=`account:${account.id}:available`,spentKey=`account:${account.id}:spent`;
  const hideBalance=!!(mask?.all||mask?.balance),hideAvailable=!!(mask?.all||mask?.available),hideSpent=!!(mask?.all||mask?.spent);
  const shownBalance=hideBalance&&!keys.has(balanceKey)?'******':money(balance);
  const [billAmount,setBillAmount]=useState(()=>isBillPaid&&account.billPaidAmount!==undefined?String(account.billPaidAmount):String(spent));
  useEffect(()=>{
    if(isBillPaid&&account.billPaidAmount!==undefined)setBillAmount(String(account.billPaidAmount));
    else if(!isBillPaid)setBillAmount(String(spent));
  },[spent,isBillPaid,account.billPaidAmount]);
  const dueSoon=account.type==='credit'&&!!billDue?.isDueSoon;
  const dueText=dueSoon?(billDue.daysLeft===0?'Due today':`${billDue.daysLeft} day${billDue.daysLeft===1?'':'s'} left`):account.type==='credit'&&account.billDueDay?`Bill day ${account.billDueDay}`:'';
  return <article className={`stat-card account-tile-card ${dueSoon?'credit-due-urgent':''}`}>
    <div role="button" tabIndex={0} className="tile-open-btn" onClick={e=>{if(!(e.target as HTMLElement).closest('button'))onOpen()}} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onOpen()}}} aria-label={`${account.name}: ${balanceLabel} ${shownBalance}, ${transactionCount} transactions`}>
      <div className="stat-top">
        <span>{account.name}</span>
        {dueSoon?<span className="credit-due-badge">{dueText}</span>:<CreditCard size={17}/>}
      </div>
      <div className="tile-hero"><small className="tile-hero-tag">Balance</small><MaskedValue as="strong" masked={hideBalance} revealed={keys.has(balanceKey)} onToggle={()=>toggle(balanceKey)} value={money(balance)} label="balance"/></div>
      <small className="muted">{balanceLabel} · {transactionCount} transactions{!dueSoon&&dueText?` · ${dueText}`:''}</small>
      <div className="tile-metrics">
        <span><small>Available</small><MaskedValue as="b" masked={hideAvailable} revealed={keys.has(availableKey)} onToggle={()=>toggle(availableKey)} value={money(totalAvailable)} label="available"/></span>
        <span><small>Spent</small><MaskedValue as="b" masked={hideSpent} revealed={keys.has(spentKey)} onToggle={()=>toggle(spentKey)} value={money(spent)} label="spent"/></span>
        <span><small>Txns</small><b>{transactionCount}</b></span>
      </div>
    </div>
    {account.type==='credit'&&onPayBill&&(dueSoon||isBillPaid)&&<div className="credit-pay-bar">
      <label className="credit-pay-amount"><span>Pay</span><input type="number" min="0.01" step="0.01" aria-label={`${account.name} bill payment amount`} value={billAmount} disabled={isBillPaid} onChange={e=>setBillAmount(e.target.value)}/></label>
      <label className="paid-check"><input type="checkbox" aria-label={`Pay ${account.name} bill`} checked={isBillPaid} onChange={e=>void onPayBill(e.target.checked,Number(billAmount))}/> Paid</label>
    </div>}
  </article>;
}
