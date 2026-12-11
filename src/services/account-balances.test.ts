import {describe,expect,it} from 'vitest';
import type {Account,Tx} from '../types';
import {accountMetrics,aggregateAccountMetrics,creditBillDueInfo,currentAccountBalance,totalDebitCardBalance} from './account-balances';

const row=(id:string,type:Tx['type'],amount:number,account:string):Tx=>({id,date:'2026-12-09',type,amount,account,description:id,merchant:id,category:'Other',payment:'Card',reviewed:false});
describe('transaction-linked account balances',()=>{
  it('deducts debit-card expenses and adds refunds to the opening balance',()=>{
    const debit:Account={id:'d1',name:'Debit card',institution:'Bank',type:'debit',balance:10000};
    expect(currentAccountBalance(debit,[row('e1','expense',1200,'Debit card'),row('r1','refund',200,'Debit card')])).toBe(9000);
    expect(accountMetrics(debit,[row('e1','expense',1200,'Debit card'),row('r1','refund',200,'Debit card')])).toEqual({available:10200,spent:1200,balance:9000,transactionCount:2});
  });
  it('reduces credit available balance on purchases and restores it with payments and refunds',()=>{
    const credit:Account={id:'c1',name:'Credit card',institution:'Bank',type:'credit',balance:5000};
    expect(currentAccountBalance(credit,[row('e1','expense',1200,'Credit card'),row('t1','transfer',500,'Credit card'),row('r1','refund',100,'Credit card')])).toBe(4400);
    expect(aggregateAccountMetrics([credit],[row('e1','expense',1200,'Credit card'),row('t1','transfer',500,'Credit card'),row('r1','refund',100,'Credit card')])).toEqual({available:5600,spent:1200,balance:4400,transactionCount:3});
  });
  it('ignores transactions assigned to a different account',()=>{
    const debit:Account={id:'d1',name:'Debit card',institution:'Bank',type:'debit',balance:10000};
    expect(currentAccountBalance(debit,[row('e1','expense',1200,'Credit card')])).toBe(10000);
  });
  it('sums configured debit card balances without including credit cards',()=>{
    const accounts:Account[]=[{id:'d1',name:'Debit A',institution:'Bank',type:'debit',balance:1000},{id:'d2',name:'Debit B',institution:'Bank',type:'debit',balance:2000},{id:'c1',name:'Credit',institution:'Bank',type:'credit',balance:500,limit:5000}];
    const transactions=[row('e1','expense',100,'Debit A'),row('e2','expense',300,'Credit')];
    expect(totalDebitCardBalance(accounts,transactions)).toBe(2900);
  });
  it('does not change account balances for writeoff transactions',()=>{
    const cash:Account={id:'c1',name:'Cash',institution:'Wallet',type:'cash',balance:1000};
    const expense=row('e1','expense',100,'Cash');
    const writeoff:Tx={...row('w1','income',100,'Cash'),isWriteOff:true,writeOffOfTransactionId:'e1'};
    expect(accountMetrics(cash,[expense,writeoff])).toEqual({available:1000,spent:100,balance:900,transactionCount:1});
  });
  it('flags credit card bills due within 5 days when unpaid',()=>{
    const card:Account={id:'cc1',name:'Visa',institution:'Bank',type:'credit',balance:50000,limit:50000,billDueDay:12};
    expect(creditBillDueInfo(card,'2026-12-09')).toEqual({daysLeft:3,isDueSoon:true,dueDate:'2026-12-12'});
    expect(creditBillDueInfo({...card,billDueDay:20},'2026-12-09')).toEqual({daysLeft:11,isDueSoon:false,dueDate:'2026-12-20'});
    expect(creditBillDueInfo({...card,billPaidMonth:'2026-12'},'2026-12-09')).toMatchObject({isDueSoon:false});
  });
  it('reduces debit balance for Paid transfer reversals (I owe paid) and increases for refund reversals (They paid me)',()=>{
    const salary:Account={id:'sal',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:1000};
    const paidIowe:Tx={...row('p1','transfer',155.35,'ICICI_SalaryAccount'),reverseOfTransactionId:'orig-1'};
    const paidTheyOwe:Tx={...row('p2','refund',250,'ICICI_SalaryAccount'),reverseOfTransactionId:'orig-2'};
    expect(currentAccountBalance(salary,[paidIowe])).toBe(844.65);
    expect(currentAccountBalance(salary,[paidTheyOwe])).toBe(1250);
  });
  it('excludes pendingReceivable transactions from account balances until repaid',()=>{
    const salary:Account={id:'sal',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:5000};
    const pending:Tx={...row('rec-1','transfer',1200,'ICICI_SalaryAccount'),pendingReceivable:true};
    expect(accountMetrics(salary,[pending])).toEqual({available:5000,spent:0,balance:5000,transactionCount:0});
  });
});
