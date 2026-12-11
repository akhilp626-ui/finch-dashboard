import type {Tx} from '../types';
import {indexSplitTransactions,settleShare} from './split-settlement';

export type PersonalBalance={person:string;youOwe:number;theyOwe:number;rows:Tx[]};
export type PersonBalanceSummary={key:string;name:string;iOwe:number;theyOwe:number;available:number;spent:number;balance:number;writeOff:number;groupsCount:number;rows:Tx[]};

/** Non-split expenses mapped to a person create a payable; transfers mapped to that person settle it. */
export function personalTransactionBalances(rows:Tx[]):Map<string,PersonalBalance>{
  const net=new Map<string,{person:string;amount:number;rows:Tx[]}>();
  const settledIds=new Set(rows.flatMap(row=>row.reverseOfTransactionId?[row.reverseOfTransactionId]:row.writeOffOfTransactionId?[row.writeOffOfTransactionId]:[]));
  for(const row of rows){
    if(row.reverseOfTransactionId||row.writeOffOfTransactionId||settledIds.has(row.id))continue;
    if(row.splitGroupId||row.pendingReceivable)continue;
    const person=row.person;
    if(!person||person.trim().toLowerCase()==='me')continue;
    const key=person.trim().toLowerCase();
    const balance=net.get(key)||{person:person.trim(),amount:0,rows:[]};
    if(row.type==='expense')balance.amount+=row.amount;
    else if(row.type==='transfer')balance.amount-=row.amount;
    else if(row.type==='refund')balance.amount+=row.amount;
    else continue;
    balance.rows.push(row);
    net.set(key,balance);
  }
  const balances=new Map<string,PersonalBalance>();
  for(const[key,balance]of net)balances.set(key,{person:balance.person,youOwe:Math.max(0,balance.amount),theyOwe:Math.max(0,-balance.amount),rows:balance.rows});
  return balances;
}

