// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import type {Account} from '../types';
import {AccountBalanceTile} from './AccountBalanceTile';

afterEach(()=>cleanup());
describe('account balance tile',()=>{
  it('shows the configured account balance and opens its transaction drill-down',()=>{
    const onOpen=vi.fn(),account:Account={id:'cc-1',name:'My Visa',institution:'Bank',type:'credit',balance:12000,limit:50000};
    render(<AccountBalanceTile account={account} balance={37450.25} available={50000} spent={12549.75} transactionCount={3} money={amount=>`₹${amount}`} onOpen={onOpen}/>);
    expect(screen.getByText('My Visa')).toBeTruthy();
    expect(screen.getByText('₹37450.25')).toBeTruthy();
    expect(screen.getByText('₹50000')).toBeTruthy();
    expect(screen.getByText('₹12549.75')).toBeTruthy();
    expect(screen.getByText('Available credit · 3 transactions')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/My Visa/}));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
  it('hides the bill Pay input and Paid checkbox when bill due is 5 or more days away',()=>{
    const account:Account={id:'cc-2',name:'Later Visa',institution:'Bank',type:'credit',balance:40000,limit:50000,billDueDay:25};
    render(<AccountBalanceTile account={account} balance={40000} available={50000} spent={10000} transactionCount={2} billDue={{daysLeft:10,isDueSoon:false,dueDate:'2026-12-25'}} isBillPaid={false} onPayBill={async()=>{}} money={amount=>`₹${amount}`} onOpen={()=>{}}/>);
    expect(screen.queryByLabelText('Later Visa bill payment amount')).toBeNull();
    expect(screen.queryByRole('checkbox',{name:'Pay Later Visa bill'})).toBeNull();
  });
});
