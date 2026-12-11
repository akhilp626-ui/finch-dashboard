import {describe,expect,it} from 'vitest';
import type {Account,Tx} from '../types';
import {makePaidReversal,makeWriteOffReversal,paidTransactionIds,reverseTransactionType,writeOffTransactionIds} from './transaction-reversals';
import {personalTransactionBalances} from './personal-balances';
import {currentAccountBalance} from './account-balances';

const original:Tx={id:'owe-1',date:'2026-12-08',type:'expense',amount:155.35,description:'Owe Serin',merchant:'Serin',category:'Other',account:'Cash',payment:'UPI',person:'Serin',reviewed:false};
const salaryAccount:Account={id:'sal-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:1000};
describe('paid transaction reversals',()=>{
  it('reduces ICICI_SalaryAccount and settles I owe balance when marking an expense Paid',()=>{
    const reverse=makePaidReversal(original,'2026-12-09');
    expect(reverse).toMatchObject({date:'2026-12-09',type:'transfer',amount:155.35,account:'ICICI_SalaryAccount',person:'Serin',reverseOfTransactionId:'owe-1'});
    expect(paidTransactionIds([original,reverse]).has(original.id)).toBe(true);
    expect(currentAccountBalance(salaryAccount,[original,reverse])).toBe(844.65);
  });
  it('creates a writeoff reversal entry and removes the matched balance while it exists',()=>{
    const writeoff=makeWriteOffReversal(original,'2026-12-09');
    expect(writeoff).toMatchObject({date:'2026-12-09',type:'transfer',amount:155.35,person:'Serin',writeOffOfTransactionId:'owe-1',description:'Writeoff · Owe Serin'});
    expect(writeOffTransactionIds([original,writeoff]).has(original.id)).toBe(true);
    expect(personalTransactionBalances([original,writeoff]).has('serin')).toBe(false);
  });
  it('uses inverse transaction types so I owe payouts reduce balance and They owe repayments restore it',()=>{
    expect(reverseTransactionType('expense')).toBe('transfer');
    expect(reverseTransactionType('income')).toBe('expense');
    expect(reverseTransactionType('refund')).toBe('expense');
    expect(reverseTransactionType('transfer')).toBe('refund');
  });
  it('removes the matched mapped-person balance while the reverse entry exists',()=>{
    const reverse=makePaidReversal(original,'2026-12-09');
    expect(personalTransactionBalances([original]).get('serin')?.youOwe).toBe(155.35);
    expect(personalTransactionBalances([original,reverse]).has('serin')).toBe(false);
  });
});