export function summarizePersonBalances(rows:Tx[],extraPeople:string[]=[]):PersonBalanceSummary[]{
  const groups=rows.filter(row=>row.splitGroupId&&row.splitShares?.length);
  const splitRows=indexSplitTransactions(rows);
  const personalBalances=personalTransactionBalances(rows);
  const people=new Map<string,{name:string;iOwe:number;theyOwe:number;available:number;spent:number;writeOff:number;groups:Set<string>;rowMap:Map<string,Tx>}>();
  const ensure=(rawName:string)=>{
    const trimmed=rawName.trim(),key=trimmed.toLowerCase();
    let entry=people.get(key);
    if(!entry){entry={name:trimmed,iOwe:0,theyOwe:0,available:0,spent:0,writeOff:0,groups:new Set<string>(),rowMap:new Map<string,Tx>()};people.set(key,entry)}
    return entry;
  };
  for(const person of extraPeople)if(person.trim()&&person.trim().toLowerCase()!=='me')ensure(person);
  for(const group of groups)for(const[shareIndex,share]of(group.splitShares||[]).entries()){
    const groupId=group.splitGroupId||group.id,linked=splitRows.get(groupId)||[group];
    const settlement=settleShare(group,share,linked);
    const owedByMe=settlement.owedBy.toLowerCase()==='me'&&settlement.owedTo.toLowerCase()!=='me';
    const owedToMe=settlement.owedTo.toLowerCase()==='me'&&settlement.owedBy.toLowerCase()!=='me';
    if(!owedByMe&&!owedToMe)continue;
    const counterparty=owedByMe?settlement.owedTo:settlement.owedBy;
    const entry=ensure(counterparty);
    if(owedByMe){entry.iOwe+=settlement.remaining;entry.spent+=share.amount}
    if(owedToMe){entry.theyOwe+=settlement.remaining;entry.available+=share.amount}
    if(share.writeOff){
      const woTx=linked.find(tx=>tx.id===share.writeOffTransactionId)||rows.find(tx=>tx.id===share.writeOffTransactionId);
      entry.writeOff+=woTx?woTx.amount:share.amount;
    }
    entry.groups.add(groupId);
    const counterpartyKey=counterparty.trim().toLowerCase();
    const contributionRow:Tx={
      id:`${group.id}:share:${shareIndex}`,
      date:group.date,
      createdAt:group.createdAt,
      description:`${group.description} · ${owedByMe?`Share paid by ${settlement.owedTo}`:`${share.name}'s share`}`,
      merchant:group.merchant,
      amount:share.amount,
      type:owedByMe?'expense':'transfer',
      category:group.category,
      account:group.account,
      payment:group.payment,
      person:counterparty,
      notes:`Group split contribution (${share.name})`,
      reviewed:group.reviewed,
      splitGroupId:groupId,
    };
    entry.rowMap.set(contributionRow.id,contributionRow);
    for(const tx of linked){
      if(tx.splitShares?.length)continue;
      if(tx.splitPerson?.trim().toLowerCase()===counterpartyKey||tx.person?.trim().toLowerCase()===counterpartyKey){
        entry.rowMap.set(tx.id,tx);
      }
    }
  }
  for(const[key,balance]of personalBalances){
    const entry=ensure(balance.person||key);
    entry.iOwe+=balance.youOwe;
    entry.theyOwe+=balance.theyOwe;
    entry.spent+=balance.rows.filter(r=>r.type==='expense').reduce((n,r)=>n+r.amount,0);
    entry.available+=balance.rows.filter(r=>r.type!=='expense').reduce((n,r)=>n+r.amount,0);
    for(const tx of balance.rows)entry.rowMap.set(tx.id,tx);
  }
  for(const row of rows){
    if(row.writeOffOfTransactionId){
      const orig=rows.find(tx=>tx.id===row.writeOffOfTransactionId);
      const rawPerson=row.person||orig?.person;
      if(rawPerson&&rawPerson.trim().toLowerCase()!=='me'){
        const entry=ensure(rawPerson);
        entry.writeOff+=row.amount;
        entry.rowMap.set(row.id,row);
        if(orig)entry.rowMap.set(orig.id,orig);
      }
    }else if(row.isWriteOff&&row.recurringPaymentId&&!row.splitGroupId){
      if(row.person&&row.person.trim().toLowerCase()!=='me'){
        const entry=ensure(row.person);
        entry.writeOff+=row.amount;
        entry.rowMap.set(row.id,row);
      }
    }
  }
  return [...people.entries()]
    .map(([key,item])=>({
      key,
      name:item.name,
      iOwe:item.iOwe,
      theyOwe:item.theyOwe,
      available:item.available,
      spent:item.spent,
      balance:item.theyOwe-item.iOwe,
      writeOff:item.writeOff,
      groupsCount:item.groups.size,
      rows:[...item.rowMap.values()],
    }))
    .sort((a,b)=>(b.iOwe-a.iOwe)||(b.theyOwe-a.theyOwe)||a.name.localeCompare(b.name));
}

const round2=(n:number)=>Math.round(n*100)/100;

