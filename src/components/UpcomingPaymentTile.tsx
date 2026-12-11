import {useState} from 'react';
import {CalendarDays} from 'lucide-react';
import {MaskedValue} from './MaskedValue';

export type UpcomingPayment={name:string;amount:number;due:Date;category?:string;payment?:string};

function dueStatus(due:Date):{label:string;tone:'overdue'|'soon'|'upcoming'}{
  const now=new Date();
  const todayStart=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();
  const dueStart=new Date(due.getFullYear(),due.getMonth(),due.getDate()).getTime();
  const days=Math.round((dueStart-todayStart)/86400000);
  if(days<0)return{label:`${Math.abs(days)}d overdue`,tone:'overdue'};
  if(days===0)return{label:'Due today',tone:'soon'};
  if(days<=3)return{label:`In ${days}d`,tone:'soon'};
  return{label:`In ${days} days`,tone:'upcoming'};
}

export function UpcomingPaymentTile({payment,money,onOpen,transactionCount,allPaid=false,hideAmount=false,revealed,onToggleReveal}:{payment?:UpcomingPayment;money:(amount:number)=>string;onOpen:()=>void;transactionCount?:number;allPaid?:boolean;hideAmount?:boolean;revealed?:boolean;onToggleReveal?:()=>void}){
  const [localRevealed,setLocalRevealed]=useState(false);
  const isRevealed=revealed??localRevealed;
  const toggle=onToggleReveal??(()=>setLocalRevealed(value=>!value));
  const date=payment?.due.toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'});
  const status=payment?dueStatus(payment.due):null;
  const count=transactionCount??(payment?1:0);
  const rawValue=payment?money(payment.amount):(allPaid?money(0):'—');
  const shouldMask=hideAmount&&(Boolean(payment)||allPaid);
  const shownAmount=shouldMask&&!isRevealed?'******':rawValue;
  return <div role="button" tabIndex={0} className="stat-card stat-card-clickable upcoming-tile" onClick={e=>{if(!(e.target as HTMLElement).closest('button'))onOpen()}} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onOpen()}}} aria-label={payment?`Next upcoming payment: ${payment.name}, ${shownAmount}, due ${date}`:allPaid?'All recurring payments settled this month':'No upcoming payment scheduled'}>
    <div className="stat-top">
      <span className="upcoming-title"><CalendarDays size={15}/> Next upcoming payment</span>
      {status?<span className={`upcoming-badge ${status.tone}`}>{status.label}</span>:<span className={`upcoming-badge ${allPaid?'settled':'idle'}`}>{allPaid?'All paid':'Schedule'}</span>}
    </div>
    <div className="upcoming-hero">
      <MaskedValue as="strong" masked={shouldMask} revealed={isRevealed} onToggle={toggle} value={rawValue} label="upcoming payment amount"/>
      {payment?.category&&<span className="pill">{payment.category}</span>}
    </div>
    <small className="muted">{payment?`${payment.name} · Due ${date}${payment.payment?` · ${payment.payment}`:''}`:allPaid?'All recurring payments paid this month':'Add a recurring payment schedule'}</small>
    {payment&&<div className="upcoming-foot"><span>{count} upcoming this month</span><span>View schedules →</span></div>}
  </div>;
}
