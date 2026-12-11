import {describe,expect,it} from 'vitest';
import type {Account,Tx} from '../types';
import {buildPersonSettlementTransactions,summarizePersonBalances} from './personal-balances';
import {currentAccountBalance} from './account-balances';

describe('summarizePersonBalances',()=>{
  it('includes only the selected person transactions and excludes other people repayments or personal entries',()=>{
    const rows:Tx[]=[
      {
        id:'trip-1',
        splitGroupId:'trip-1',
        date:'2026-12-08',
        type:'expense',
        amount:600,
        description:'Team Lunch',
        merchant:'Cafe',
        category:'Food',
        account:'ICICI_SalaryAccount',
        payment:'UPI',
        reviewed:false,
        splitShares:[
          {name:'Me',amount:200,paid:true,paidBy:'Me'},
          {name:'Serin',amount:200,paid:false,paidBy:'Me'},
          {name:'Asha',amount:200,paid:true,paidBy:'Me',paidTransactionId:'asha-pay'},
        ],
      },
      {
        id:'asha-pay',
        splitGroupId:'trip-1',
        date:'2026-12-09',
        type:'refund',
        amount:200,
        description:'Asha paid · Team Lunch',
        merchant:'Asha',
        category:'Food',
        account:'ICICI_SalaryAccount',
        payment:'UPI',
        person:'Asha',
        splitPerson:'Asha',
        reviewed:false,
      },
      {
        id:'ravi-personal',
        date:'2026-12-09',
        type:'expense',
        amount:150,
        description:'Ravi snacks',
        merchant:'Bakery',
        category:'Food',
        account:'Cash',
        payment:'Cash',
        person:'Ravi',
        reviewed:false,
      },
    ];

    const summary=summarizePersonBalances(rows);
    const serin=summary.find(p=>p.name==='Serin');
    const asha=summary.find(p=>p.name==='Asha');

    expect(serin?.rows.map(r=>r.id)).toEqual(['trip-1:share:1']);
    expect(serin?.rows[0].amount).toBe(200);
    expect(serin?.rows.some(r=>r.id==='asha-pay'||r.id==='ravi-personal'||r.amount===600)).toBe(false);
    expect(asha?.rows.map(r=>r.id)).toEqual(['trip-1:share:2','asha-pay']);
  });

  it('settles combined I owe and They owe using net cash on account and offset entries for partial or full amounts',()=>{
    const salary:Account={id:'sal-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:10000};
    const baseRows:Tx[]=[
      {
        id:'g-owe',splitGroupId:'g-owe',date:'2026-12-08',type:'expense',amount:1000,description:'Hotel',merchant:'Hotel',category:'Travel',account:'Cash',payment:'Cash',reviewed:false,
        splitShares:[{name:'Me',amount:500,paid:false,paidBy:'Serin'},{name:'Serin',amount:500,paid:true,paidBy:'Serin'}],
      },
      {
        id:'g-recv',splitGroupId:'g-recv',date:'2026-12-09',type:'expense',amount:600,description:'Dinner',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',reviewed:false,
        splitShares:[{name:'Me',amount:300,paid:true,paidBy:'Me'},{name:'Serin',amount:300,paid:false,paidBy:'Me'}],
      },
    ];

    // Partial settlement: settle 400 of I owe 500 and all 300 of They owe 300 -> net pay = 100
    const created=buildPersonSettlementTransactions({
      personName:'Serin',
      direction:'i-pay',
      amount:100,
      iOweAmount:400,
      theyOweAmount:300,
      account:'ICICI_SalaryAccount',
      payment:'UPI',
      date:'2026-12-11',
      rows:baseRows,
    });

    const nextRows=[...baseRows,...created];
    expect(currentAccountBalance(salary,nextRows)).toBe(9900);
    const serin=summarizePersonBalances(nextRows).find(p=>p.name==='Serin');
    expect(serin?.iOwe).toBe(100);
    expect(serin?.theyOwe).toBe(0);
  });
});
