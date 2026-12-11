// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import type {Tx} from '../types';
import {OverviewReports} from './OverviewReports';

const rows:Tx[]=[
  {id:'g-1',splitGroupId:'g-1',date:'2026-12-08',type:'expense',amount:200,description:'Dinner',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',reviewed:false,splitShares:[{name:'Me',amount:100,paid:false,paidBy:'Asha'},{name:'Asha',amount:100,paid:false,paidBy:'Me'}]},
  {id:'p-1',splitGroupId:'g-1',date:'2026-12-09',type:'expense',amount:40,description:'Paid Asha',merchant:'Asha',category:'Transfer',account:'Cash',payment:'Cash',person:'Asha',reviewed:false},
  {id:'r-1',splitGroupId:'g-1',date:'2026-12-09',type:'refund',amount:30,description:'Asha paid back',merchant:'Asha',category:'Refund',account:'Cash',payment:'Cash',splitPerson:'Asha',reviewed:false},
];
const money=(amount:number)=>`₹${amount}`;
afterEach(()=>cleanup());

describe('overview split reports',()=>{
  it('shows outstanding balances per debtor and split with correct repayment math',()=>{
    render(<OverviewReports rows={rows} money={money} onDrill={()=>{}}/>);
    expect(screen.getByText('₹60')).toBeTruthy();
    expect(screen.getByText('₹70')).toBeTruthy();
    expect(screen.getByText('You owe')).toBeTruthy();
    expect(screen.getByText('They owe you')).toBeTruthy();
    const asha=screen.getByRole('button',{name:/Asha/});
    expect(asha.textContent).toContain('₹60');
    expect(asha.textContent).toContain('₹70');
    expect(screen.getByText('₹130 still owed')).toBeTruthy();
  });
  it('opens a drill-down with all linked repayment and refund rows',()=>{
    const drill=vi.fn();
    render(<OverviewReports rows={rows} money={money} onDrill={drill}/>);
    fireEvent.click(screen.getByRole('button',{name:/Dinner/}));
    expect(drill).toHaveBeenCalledWith(expect.stringContaining('Dinner'),expect.arrayContaining([expect.objectContaining({id:'g-1'}),expect.objectContaining({id:'p-1'}),expect.objectContaining({id:'r-1'})]));
  });
  it('includes a mapped non-split expense as an amount I owe that person',()=>{
    const personal:Tx={id:'owe-1',date:'2026-12-09',type:'expense',amount:240,description:'Amount due to Sherin',merchant:'Sherin',category:'Other',account:'Manual entry',payment:'Cash',person:'Sherin',reviewed:false};
    render(<OverviewReports rows={[personal]} money={money} onDrill={()=>{}}/>);
    const sherin=screen.getByRole('button',{name:/Sherin/});
    expect(sherin.textContent).toContain('₹240');
    expect(sherin.textContent).toContain('You owe');
    expect(sherin.textContent).toContain('₹0');
  });
});
