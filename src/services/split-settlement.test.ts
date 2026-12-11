import {describe,expect,it} from 'vitest';
import type {Tx} from '../types';
import {remainingGroupAmount,settleShare} from './split-settlement';

const group:Tx={id:'group-1',splitGroupId:'group-1',date:'2026-12-08',type:'expense',amount:200,description:'Dinner',merchant:'Dinner',category:'Food',account:'Cash',payment:'Cash',reviewed:false,splitShares:[{name:'Me',amount:100,paid:false,paidBy:'Asha'},{name:'Asha',amount:100,paid:false,paidBy:'Me'}]};
const rows:Tx[]=[group,
  {id:'pay-1',date:'2026-12-09',type:'expense',amount:40,description:'Paid Asha',merchant:'Asha',category:'Transfer',account:'Cash',payment:'Cash',person:'Asha',splitGroupId:'group-1',reviewed:false},
  {id:'refund-1',date:'2026-12-09',type:'refund',amount:30,description:'Asha paid back',merchant:'Asha',category:'Refund',account:'Cash',payment:'Cash',splitPerson:'Asha',splitGroupId:'group-1',reviewed:false},
];

describe('split settlement accounting',()=>{
  it('subtracts a repayment to the person who covered my share',()=>{
    expect(settleShare(group,group.splitShares![0],rows)).toMatchObject({owedBy:'Me',owedTo:'Asha',paidBack:40,remaining:60});
  });
  it('subtracts a refund from the person who owes me',()=>{
    expect(settleShare(group,group.splitShares![1],rows)).toMatchObject({owedBy:'Asha',owedTo:'Me',paidBack:30,remaining:70});
  });
  it('caps repayments at the share and treats the Paid flag as fully settled',()=>{
    const paid={...group.splitShares![0],paid:true};
    expect(settleShare(group,paid,[...rows,{...rows[1],id:'pay-2',amount:100}]).remaining).toBe(0);
    expect(remainingGroupAmount(group,rows)).toBe(130);
  });
  it('treats the owner share as settled even when legacy data has Paid unchecked',()=>{
    const ownerShare={...group.splitShares![0],paid:false,paidBy:'Me'};
    expect(settleShare(group,ownerShare,[group]).remaining).toBe(0);
  });
});
