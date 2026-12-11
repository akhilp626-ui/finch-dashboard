import type {Tx,TxType} from '../types';

export type GroupOption={id:string;label:string};
export type BatchEntry={
  key:string;
  date:string;
  type:TxType;
  amount:string;
  category:string;
  payment:string;
  merchant:string;
  account:string;
  comments:string;
  person:string;
  mappedPerson?:string;
  groupId:string;
  extra?:boolean;
  pendingReceivable?:boolean;
};

/** Converts draft batch modal rows into normalized transaction records. */
export function buildBatchTransactions(entries:BatchEntry[]):Tx[]{
  return entries.map(row=>{
    const comment=row.comments.trim();
    const label=comment||row.merchant.trim()||row.category;
    const mapped=row.mappedPerson?.trim()||'';
    const explicitRefundFrom=row.person.trim();
    const hasMappedPerson=Boolean(mapped&&mapped.toLowerCase()!=='me');
    const refundPerson=explicitRefundFrom||(hasMappedPerson?mapped:'');
    return{
      id:crypto.randomUUID(),
      date:row.date,
      type:row.type,
      amount:Number(row.amount),
      category:row.category,
      account:row.account.trim()||'Manual entry',
      payment:row.payment,
      person:mapped||(refundPerson||'Me'),
      ...(explicitRefundFrom?{refundFrom:explicitRefundFrom}:{}),
      description:label,
      merchant:row.merchant.trim()||comment||row.category,
      notes:comment||undefined,
      reviewed:false,
      ...(row.extra?{extra:true}:{}),
      ...(row.pendingReceivable?{pendingReceivable:true}:{}),
      ...(row.type==='refund'&&refundPerson?{splitPerson:refundPerson,splitGroupId:row.groupId||undefined}:row.type==='expense'&&row.groupId?{splitGroupId:row.groupId}:{}),
    };
  });
}

/** Builds split-group dropdown choices from transactions containing split shares. */
export function groupOptionsFromTransactions(rows:Tx[]):GroupOption[]{
  return rows.filter(row=>row.splitGroupId&&row.splitShares?.length).map(row=>({id:row.splitGroupId!,label:`${row.description} · ${row.date}`}));
}
