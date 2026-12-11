import type {SplitShare,Tx} from '../types';

export type ShareSettlement={share:SplitShare;paidBack:number;remaining:number;owedTo:string;owedBy:string};

export function indexSplitTransactions(transactions:Tx[]):Map<string,Tx[]>{
  const index=new Map<string,Tx[]>();
  for(const row of transactions)if(row.splitGroupId){const list=index.get(row.splitGroupId)||[];list.push(row);index.set(row.splitGroupId,list)}
  for(const row of transactions)if(row.splitShares?.length&&!index.has(row.id))index.set(row.id,[row]);
  return index;
}

export function settleShare(group:Tx,share:SplitShare,transactions:Tx[],owner='Me'):ShareSettlement{
  const groupId=group.splitGroupId||group.id;
  const paidBy=share.paidBy||owner;
  const owedTo=paidBy;
  const owedBy=share.name;
  const reversedIds=new Set(transactions.flatMap(row=>row.reverseOfTransactionId?[row.reverseOfTransactionId]:row.writeOffOfTransactionId?[row.writeOffOfTransactionId]:[]));
  const linked=transactions.filter(row=>row.splitGroupId===groupId&&!row.reverseOfTransactionId&&!row.writeOffOfTransactionId&&!reversedIds.has(row.id)&&(
    paidBy.toLowerCase()===owner.toLowerCase()
      ? row.type==='refund'&&row.splitPerson?.toLowerCase()===share.name.toLowerCase()
      : row.type==='expense'&&row.person?.toLowerCase()===paidBy.toLowerCase()
  ));
  const paidBack=Math.min(share.amount,linked.reduce((sum,row)=>sum+row.amount,0));
  const alreadyPaidByOwner=share.name.trim().toLowerCase()===owner.toLowerCase()&&paidBy.trim().toLowerCase()===owner.toLowerCase();
  const remaining=share.paid||share.writeOff||alreadyPaidByOwner?0:Math.max(0,share.amount-paidBack);
  return{share,paidBack,remaining,owedTo,owedBy};
}

export function remainingGroupAmount(group:Tx,transactions:Tx[]):number{
  const groupId=group.splitGroupId||group.id;
  const linked=transactions.filter(row=>row.id===group.id||row.splitGroupId===groupId);
  return (group.splitShares||[]).reduce((sum,share)=>sum+settleShare(group,share,linked).remaining,0);
}
