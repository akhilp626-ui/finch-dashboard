// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {UpcomingPaymentTile} from './UpcomingPaymentTile';

afterEach(()=>cleanup());
describe('upcoming payment tile',()=>{
  it('shows the next scheduled payment and opens the recurring payments section',()=>{
    const onOpen=vi.fn(),due=new Date(2026,11,15);
    render(<UpcomingPaymentTile payment={{name:'Internet',amount:1299.5,due}} money={amount=>`₹${amount}`} onOpen={onOpen}/>);
    expect(screen.getByText('₹1299.5')).toBeTruthy();
    expect(screen.getByText(/Internet · Due/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/Internet/}));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
  it('shows a setup prompt when no upcoming payment is scheduled',()=>{
    render(<UpcomingPaymentTile money={amount=>`₹${amount}`} onOpen={()=>{}}/>);
    expect(screen.getByText('Add a recurring payment schedule')).toBeTruthy();
  });
  it('shows an all-paid badge and settled message when all schedules are paid this month',()=>{
    render(<UpcomingPaymentTile allPaid transactionCount={0} money={amount=>`₹${amount}`} onOpen={()=>{}}/>);
    expect(screen.getByText('All paid')).toBeTruthy();
    expect(screen.getByText('All recurring payments paid this month')).toBeTruthy();
  });
});