export function buildPersonSettlementTransactions({personName,direction,amount,iOweAmount,theyOweAmount,account,payment,date,rows}:{personName:string;direction:'i-pay'|'they-pay';amount:number;iOweAmount?:number;theyOweAmount?:number;account:string;payment:string;date:string;rows:Tx[]}):Tx[]{
  const iPayTotal=iOweAmount!==undefined?round2(Math.max(0,iOweAmount)):(direction==='i-pay'?round2(Math.max(0,amount)):0);
  const theyPayTotal=theyOweAmount!==undefined?round2(Math.max(0,theyOweAmount)):(direction==='they-pay'?round2(Math.max(0,amount)):0);
  if(iPayTotal<=0&&theyPayTotal<=0)return[];
  const netCash=round2(Math.abs(iPayTotal-theyPayTotal));
  const cashSide:'i-pay'|'they-pay'=iPayTotal>=theyPayTotal?'i-pay':'they-pay';
  const targetKey=personName.trim().toLowerCase(),now=Date.now(),result:Tx[]=[];
  const groups=rows.filter(row=>row.splitGroupId&&row.splitShares?.length);
  const splitRows=indexSplitTransactions(rows);

  function allocate(side:'i-pay'|'they-pay',total:number,cashBudget:number){
    if(total<=0)return;
    let remaining=total,cashRemaining=cashBudget;
    const pushChunk=(chunk:number,build:(amt:number,acc:string,isOffset:boolean)=>Tx)=>{
      const cashPart=round2(Math.min(chunk,cashRemaining));
      if(cashPart>0){
        result.push(build(cashPart,account,false));
        cashRemaining=round2(cashRemaining-cashPart);
      }
      const offsetPart=round2(chunk-cashPart);
      if(offsetPart>0){
        result.push(build(offsetPart,'Net settlement offset',true));
      }
    };
    for(const group of groups){
      if(remaining<=0)break;
      const groupId=group.splitGroupId||group.id,linked=splitRows.get(groupId)||[group];
      for(const share of group.splitShares||[]){
        if(remaining<=0)break;
        const settlement=settleShare(group,share,linked);
        if(settlement.remaining<=0)continue;
        if(side==='i-pay'&&settlement.owedBy.toLowerCase()==='me'&&settlement.owedTo.toLowerCase()===targetKey){
          const chunk=round2(Math.min(remaining,settlement.remaining));
          pushChunk(chunk,(amt,acc,isOffset)=>({id:crypto.randomUUID(),date,createdAt:new Date(now+result.length).toISOString(),type:'expense',amount:amt,description:`${isOffset?'Offset':'Settlement'} · Paid ${personName} · ${group.description}`,merchant:personName,category:group.category||'Other',account:acc,payment,person:personName,notes:`${isOffset?'Net offset for':'Settled'} split ${group.description}`,reviewed:false,splitGroupId:groupId}));
          remaining=round2(remaining-chunk);
        }else if(side==='they-pay'&&settlement.owedTo.toLowerCase()==='me'&&settlement.owedBy.toLowerCase()===targetKey){
          const chunk=round2(Math.min(remaining,settlement.remaining));
          pushChunk(chunk,(amt,acc,isOffset)=>({id:crypto.randomUUID(),date,createdAt:new Date(now+result.length).toISOString(),type:'refund',amount:amt,description:`${isOffset?'Offset':'Settlement'} · ${personName} paid · ${group.description}`,merchant:personName,category:group.category||'Other',account:acc,payment,person:personName,splitPerson:personName,notes:`${isOffset?'Net offset for':'Received'} split settlement for ${group.description}`,reviewed:false,splitGroupId:groupId}));
          remaining=round2(remaining-chunk);
        }
      }
    }
    if(remaining>0){
      if(side==='i-pay'){
        pushChunk(remaining,(amt,acc,isOffset)=>({id:crypto.randomUUID(),date,createdAt:new Date(now+result.length).toISOString(),type:'transfer',amount:amt,description:`${isOffset?'Offset':'Settlement'} · Paid ${personName}`,merchant:personName,category:'Other',account:acc,payment,person:personName,notes:`${isOffset?'Net offset':'Settled'} balance with ${personName}`,reviewed:false}));
      }else{
        pushChunk(remaining,(amt,acc,isOffset)=>({id:crypto.randomUUID(),date,createdAt:new Date(now+result.length).toISOString(),type:'refund',amount:amt,description:`${isOffset?'Offset':'Settlement'} · ${personName} paid`,merchant:personName,category:'Other',account:acc,payment,person:personName,notes:`${isOffset?'Net offset':'Received'} settlement from ${personName}`,reviewed:false}));
      }
    }
  }

  allocate('i-pay',iPayTotal,cashSide==='i-pay'?netCash:0);
  allocate('they-pay',theyPayTotal,cashSide==='they-pay'?netCash:0);
  return result;
}
