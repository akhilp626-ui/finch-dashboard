import type {Tx,TxType} from '../types';

export function reverseTransactionType(type:TxType):TxType{
  if(type==='expense')return 'transfer';
  if(type==='income'||type==='refund')return 'expense';
  return 'refund';
}

export function makePaidReversal(original:Tx,date=new Date().toISOString().slice(0,10),account='ICICI_SalaryAccount'):Tx{
  const type=original.pendingReceivable?'refund':reverseTransactionType(original.type);
  const person=original.pendingReceivable?(original.refundFrom||original.person):original.person;
  return{id:crypto.randomUUID(),date,createdAt:new Date().toISOString(),type,amount:original.amount,description:`Paid reversal · ${original.description}`,merchant:original.merchant,category:original.category,account,payment:original.payment,person,notes:`Reverses transaction ${original.id}`,reviewed:false,reverseOfTransactionId:original.id,...(original.refundFrom?{refundFrom:original.refundFrom}:{}),...(original.splitGroupId?{splitGroupId:original.splitGroupId}:{}),...(original.splitPerson?{splitPerson:original.splitPerson}:{})};
}

export function makeWriteOffReversal(original:Tx,date=new Date().toISOString().slice(0,10)):Tx{
  return{id:crypto.randomUUID(),date,createdAt:new Date().toISOString(),type:reverseTransactionType(original.type),amount:original.amount,description:`Writeoff · ${original.description}`,merchant:original.merchant,category:original.category,account:original.account,payment:original.payment,person:original.person,notes:`Writeoff of transaction ${original.id}`,reviewed:false,isWriteOff:true,writeOffOfTransactionId:original.id,...(original.splitGroupId?{splitGroupId:original.splitGroupId}:{}),...(original.splitPerson?{splitPerson:original.splitPerson}:{})};
}

export function paidTransactionIds(rows:Tx[]):Set<string>{return new Set(rows.flatMap(row=>row.reverseOfTransactionId?[row.reverseOfTransactionId]:[]))}
export function writeOffTransactionIds(rows:Tx[]):Set<string>{return new Set(rows.flatMap(row=>row.writeOffOfTransactionId?[row.writeOffOfTransactionId]:[]))}
