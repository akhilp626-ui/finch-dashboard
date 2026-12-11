// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

const dbState=vi.hoisted(()=>({
  activeDbName:'finch-finance',
  dbs:{} as Record<string,{rows:Array<Record<string,unknown>>}>,
}));

vi.mock('../services/db',()=>{
  const bucket=()=>dbState.dbs[dbState.activeDbName]||(dbState.dbs[dbState.activeDbName]={rows:[]});
  const dbProxy={
    transactions:{
      orderBy:()=>({reverse:()=>({toArray:async()=>[...bucket().rows]})}),
      toArray:async()=>[...bucket().rows],
      get:async(id:string)=>bucket().rows.find(r=>r.id===id),
      add:async(row:Record<string,unknown>)=>{bucket().rows.push(row)},
      put:async(row:Record<string,unknown>)=>{const i=bucket().rows.findIndex(r=>r.id===row.id);if(i<0)bucket().rows.push(row);else bucket().rows[i]=row},
      bulkPut:async(rows:Array<Record<string,unknown>>)=>{for(const row of rows){const i=bucket().rows.findIndex(r=>r.id===row.id);if(i<0)bucket().rows.push(row);else bucket().rows[i]=row}},
      where:()=>({equals:()=>({first:async()=>undefined,delete:async()=>{},modify:async()=>{}})}),
      delete:async(id:string)=>{bucket().rows=bucket().rows.filter(r=>r.id!==id)},
      clear:async()=>{bucket().rows=[]},
    },
    accounts:{toArray:async()=>[],put:async()=>{},bulkAdd:async()=>{},delete:async()=>{},clear:async()=>{}},
    settings:{toArray:async()=>[],get:async()=>undefined,put:async()=>{},bulkPut:async()=>{},delete:async()=>{},clear:async()=>{}},
    transaction:async(...args:unknown[])=>(args[args.length-1] as ()=>Promise<void>)(),
  };
  return{
    db:dbProxy,
    switchUserDatabase:(dbName:string)=>{dbState.activeDbName=dbName;return dbProxy},
    initDb:async()=>{},
    preferences:async()=>({currency:'INR',weekStartsMonday:true,monthlyBudget:45000,largeExpenseAlert:10000}),
    clearDashboardData:async()=>{},
  };
});

import {AuthGate} from './AuthGate';

beforeEach(()=>{
  localStorage.clear();
  dbState.activeDbName='finch-finance';
  dbState.dbs={
    'finch-finance':{
      rows:[{id:'akhil-tx-1',date:'2026-12-10',type:'expense',amount:500,description:'Akhil lunch',merchant:'Cafe',category:'Food',account:'ICICI_SalaryAccount',payment:'UPI',person:'Me',reviewed:false}],
    },
  };
});
afterEach(()=>cleanup());

describe('AuthGate multi-user workflow',()=>{
  it('only allows Akhil to create users in Settings, hides user creation from sign-in and secondary users, and isolates data',async()=>{
    render(<AuthGate/>);

    expect(await screen.findByRole('heading',{name:'Sign in to your dashboard'})).toBeTruthy();
    expect(screen.queryByRole('tab',{name:'Create user'})).toBeNull();

    fireEvent.change(screen.getByLabelText('Password'),{target:{value:'1234'}});
    fireEvent.click(screen.getByRole('button',{name:'Sign in'}));

    await screen.findByText('Good afternoon');
    await waitFor(()=>expect(screen.getByRole('button',{name:/Spent this month/}).textContent).toContain('₹500'));

    // Akhil creates Ravi inside Settings -> User Profile & Security
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    expect(await screen.findByText('Create user (Akhil admin only)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('New username'),{target:{value:'Ravi'}});
    fireEvent.change(screen.getByLabelText('New user password'),{target:{value:'4321'}});
    fireEvent.click(screen.getByRole('button',{name:'Create user'}));
    expect(await screen.findByText('User "Ravi" created')).toBeTruthy();

    // Switch user and sign in as Ravi
    fireEvent.click(screen.getByRole('button',{name:'Switch user'}));
    expect(await screen.findByRole('heading',{name:'Sign in to your dashboard'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/Ravi/}));
    fireEvent.change(screen.getByLabelText('Password'),{target:{value:'4321'}});
    fireEvent.click(screen.getByRole('button',{name:'Sign in'}));

    await screen.findByText('Good afternoon');
    expect(screen.getByRole('button',{name:/Spent this month/}).textContent).toContain('0 transactions');
    expect(dbState.activeDbName).toContain('finch-finance-user-');

    // Ravi cannot create users in Settings
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    expect(await screen.findByText('User Profile & Security')).toBeTruthy();
    expect(screen.queryByText('Create user (Akhil admin only)')).toBeNull();
    expect(screen.queryByRole('button',{name:'Create user'})).toBeNull();

    // Switch back to Akhil and verify original ₹500 data is untouched
    fireEvent.click(screen.getByRole('button',{name:'Switch user'}));
    await screen.findByRole('button',{name:/Akhil/});
    fireEvent.click(screen.getByRole('button',{name:/Akhil/}));
    fireEvent.change(screen.getByLabelText('Password'),{target:{value:'1234'}});
    fireEvent.click(screen.getByRole('button',{name:'Sign in'}));

    await screen.findByText('Good afternoon');
    await waitFor(()=>expect(screen.getByRole('button',{name:/Spent this month/}).textContent).toContain('₹500'));
  });
});
