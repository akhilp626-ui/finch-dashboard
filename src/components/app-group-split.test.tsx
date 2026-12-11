// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {AUTO_BACKUP_STORAGE_KEY} from '../services/auto-backup';
import type {Account,Tx} from '../types';

const store=vi.hoisted(()=>({rows:[] as Tx[],accounts:[] as Account[],add:vi.fn(),put:vi.fn(),settings:vi.fn(),settingsData:{} as Record<string,unknown>,prefs:{currency:'INR',weekStartsMonday:true,monthlyBudget:0,largeExpenseAlert:10000}}));
vi.mock('../services/db',()=>({
  db:{
    transactions:{
      orderBy:()=>({reverse:()=>({toArray:async()=>[...store.rows]})}),
      toArray:async()=>[...store.rows],
      get:async(id:string)=>store.rows.find(row=>row.id===id),
      add:async(row:Tx)=>{store.rows.push(row);store.add(row)},
      put:async(row:Tx)=>{const index=store.rows.findIndex(item=>item.id===row.id);if(index<0)store.rows.push(row);else store.rows[index]=row;store.put(row)},
      bulkAdd:async(rows:Tx[])=>{store.rows.push(...rows)},
      bulkPut:async(rows:Tx[])=>{for(const row of rows){const index=store.rows.findIndex(item=>item.id===row.id);if(index<0)store.rows.push(row);else store.rows[index]=row}},
      where:(field:keyof Tx)=>({equals:(value:string)=>({first:async()=>store.rows.find(row=>row[field]===value),delete:async()=>{store.rows=store.rows.filter(row=>row[field]!==value)}})}),
      delete:async(id:string)=>{store.rows=store.rows.filter(row=>row.id!==id)},
      clear:async()=>{store.rows=[]},
    },
    transaction:async(...args:unknown[])=>(args[args.length-1] as ()=>Promise<void>)(),
    accounts:{
      toArray:async()=>[...store.accounts],
      put:async(acc:Account)=>{const index=store.accounts.findIndex(item=>item.id===acc.id);if(index<0)store.accounts.push(acc);else store.accounts[index]=acc},
      bulkAdd:async(accs:Account[])=>{store.accounts.push(...accs)},
      delete:async(id:string)=>{store.accounts=store.accounts.filter(item=>item.id!==id)},
      clear:async()=>{store.accounts=[]},
    },
    settings:{
      toArray:async()=>Object.entries(store.settingsData).map(([key,row])=>({key,value:(row as {value?:unknown})?.value??row})),
      get:async(key:string)=>store.settingsData[key],
      put:async(row:{key:string;value:unknown})=>{store.settings(row);store.settingsData[row.key]=row},
      bulkPut:async(rows:{key:string;value:unknown}[])=>{for(const row of rows){store.settings(row);store.settingsData[row.key]=row}},
      delete:async(key:string)=>{delete store.settingsData[key]},
      clear:async()=>{store.settingsData={}},
    },
  },
  preferences:async()=>store.prefs,
  clearDashboardData:async()=>{},
}));
import App from '../App';

beforeEach(()=>{localStorage.clear();vi.stubGlobal('confirm',vi.fn(()=>true));store.rows=[];store.accounts=[];store.settingsData={};store.prefs={currency:'INR',weekStartsMonday:true,monthlyBudget:0,largeExpenseAlert:10000};store.add.mockClear();store.put.mockClear();store.settings.mockClear()});
afterEach(()=>cleanup());

describe('group split app wiring',()=>{
  it('saves a split through the app and persists Paid updates',async()=>{
    render(<App/>);
    await screen.findByText('Good afternoon');
    fireEvent.click(screen.getByRole('button',{name:'Group splits'}));
    fireEvent.change(screen.getByLabelText('Bill / comments'),{target:{value:'Test dinner'}});
    fireEvent.change(screen.getByLabelText('Total amount before GST'),{target:{value:'100'}});
    fireEvent.click(screen.getByRole('button',{name:'＋ Add person'}));
    fireEvent.change(screen.getByLabelText('Person 2'),{target:{value:'__create__'}});
    fireEvent.change(screen.getByPlaceholderText('New person name'),{target:{value:'Asha'}});
    fireEvent.click(screen.getByText('Add'));
    await waitFor(()=>expect((screen.getByLabelText('Person 2') as HTMLSelectElement).value).toBe('Asha'));
    fireEvent.click(screen.getByText('Save group split'));
    const title=await screen.findByText('Test dinner');
    expect(store.add).toHaveBeenCalledTimes(1);
    expect(store.rows[0]).toMatchObject({description:'Test dinner',amount:105,subtotal:100,gstRate:5,gstAmount:5,splitShares:[{name:'Me',baseAmount:50,gstAmount:2.5,amount:52.5,paid:true},{name:'Asha',baseAmount:50,gstAmount:2.5,amount:52.5,paid:false}]});
    const card=title.closest('.split-card') as HTMLElement;
    const paid=within(card).getByRole('checkbox',{name:'Paid Asha'});
    fireEvent.click(paid);
    await waitFor(()=>expect(store.put).toHaveBeenCalledTimes(1));
    expect(store.rows.some(r=>r.type==='refund'&&r.splitPerson==='Asha'&&r.amount===52.5)).toBe(true);
    expect(within(card).getByText('Still owed 0.00')).toBeTruthy();
    fireEvent.click(paid);
    await waitFor(()=>expect(store.put).toHaveBeenCalledTimes(2));
    expect(store.rows.some(r=>r.type==='refund'&&r.splitPerson==='Asha')).toBe(false);
    expect(within(card).getByText('Due 52.50')).toBeTruthy();
  });

  it('deletes a split and its linked repayment rows through the app',async()=>{
    store.rows=[
      {id:'split-delete',splitGroupId:'split-delete',date:'2026-12-08',type:'expense',amount:100,description:'Delete dinner',merchant:'Delete dinner',category:'Food',account:'Cash',payment:'Cash',reviewed:false,splitShares:[{name:'Me',amount:50,paid:true,paidBy:'Me'},{name:'Asha',amount:50,paid:false,paidBy:'Me'}]},
      {id:'refund-delete',splitGroupId:'split-delete',splitPerson:'Asha',date:'2026-12-09',type:'refund',amount:20,description:'Asha refund',merchant:'Asha',category:'Food',account:'Cash',payment:'Cash',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');
    fireEvent.click(screen.getByRole('button',{name:'Group splits'}));
    fireEvent.click(await screen.findByRole('button',{name:'Delete split Delete dinner'}));
    await waitFor(()=>expect(store.rows).toHaveLength(0));
  });

  it('omits Income, Categories, Budgets, Analytics, and Savings goals from the left navigation panel',async()=>{
    render(<App/>);
    await screen.findByText('Good afternoon');
    for(const hidden of ['Income','Categories','Budgets','Analytics','Savings goals']){
      expect(screen.queryByRole('button',{name:hidden})).toBeNull();
    }
    for(const visible of ['Overview','Accounts & cards','Recurring payments','Reports','Group splits','Settings']){
      expect(screen.getByRole('button',{name:visible})).toBeTruthy();
    }
  });

  it('creates and persists a recurring payment schedule',async()=>{
    render(<App/>);
    await screen.findByText('Good afternoon');
    fireEvent.click(screen.getByRole('button',{name:'Recurring payments'}));
    fireEvent.change(screen.getByPlaceholderText('Internet bill'),{target:{value:'Internet'}});
    fireEvent.change(screen.getByPlaceholderText('1200'),{target:{value:'1500'}});
    fireEvent.click(screen.getByRole('button',{name:'Add schedule'}));
    await waitFor(()=>expect(store.settings).toHaveBeenCalledWith(expect.objectContaining({key:'recurringPayments',value:[expect.objectContaining({name:'Internet',amount:1500,day:1,active:true})]})));
    expect(screen.getByText('Internet')).toBeTruthy();
    const paid=screen.getByRole('checkbox',{name:'Paid Internet'});
    fireEvent.click(paid);
    const month=new Date();
    const paidMonth=`${month.getFullYear()}-${String(month.getMonth()+1).padStart(2,'0')}`;
    await waitFor(()=>expect(store.settings).toHaveBeenLastCalledWith(expect.objectContaining({key:'recurringPayments',value:[expect.objectContaining({name:'Internet',paidMonth})]})));
    expect((paid as HTMLInputElement).checked).toBe(true);
    fireEvent.click(paid);
    await waitFor(()=>expect(store.settings).toHaveBeenLastCalledWith(expect.objectContaining({key:'recurringPayments',value:[expect.objectContaining({name:'Internet',paidMonth:undefined})]})));
    expect((paid as HTMLInputElement).checked).toBe(false);
  });

  it('saves monthly budget in Settings',async()=>{
    render(<App/>);
    await screen.findByText('Good afternoon');
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.change(screen.getByLabelText('Monthly budget'),{target:{value:'50000'}});
    fireEvent.click(screen.getByRole('button',{name:'Save settings'}));
    await waitFor(()=>expect(store.settings).toHaveBeenCalledWith(expect.objectContaining({key:'preferences',value:expect.objectContaining({monthlyBudget:50000})})));
  });

  it('opens the matching transactions when an overview tile is selected',async()=>{
    store.rows=[{id:'tile-1',date:'2026-12-08',type:'expense',amount:250,description:'Lunch',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',person:'Me',reviewed:false}];
    render(<App/>);
    await screen.findByText('Good afternoon');
    fireEvent.click(screen.getByRole('button',{name:/Spent this month/}));
    expect(await screen.findByText('Expenses this month')).toBeTruthy();
    expect(screen.getByText('Lunch')).toBeTruthy();
  });

  it('shows an overview alert when monthly spending reaches 80% of budget',async()=>{
    store.prefs.monthlyBudget=1000;
    store.rows=[{id:'budget-alert',date:'2026-12-08',type:'expense',amount:850,description:'Supplies',merchant:'Store',category:'Shopping',account:'Cash',payment:'Cash',reviewed:false}];
    render(<App/>);
    await screen.findByText('Good afternoon');
    expect(screen.getByText(/85% of monthly limit used/)).toBeTruthy();
  });

  it('sorts Transactions in descending date and entry time order with the last entered transaction first',async()=>{
    store.rows=[
      {id:'tx-day-earlier',date:'2026-12-08',createdAt:'2026-12-08T18:00:00Z',type:'expense',amount:100,description:'Yesterday dinner',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',reviewed:false},
      {id:'tx-today-older',date:'2026-12-09',createdAt:'2026-12-09T08:00:00Z',type:'expense',amount:50,description:'Morning coffee',merchant:'Coffee Shop',category:'Food',account:'Cash',payment:'Cash',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');
    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    fireEvent.click(screen.getByRole('button',{name:/Add transaction/}));
    fireEvent.change(screen.getByLabelText('Date'),{target:{value:'2026-12-09'}});
    fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'120'}});
    fireEvent.change(screen.getByLabelText('Comments'),{target:{value:'First batch item'}});
    fireEvent.click(screen.getByText('＋ Add row'));
    fireEvent.change(screen.getAllByLabelText('Date')[1],{target:{value:'2026-12-09'}});
    fireEvent.change(screen.getAllByLabelText('Amount')[1],{target:{value:'200'}});
    fireEvent.change(screen.getAllByLabelText('Comments')[1],{target:{value:'Last entered item'}});
    fireEvent.click(screen.getByText('Save transactions'));
    await screen.findAllByText('Last entered item');
    const bodyRows=within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(bodyRows.map(r=>r.textContent)).toEqual([
      expect.stringContaining('Last entered item'),
      expect.stringContaining('First batch item'),
      expect.stringContaining('Morning coffee'),
      expect.stringContaining('Yesterday dinner'),
    ]);
  });

  it('supports add, edit, delete, full field mapping, and paid transaction sync for recurring transactions',async()=>{
    render(<App/>);
    await screen.findByText('Good afternoon');
    fireEvent.click(screen.getByRole('button',{name:'Recurring payments'}));

    fireEvent.change(screen.getByLabelText('Recurring name'),{target:{value:'Rent'}});
    fireEvent.change(screen.getByLabelText('Recurring amount'),{target:{value:'15000'}});
    fireEvent.change(screen.getByLabelText('Recurring day of month'),{target:{value:'5'}});
    fireEvent.change(screen.getByLabelText('Recurring type'),{target:{value:'expense'}});
    fireEvent.change(screen.getByLabelText('Recurring category'),{target:{value:'Rent'}});
    fireEvent.change(screen.getByLabelText('Recurring payment method'),{target:{value:'UPI_GPAY'}});
    fireEvent.change(screen.getByLabelText('Recurring comments'),{target:{value:'Flat rent'}});
    fireEvent.click(screen.getByRole('button',{name:'Add schedule'}));
    await screen.findByRole('button',{name:'Edit recurring Rent'});

    fireEvent.click(screen.getByRole('button',{name:'Edit recurring Rent'}));
    fireEvent.change(screen.getByLabelText('Recurring amount'),{target:{value:'16000'}});
    fireEvent.click(screen.getByRole('button',{name:'Save changes'}));
    await screen.findByText(/₹16,000/);

    const paid=screen.getByRole('checkbox',{name:'Paid Rent'});
    fireEvent.click(paid);
    await waitFor(()=>expect(store.rows).toHaveLength(1));
    expect(store.rows[0]).toMatchObject({amount:16000,category:'Rent',payment:'UPI_GPAY',description:'Flat rent',type:'expense'});

    fireEvent.click(paid);
    await waitFor(()=>expect(store.rows).toHaveLength(0));

    fireEvent.click(screen.getByRole('button',{name:'Delete recurring Rent'}));
    await waitFor(()=>expect(screen.queryByRole('button',{name:'Edit recurring Rent'})).toBeNull());
  });

  it('creates a new transaction when marking paid in a new month even with a prior paidTransactionId',async()=>{
    store.settingsData.recurringPayments={key:'recurringPayments',value:[{id:'rec-1',name:'Gym',amount:1200,day:1,category:'Health',account:'Cash',payment:'Cash',active:true,paidMonth:'2026-11',paidTransactionId:'old-nov-tx'}]};
    render(<App/>);
    await screen.findByText('Good afternoon');
    fireEvent.click(screen.getByRole('button',{name:'Recurring payments'}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Paid Gym'}));
    await waitFor(()=>expect(store.rows).toHaveLength(1));
    expect(store.rows[0]).toMatchObject({merchant:'Gym',amount:1200,category:'Health'});
  });

  it('adds, edits, moves, and deletes manual overview tiles and persists tile order',async()=>{
    store.rows=[{id:'exp-tile',date:'2026-12-08',type:'expense',amount:100,description:'Coffee',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',reviewed:false}];
    render(<App/>);
    await screen.findByText('Good afternoon');
    fireEvent.click(screen.getByRole('button',{name:'Add / edit tiles'}));
    fireEvent.change(screen.getByLabelText('Custom tile name'),{target:{value:'Cash wallet'}});
    fireEvent.change(screen.getByLabelText('Custom tile amount'),{target:{value:'3500'}});
    fireEvent.click(screen.getByRole('button',{name:'Add tile'}));
    await screen.findAllByText('₹3,500');

    fireEvent.click(screen.getByRole('button',{name:'Edit Cash wallet'}));
    fireEvent.change(screen.getByLabelText('Custom tile amount'),{target:{value:'4000'}});
    fireEvent.click(screen.getByRole('button',{name:'Save tile'}));
    await screen.findAllByText('₹4,000');

    fireEvent.click(screen.getByRole('button',{name:'Move tiles'}));
    fireEvent.click(screen.getByRole('button',{name:'Move Cash wallet earlier'}));
    await waitFor(()=>expect(store.settings).toHaveBeenCalledWith(expect.objectContaining({key:'overviewTileOrder'})));

    fireEvent.click(screen.getByRole('button',{name:'Delete Cash wallet'}));
    await waitFor(()=>expect(screen.queryByText('₹4,000')).toBeNull());
  });

  it('renders Reports cleanly including empty states',async()=>{
    render(<App/>);
    await screen.findByText('Good afternoon');
    fireEvent.click(screen.getByRole('button',{name:'Reports'}));
    expect(await screen.findByText('Monthly cash flow')).toBeTruthy();
    expect(screen.getByText('No transactions recorded yet.')).toBeTruthy();
  });

  it('removes Total income and Credit outstanding tiles, shows Amount they owe me, and updates Next upcoming payment when paid',async()=>{
    store.rows=[
      {id:'split-owe',splitGroupId:'split-owe',date:'2026-12-08',type:'expense',amount:300,description:'Team lunch',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',reviewed:false,splitShares:[{name:'Me',amount:150,paid:true,paidBy:'Me'},{name:'Asha',amount:150,paid:false,paidBy:'Me'}]},
    ];
    store.settingsData.recurringPayments={key:'recurringPayments',value:[
      {id:'rec-1',name:'Internet',amount:999,day:10,category:'Bills',account:'Cash',payment:'Cash',active:true},
      {id:'rec-2',name:'Phone',amount:499,day:20,category:'Bills',account:'Cash',payment:'Cash',active:true},
    ]};
    render(<App/>);
    await screen.findByText('Good afternoon');

    expect(screen.queryByText('Total income')).toBeNull();
    expect(screen.queryByText('Credit outstanding')).toBeNull();
    const theyOweTile=screen.getByRole('button',{name:/Amount they owe me/});
    expect(theyOweTile.textContent).toContain('₹150');
    expect(theyOweTile.textContent).toContain('Available');
    expect(theyOweTile.textContent).toContain('Spent');
    expect(theyOweTile.textContent).toContain('Balance');
    expect(theyOweTile.textContent).toContain('Txns');

    expect(screen.getByRole('button',{name:/Next upcoming payment: Internet/})).toBeTruthy();

    fireEvent.click(screen.getByRole('button',{name:'Recurring payments'}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Paid Internet'}));
    await waitFor(()=>expect(store.rows.some(r=>r.recurringPaymentId==='rec-1')).toBe(true));

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.queryByRole('button',{name:/Next upcoming payment: Internet/})).toBeNull();
    expect(screen.getByRole('button',{name:/Next upcoming payment: Phone/})).toBeTruthy();
  });

  it('removes Available balance tile, shows Budget/Spent on Spent this month without ICICI_SalaryAccount available amount, creates sorted person tiles, and tracks Extra transactions',async()=>{
    store.prefs.monthlyBudget=25000;
    store.accounts=[{id:'icici-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:10000}];
    store.settingsData.customOptions={key:'customOptions',value:{person:['Ravi','ZeroPerson']}};
    store.rows=[
      {id:'sal-prev',date:'2026-11-25',type:'expense',amount:2000,description:'Nov expense',merchant:'Shop',category:'Other',account:'ICICI_SalaryAccount',payment:'UPI',reviewed:false},
      {id:'sal-inc',date:'2026-12-01',type:'income',amount:50000,description:'December salary',merchant:'Employer',category:'Salary',account:'ICICI_SalaryAccount',payment:'Bank transfer',reviewed:false},
      {id:'exp-1',date:'2026-12-08',type:'expense',amount:3000,description:'Rent share',merchant:'Landlord',category:'Rent',account:'ICICI_SalaryAccount',payment:'UPI',reviewed:false},
      {id:'owe-asha',date:'2026-12-08',type:'expense',amount:100,description:'Asha coffee',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',person:'Asha',reviewed:false},
      {id:'owe-sherin',date:'2026-12-08',type:'expense',amount:500,description:'Sherin dinner',merchant:'Bistro',category:'Food',account:'Cash',payment:'Cash',person:'Sherin',reviewed:false},
      {id:'they-ravi',date:'2026-12-08',type:'transfer',amount:250,description:'Ravi repayment',merchant:'Ravi',category:'Other',account:'Cash',payment:'Cash',person:'Ravi',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    expect(screen.queryByRole('button',{name:/Available balance/})).toBeNull();
    const spentTile=screen.getByRole('button',{name:/Spent this month/});
    expect(spentTile.textContent).toContain('Budget / Spent this month: ₹25,000 / ₹3,600');
    expect(spentTile.textContent).not.toContain('ICICI_SalaryAccount available');
    expect(spentTile.textContent).toContain('₹3,600');

    const personButtons=Array.from(document.querySelectorAll('.person-balance-tile'));
    expect(personButtons.map(b=>b.textContent)).toEqual([
      expect.stringContaining('Sherin'),
      expect.stringContaining('Asha'),
      expect.stringContaining('Ravi'),
    ]);
    expect(personButtons.some(b=>b.textContent?.includes('ZeroPerson'))).toBe(false);
    expect(personButtons[0].querySelector('.amount-owe-red')?.textContent).toBe('₹500');
    expect(personButtons[2].querySelector('.amount-owed-green')?.textContent).toBe('₹250');

    fireEvent.click(personButtons[0]);
    expect(await screen.findByRole('dialog',{name:'Sherin · transactions'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Close details'}));

    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Extra Sherin dinner'}));
    await waitFor(()=>expect(store.rows.find(r=>r.id==='exp-1'||r.id==='owe-sherin')?.extra||store.rows.find(r=>r.id==='owe-sherin')?.extra).toBe(true));

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    const extraTile=screen.getByRole('button',{name:/Unplanned Expenses/});
    expect(extraTile.textContent).toContain('₹500');
    expect(extraTile.textContent).toContain('1 unplanned transaction');
    expect(extraTile.textContent).not.toContain('Not in plan');
    expect(extraTile.textContent).not.toContain('Available');
    expect(extraTile.textContent).not.toContain('Balance');
    fireEvent.click(extraTile);
    expect(await screen.findByRole('dialog',{name:'Unplanned Expenses'})).toBeTruthy();
  });

  it('supports extended overview periods, account Tile toggle, dynamic Split-wise/Where it goes tiles, and Spending activity at top',async()=>{
    store.accounts=[
      {id:'acc-shown',name:'Visible Card',institution:'Bank',type:'debit',balance:5000,showTile:true},
      {id:'acc-hidden',name:'Hidden Wallet',institution:'Wallet',type:'wallet',balance:1000,showTile:false},
    ];
    store.rows=[
      {id:'g-split',splitGroupId:'g-split',date:'2026-12-08',type:'expense',amount:400,description:'Goa Trip',merchant:'Hotel',category:'Travel',account:'Visible Card',payment:'UPI',reviewed:false,splitShares:[{name:'Me',amount:200,paid:true,paidBy:'Me'},{name:'Asha',amount:200,paid:false,paidBy:'Me'}]},
      {id:'yest-exp',date:'2026-12-08',type:'expense',amount:120,description:'Yesterday snack',merchant:'Bakery',category:'Food',account:'Visible Card',payment:'Cash',reviewed:false},
      {id:'nov-exp',date:'2026-11-15',type:'expense',amount:900,description:'November bill',merchant:'Power',category:'Bills',account:'Visible Card',payment:'UPI',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    expect((screen.getByRole('button',{name:'This month'}).className)).toContain('selected');
    for(const period of ['Today','Yesterday','This week','Last week','This month','Last month','Custom']){
      expect(screen.getByRole('button',{name:period})).toBeTruthy();
    }

    expect(screen.getByRole('button',{name:/Visible Card/})).toBeTruthy();
    expect(screen.queryByRole('button',{name:/Hidden Wallet/})).toBeNull();

    const chartPanel=document.querySelector('.trend-panel-top') as HTMLElement;
    const mainGrid=document.querySelector('.stat-grid') as HTMLElement;
    expect(chartPanel.compareDocumentPosition(mainGrid)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const splitTile=screen.getByRole('button',{name:/Split Goa Trip/});
    expect(splitTile.textContent).toContain('₹200');
    fireEvent.click(splitTile);
    expect(await screen.findByRole('dialog',{name:'Goa Trip · split transactions'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Close details'}));

    const foodTile=screen.getByRole('button',{name:/Category Food/});
    expect(foodTile.textContent).toContain('₹120');
    fireEvent.click(foodTile);
    expect(await screen.findByRole('dialog',{name:'Food · this month'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Close details'}));

    fireEvent.click(screen.getByRole('button',{name:'Last month'}));
    expect(screen.getByRole('button',{name:/Category Bills/}).textContent).toContain('₹900');

    fireEvent.click(screen.getByRole('button',{name:'Custom'}));
    fireEvent.change(screen.getByLabelText('Period start date'),{target:{value:'2026-12-08'}});
    fireEvent.change(screen.getByLabelText('Period end date'),{target:{value:'2026-12-08'}});
    expect(screen.getByRole('button',{name:/Spent 2026-12-08 – 2026-12-08/}).textContent).toContain('₹520');
  });

  it('supports Writeoff across normal transactions, Group splits, and Recurring payments and updates balances on check/uncheck',async()=>{
    store.accounts=[{id:'cash-1',name:'Cash',institution:'Wallet',type:'cash',balance:1000}];
    store.rows=[
      {id:'norm-1',date:'2026-12-09',type:'expense',amount:50,description:'Small snack',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',person:'Ravi',reviewed:false},
      {id:'split-wo',splitGroupId:'split-wo',date:'2026-12-08',type:'expense',amount:200,description:'Tea Split',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',reviewed:false,splitShares:[{name:'Me',amount:100,paid:true,paidBy:'Me'},{name:'Asha',amount:100,paid:false,paidBy:'Me'}]},
    ];
    store.settingsData.recurringPayments={key:'recurringPayments',value:[
      {id:'rec-wo',name:'Small Fee',amount:25,day:12,category:'Bills',account:'Cash',payment:'Cash',active:true},
    ]};
    render(<App/>);
    await screen.findByText('Good afternoon');

    expect(screen.getByRole('button',{name:/Amount they owe me/}).textContent).toContain('₹100');
    expect(screen.getByRole('button',{name:/Amounts you owe people/}).textContent).toContain('₹50');

    // 1. Normal transaction writeoff
    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    const normWriteoff=await screen.findByRole('checkbox',{name:'Writeoff Small snack'});
    fireEvent.click(normWriteoff);
    await waitFor(()=>expect(store.rows.some(r=>r.writeOffOfTransactionId==='norm-1')).toBe(true));

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.queryByRole('button',{name:/Amounts you owe people/})).toBeNull();

    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Writeoff Small snack'}));
    await waitFor(()=>expect(store.rows.some(r=>r.writeOffOfTransactionId==='norm-1')).toBe(false));

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.getByRole('button',{name:/Amounts you owe people/}).textContent).toContain('₹50');

    // 2. Group split writeoff
    fireEvent.click(screen.getByRole('button',{name:'Group splits'}));
    const splitWriteoff=await screen.findByRole('checkbox',{name:'Writeoff Asha'});
    fireEvent.click(splitWriteoff);
    await waitFor(()=>expect(store.rows.some(r=>r.description==='Writeoff · Asha · Tea Split')).toBe(true));
    expect(screen.getByText('Written off')).toBeTruthy();

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.getByRole('button',{name:/Amount they owe me/}).textContent).toContain('₹0');
    // Account balance must remain unchanged when written off, and person tile shows Writeoff sum
    expect(screen.getByRole('button',{name:/^Cash:/}).textContent).toContain('₹750');
    const ashaTile=Array.from(document.querySelectorAll('.person-balance-tile')).find(el=>el.textContent?.includes('Asha'));
    expect(ashaTile?.textContent).toContain('Writeoff');
    expect(ashaTile?.textContent).toContain('₹100');

    fireEvent.click(screen.getByRole('button',{name:'Group splits'}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Writeoff Asha'}));
    await waitFor(()=>expect(store.rows.some(r=>r.description==='Writeoff · Asha · Tea Split')).toBe(false));

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.getByRole('button',{name:/Amount they owe me/}).textContent).toContain('₹100');

    // 3. Recurring payment writeoff
    fireEvent.click(screen.getByRole('button',{name:'Recurring payments'}));
    const recWriteoff=await screen.findByRole('checkbox',{name:'Writeoff Small Fee'});
    fireEvent.click(recWriteoff);
    await waitFor(()=>expect(store.rows.some(r=>r.recurringPaymentId==='rec-wo'&&r.description==='Writeoff · Small Fee')).toBe(true));

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.queryByRole('button',{name:/Next upcoming payment/})).toBeNull();

    fireEvent.click(screen.getByRole('button',{name:'Recurring payments'}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Writeoff Small Fee'}));
    await waitFor(()=>expect(store.rows.some(r=>r.recurringPaymentId==='rec-wo')).toBe(false));

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    const upcomingTile=screen.getByRole('button',{name:/Next upcoming payment: Small Fee/});
    expect(upcomingTile).toBeTruthy();
    expect(upcomingTile.textContent).not.toContain('Available');
    expect(upcomingTile.textContent).not.toContain('Spent');
    expect(upcomingTile.textContent).not.toContain('Balance');

    const spentTile=screen.getByRole('button',{name:/Spent this month/});
    expect(spentTile.querySelector('.tile-metrics')).toBeNull();
    const txTile=screen.getByRole('button',{name:/Transactions this month/});
    expect(txTile.querySelector('.tile-metrics')).toBeNull();
    const categoryFood=screen.getByRole('button',{name:/Category Food/});
    expect(categoryFood.querySelector('.tile-metrics')).toBeNull();
  });

  it('alerts credit card bill due within 5 days and pays/unpays via ICICI_SalaryAccount expense and credit card income',async()=>{
    const todayDate=new Date();
    const dueSoon=new Date(todayDate.getTime()+2*86400000).getDate();
    store.accounts=[
      {id:'sal-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:20000},
      {id:'cc-1',name:'HDFC Visa',institution:'HDFC',type:'credit',balance:50000,limit:50000,billDueDay:dueSoon},
    ];
    store.rows=[
      {id:'cc-spend',date:'2026-12-08',type:'expense',amount:4000,description:'Shopping',merchant:'Mall',category:'Shopping',account:'HDFC Visa',payment:'Credit card',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    const ccCard=document.querySelector('.credit-due-urgent') as HTMLElement;
    expect(ccCard).toBeTruthy();
    expect(ccCard.textContent).toContain('2 days left');
    const amountInput=screen.getByLabelText('HDFC Visa bill payment amount') as HTMLInputElement;
    expect(amountInput.value).toBe('4000');

    const payCheckbox=screen.getByRole('checkbox',{name:'Pay HDFC Visa bill'});
    fireEvent.click(payCheckbox);
    await waitFor(()=>expect(store.rows.some(r=>r.account==='ICICI_SalaryAccount'&&r.type==='expense'&&r.amount===4000)).toBe(true));
    expect(store.rows.some(r=>r.account==='HDFC Visa'&&r.type==='income'&&r.amount===4000)).toBe(true);
    expect(screen.getByRole('button',{name:/^ICICI_SalaryAccount:/}).textContent).toContain('₹16,000');
    expect(screen.getByRole('button',{name:/^HDFC Visa:/}).textContent).toContain('₹50,000');
    expect(document.querySelector('.credit-due-urgent')).toBeNull();

    // Unchecking removes both linked transactions and restores balances
    fireEvent.click(screen.getByRole('checkbox',{name:'Pay HDFC Visa bill'}));
    await waitFor(()=>expect(store.rows.some(r=>r.account==='ICICI_SalaryAccount'&&r.type==='expense'&&r.amount===4000)).toBe(false));
    expect(store.rows.some(r=>r.account==='HDFC Visa'&&r.type==='income'&&r.amount===4000)).toBe(false);
    expect(screen.getByRole('button',{name:/^ICICI_SalaryAccount:/}).textContent).toContain('₹20,000');
    expect(screen.getByRole('button',{name:/^HDFC Visa:/}).textContent).toContain('₹46,000');
  });

  it('hides all-zero tiles and only shows tiles with at least one non-zero amount field',async()=>{
    store.accounts=[{id:'zero-acc',name:'Empty Card',institution:'Bank',type:'debit',balance:0}];
    store.settingsData.manualOverviewTiles={key:'manualOverviewTiles',value:[{id:'m-zero',title:'Zero Manual',amount:0,available:0,spent:0,transactions:0},{id:'m-non',title:'Savings Pot',amount:500,available:500,spent:0,transactions:1}]};
    render(<App/>);
    await screen.findByText('Good afternoon');

    expect(screen.queryByRole('button',{name:/Empty Card/})).toBeNull();
    expect(screen.queryByRole('button',{name:/Spent this month/})).toBeNull();
    expect(screen.queryByRole('button',{name:/Unplanned Expenses/})).toBeNull();
    expect(screen.queryByRole('button',{name:/Amounts you owe people/})).toBeNull();
    expect(screen.queryByRole('button',{name:/Amount they owe me/})).toBeNull();
    expect(screen.queryByText('Zero Manual')).toBeNull();
    expect(screen.getByText('Savings Pot')).toBeTruthy();
  });

  it('supports one-click partial and full person settlement and triggers non-blocking auto backup',async()=>{
    store.accounts=[{id:'sal-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:10000}];
    store.rows=[
      {id:'split-ravi',splitGroupId:'split-ravi',date:'2026-12-08',type:'expense',amount:400,description:'Dinner',merchant:'Bistro',category:'Food',account:'ICICI_SalaryAccount',payment:'UPI',reviewed:false,splitShares:[{name:'Me',amount:200,paid:false,paidBy:'Ravi'},{name:'Ravi',amount:200,paid:true,paidBy:'Ravi'}]},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    fireEvent.click(screen.getByRole('button',{name:'Settle Ravi'}));
    const dialog=await screen.findByRole('dialog',{name:'Settle with Ravi'});
    expect((within(dialog).getByLabelText('Settlement amount') as HTMLInputElement).value).toBe('200');

    // Partial settlement (100 of 200)
    fireEvent.click(within(dialog).getByRole('button',{name:'50%'}));
    expect((within(dialog).getByLabelText('Settlement amount') as HTMLInputElement).value).toBe('100');
    fireEvent.click(within(dialog).getByRole('button',{name:'Confirm settle'}));

    await waitFor(()=>expect(store.rows.some(r=>r.splitGroupId==='split-ravi'&&r.type==='expense'&&r.amount===100)).toBe(true));
    const raviTile=Array.from(document.querySelectorAll('.person-balance-tile')).find(el=>el.textContent?.includes('Ravi'));
    expect(raviTile?.querySelector('.amount-owe-red')?.textContent).toBe('₹100');

    // Full remaining settlement (100)
    fireEvent.click(screen.getByRole('button',{name:'Settle Ravi'}));
    const dialog2=await screen.findByRole('dialog',{name:'Settle with Ravi'});
    expect((within(dialog2).getByLabelText('Settlement amount') as HTMLInputElement).value).toBe('100');
    fireEvent.click(within(dialog2).getByRole('button',{name:'Confirm settle'}));

    await waitFor(()=>expect(store.rows.filter(r=>r.splitGroupId==='split-ravi'&&r.type==='expense'&&r.amount===100)).toHaveLength(2));
    // Once all balances/metrics are settled? Note split settled & balance remain in totals (Available 200, Spent 200, Balance 0), Settle button hides when iOwe & theyOwe are 0
    expect(screen.queryByRole('button',{name:'Settle Ravi'})).toBeNull();

    // Auto-backup runs asynchronously without blocking UI
    await waitFor(()=>expect(localStorage.getItem(AUTO_BACKUP_STORAGE_KEY)).toBeTruthy(),{timeout:2500});
    const backup=JSON.parse(localStorage.getItem(AUTO_BACKUP_STORAGE_KEY)||'{}');
    expect(backup.transactions.length).toBe(3);

    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    expect(await screen.findByText(/Auto-backup & restore/)).toBeTruthy();
  });

  it('masks and reveals Balance, Available, Spent, and All amounts across tiles via Settings Private section',async()=>{
    store.accounts=[{id:'sal-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:10000}];
    store.rows=[
      {id:'split-priv',splitGroupId:'split-priv',date:'2026-12-08',type:'expense',amount:500,description:'Dinner',merchant:'Bistro',category:'Food',account:'ICICI_SalaryAccount',payment:'UPI',extra:true,reviewed:false,splitShares:[{name:'Me',amount:250,paid:true,paidBy:'Me'},{name:'Asha',amount:250,paid:false,paidBy:'Me'}]},
      {id:'inc-priv',date:'2026-12-01',type:'income',amount:20000,description:'Bonus',merchant:'Employer',category:'Salary',account:'ICICI_SalaryAccount',payment:'Bank transfer',reviewed:false},
    ];
    store.settingsData.recurringPayments={key:'recurringPayments',value:[{id:'rec-p',name:'Rent',amount:8000,day:15,category:'Rent',account:'ICICI_SalaryAccount',payment:'UPI',active:true}]};
    render(<App/>);
    await screen.findByText('Good afternoon');

    // 1. Toggle Balance only
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    const privHeading=await screen.findByRole('heading',{name:'Private'});
    expect(privHeading).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox',{name:'Balance'}));
    fireEvent.click(screen.getByRole('button',{name:'Overview'}));

    const accTileBal=screen.getByRole('button',{name:/^ICICI_SalaryAccount:/});
    expect(accTileBal.querySelector('.tile-hero strong')?.textContent).toBe('******');
    expect(accTileBal.querySelector('.tile-metrics')?.textContent).toContain('Available₹30,000');
    expect(accTileBal.querySelector('.tile-metrics')?.textContent).toContain('Spent₹500');
    expect(screen.getByRole('button',{name:/Amount they owe me/}).querySelector('.tile-hero strong')?.textContent).toBe('******');
    expect(screen.getByRole('button',{name:/Split Dinner/}).querySelector('strong')?.textContent).toBe('******');

    // Uncheck Balance -> real values restored, then toggle Available
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'Balance'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'Available'}));
    fireEvent.click(screen.getByRole('button',{name:'Overview'}));

    const accTileAvail=screen.getByRole('button',{name:/^ICICI_SalaryAccount:/});
    expect(accTileAvail.querySelector('.tile-hero strong')?.textContent).toBe('₹29,500');
    expect(accTileAvail.querySelector('.tile-metrics')?.textContent).toContain('Available******');
    expect(screen.getByRole('button',{name:/Spent this month/}).textContent).toContain('Budget / Spent this month');

    // Uncheck Available, then toggle Spent
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'Available'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'Spent'}));
    fireEvent.click(screen.getByRole('button',{name:'Overview'}));

    const accTileSpent=screen.getByRole('button',{name:/^ICICI_SalaryAccount:/});
    expect(accTileSpent.querySelector('.tile-metrics')?.textContent).toContain('Available₹30,000');
    expect(accTileSpent.querySelector('.tile-metrics')?.textContent).toContain('Spent******');
    expect(screen.getByRole('button',{name:/Spent this month/}).querySelector('strong')?.textContent).toBe('******');
    expect(screen.getByRole('button',{name:/Unplanned Expenses/}).querySelector('strong')?.textContent).toBe('******');
    expect(screen.getByRole('button',{name:/Category Food/}).querySelector('strong')?.textContent).toBe('******');

    // Spent also masks expense amounts in Transactions table while keeping income visible
    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    const dinnerRowSpent=screen.getByText('Dinner').closest('tr') as HTMLElement;
    const bonusRowSpent=screen.getByText('Bonus').closest('tr') as HTMLElement;
    expect(dinnerRowSpent.querySelector('td.amount')?.textContent).toBe('******');
    expect(bonusRowSpent.querySelector('td.amount')?.textContent).toBe('+₹20,000');

    // Toggle All -> masks every amount field across all tiles AND all Transactions rows
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'All'}));
    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    expect((screen.getByText('Dinner').closest('tr') as HTMLElement).querySelector('td.amount')?.textContent).toBe('******');
    expect((screen.getByText('Bonus').closest('tr') as HTMLElement).querySelector('td.amount')?.textContent).toBe('******');

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.getByRole('button',{name:/Next upcoming payment: Rent/}).querySelector('.upcoming-hero strong')?.textContent).toBe('******');
    const ashaTile=Array.from(document.querySelectorAll('.person-balance-tile')).find(el=>el.textContent?.includes('Asha'));
    expect(ashaTile?.querySelector('.amount-owed-green')?.textContent).toBe('******');
    expect(ashaTile?.querySelector('.writeoff-metric b')?.textContent).toBe('******');

    // Uncheck All -> real values restored everywhere (Overview + Transactions)
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'All'}));
    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    expect((screen.getByText('Dinner').closest('tr') as HTMLElement).querySelector('td.amount')?.textContent).toBe('−₹500');
    expect((screen.getByText('Bonus').closest('tr') as HTMLElement).querySelector('td.amount')?.textContent).toBe('+₹20,000');

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.getByRole('button',{name:/^ICICI_SalaryAccount:/}).querySelector('.tile-hero strong')?.textContent).toBe('₹29,500');
    expect(screen.getByRole('button',{name:/Next upcoming payment: Rent/}).querySelector('.upcoming-hero strong')?.textContent).toBe('₹8,000');
  });

  it('uses ICICI_SalaryAccount for transactions created via Paid checkboxes across Transactions, Group splits, and Recurring payments',async()=>{
    store.accounts=[{id:'icici-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:20000}];
    store.rows=[
      {id:'tx-paid-src',date:'2026-12-08',type:'expense',amount:300,description:'Coffee with Ravi',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',person:'Ravi',reviewed:false},
      {id:'split-paid-src',splitGroupId:'split-paid-src',date:'2026-12-08',type:'expense',amount:400,description:'Cab split',merchant:'Uber',category:'Transport',account:'Cash',payment:'UPI',reviewed:false,splitShares:[{name:'Me',amount:200,paid:true,paidBy:'Me'},{name:'Asha',amount:200,paid:false,paidBy:'Me'}]},
    ];
    store.settingsData.recurringPayments={key:'recurringPayments',value:[{id:'rec-paid-src',name:'Fiber',amount:999,day:10,category:'Bills',account:'Cash',payment:'UPI',active:true}]};
    render(<App/>);
    await screen.findByText('Good afternoon');

    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Paid Coffee with Ravi'}));
    await waitFor(()=>expect(store.rows.some(r=>r.reverseOfTransactionId==='tx-paid-src')).toBe(true));
    expect(store.rows.find(r=>r.reverseOfTransactionId==='tx-paid-src')?.account).toBe('ICICI_SalaryAccount');

    fireEvent.click(screen.getByRole('button',{name:'Group splits'}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Paid Asha'}));
    await waitFor(()=>expect(store.rows.some(r=>r.splitGroupId==='split-paid-src'&&r.type==='refund')).toBe(true));
    expect(store.rows.find(r=>r.splitGroupId==='split-paid-src'&&r.type==='refund')?.account).toBe('ICICI_SalaryAccount');

    fireEvent.click(screen.getByRole('button',{name:'Recurring payments'}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Paid Fiber'}));
    await waitFor(()=>expect(store.rows.some(r=>r.recurringPaymentId==='rec-paid-src')).toBe(true));
    expect(store.rows.find(r=>r.recurringPaymentId==='rec-paid-src')?.account).toBe('ICICI_SalaryAccount');
  });

  it('reduces both ICICI_SalaryAccount balance and I owe amount when clicking Paid on a payable transaction',async()=>{
    store.accounts=[{id:'icici-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:1000}];
    store.rows=[
      {id:'owe-serin',date:'2026-12-09',type:'expense',amount:155.35,description:'Owe Serin',merchant:'Serin',category:'Food',account:'Cash',payment:'Cash',person:'Serin',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    expect(screen.getByRole('button',{name:/^ICICI_SalaryAccount:/}).textContent).toContain('₹1,000');
    expect(screen.getByRole('button',{name:/Amounts you owe people/}).textContent).toContain('₹155.35');
    expect(document.querySelector('.person-balance-tile')?.querySelector('.amount-owe-red')?.textContent).toBe('₹155.35');

    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Paid Owe Serin'}));
    await waitFor(()=>expect(store.rows.some(r=>r.reverseOfTransactionId==='owe-serin'&&r.type==='transfer')).toBe(true));

    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.getByRole('button',{name:/^ICICI_SalaryAccount:/}).textContent).toContain('₹844.65');
    expect(screen.queryByRole('button',{name:/Amounts you owe people/})).toBeNull();
    expect(Array.from(document.querySelectorAll('.person-balance-tile')).some(el=>el.textContent?.includes('Serin'))).toBe(false);
  });

  it('tracks off-balance Pending Receivables with dedicated tile, Private masking, and ICICI_SalaryAccount credit when Paid',async()=>{
    store.accounts=[{id:'icici-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:10000}];
    store.settingsData.customOptions={key:'customOptions',value:{person:['Serin']}};
    render(<App/>);
    await screen.findByText('Good afternoon');

    fireEvent.click(screen.getByRole('button',{name:'Add transaction'}));
    fireEvent.change(screen.getByLabelText('Type'),{target:{value:'transfer'}});
    fireEvent.change(screen.getByLabelText('Person'),{target:{value:'Serin'}});
    fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'1250'}});
    fireEvent.change(screen.getByLabelText('Account / card'),{target:{value:'ICICI_SalaryAccount'}});
    fireEvent.change(screen.getByLabelText('Comments'),{target:{value:'Event tickets advance'}});
    fireEvent.click(screen.getByRole('checkbox',{name:'Receivable (off-balance)'}));
    fireEvent.click(screen.getByRole('button',{name:'Save transactions'}));

    await waitFor(()=>expect(store.rows.some(r=>r.pendingReceivable&&r.amount===1250)).toBe(true));

    // Current account balance remains untouched (10,000), Pending Receivables tile appears with 1,250
    expect(screen.getByRole('button',{name:/^ICICI_SalaryAccount:/}).textContent).toContain('₹10,000');
    expect(screen.queryByRole('button',{name:/Spent this month/})).toBeNull();
    const recTile=screen.getByRole('button',{name:/Pending Receivables:/});
    expect(recTile.textContent).toContain('₹1,250');

    // Unpaid Pending Receivables are hidden from Transactions until marked Paid
    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    expect(screen.queryByText('Event tickets advance')).toBeNull();

    // Settings -> Private -> Pending Receivables masks both tile and Pending Receivables row as ******
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Pending Receivables'}));
    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.getByRole('button',{name:/Pending Receivables:/}).querySelector('strong')?.textContent).toBe('******');

    fireEvent.click(screen.getByRole('button',{name:/^Pending Receivables\s*\d*$/}));
    const row=screen.getAllByText('Event tickets advance')[0].closest('tr') as HTMLElement;
    expect(row.querySelector('td.amount')?.textContent).toBe('******');

    // Unchecking Private -> Pending Receivables reveals amount again
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'Pending Receivables'}));
    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.getByRole('button',{name:/Pending Receivables:/}).querySelector('strong')?.textContent).toBe('₹1,250');

    // Clicking tile opens drill-down and marking Paid credits ICICI_SalaryAccount, hides tile, removes from Pending Receivables, and includes in Transactions
    fireEvent.click(screen.getByRole('button',{name:/Pending Receivables:/}));
    const dialog=await screen.findByRole('dialog',{name:'Pending Receivables'});
    fireEvent.click(within(dialog).getByRole('checkbox',{name:'Paid Event tickets advance'}));
    await waitFor(()=>expect(store.rows.some(r=>r.type==='refund'&&r.amount===1250&&r.account==='ICICI_SalaryAccount')).toBe(true));
    fireEvent.click(screen.getByRole('button',{name:'Close details'}));

    expect(screen.getByRole('button',{name:/^ICICI_SalaryAccount:/}).textContent).toContain('₹11,250');
    expect(screen.queryByRole('button',{name:/Pending Receivables:/})).toBeNull();

    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    expect(screen.getAllByText('Event tickets advance').length).toBeGreaterThan(0);
  });

  it('shows only the selected person transactions when clicking a Person-wise balances tile',async()=>{
    store.rows=[
      {id:'grp-1',splitGroupId:'grp-1',date:'2026-12-08',type:'expense',amount:600,description:'Team Dinner',merchant:'Bistro',category:'Food',account:'ICICI_SalaryAccount',payment:'UPI',reviewed:false,splitShares:[{name:'Me',amount:200,paid:true,paidBy:'Me'},{name:'Serin',amount:200,paid:false,paidBy:'Me'},{name:'Asha',amount:200,paid:true,paidBy:'Me',paidTransactionId:'asha-refund'}]},
      {id:'asha-refund',splitGroupId:'grp-1',date:'2026-12-09',type:'refund',amount:200,description:'Asha paid · Team Dinner',merchant:'Asha',category:'Food',account:'ICICI_SalaryAccount',payment:'UPI',person:'Asha',splitPerson:'Asha',reviewed:false},
      {id:'ravi-exp',date:'2026-12-09',type:'expense',amount:100,description:'Ravi taxi',merchant:'Uber',category:'Transport',account:'Cash',payment:'Cash',person:'Ravi',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    const serinTile=Array.from(document.querySelectorAll('.person-balance-tile')).find(el=>el.textContent?.includes('Serin')) as HTMLElement;
    expect(serinTile).toBeTruthy();
    fireEvent.click(serinTile);

    const dialog=await screen.findByRole('dialog',{name:'Serin · transactions'});
    expect(within(dialog).getByText(/Team Dinner · Serin's share/)).toBeTruthy();
    expect(dialog.textContent).toContain('₹200');
    expect(dialog.textContent).not.toContain('₹600');
    expect(within(dialog).queryByText('Asha paid · Team Dinner')).toBeNull();
    expect(within(dialog).queryByText('Ravi taxi')).toBeNull();
  });

  it('downloads the complete functionality guide .md file from Settings',async()=>{
    const createUrl=vi.fn(()=>'blob:features-md');
    const revokeUrl=vi.fn();
    Object.defineProperty(URL,'createObjectURL',{configurable:true,value:createUrl});
    Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:revokeUrl});
    const clickSpy=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});

    render(<App/>);
    await screen.findByText('Good afternoon');

    fireEvent.click(screen.getByRole('button',{name:'Quick add transaction'}));
    expect(await screen.findByRole('dialog',{name:'Add transactions'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Cancel'}));

    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(await screen.findByRole('button',{name:'Download features guide (.md)'}));

    expect(createUrl).toHaveBeenCalledTimes(1);
    const firstArg=createUrl.mock.calls.at(0)?.at(0) as Blob|undefined;
    expect(firstArg).toBeInstanceOf(Blob);
    expect(firstArg?.type).toContain('text/markdown');
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toHaveBeenCalledWith('blob:features-md');
    clickSpy.mockRestore();
  });

  it('adds dynamic Merchant wise and Payment method tiles at the bottom and applies Settings Private masking',async()=>{
    store.rows=[
      {id:'mp-1',date:'2026-12-10',type:'expense',amount:400,description:'Coffee',merchant:'Cafe',category:'Food',account:'ICICI_SalaryAccount',payment:'UPI_GPAY',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    const merchantHeading=screen.getByRole('heading',{name:'Merchant wise'});
    const paymentHeading=screen.getByRole('heading',{name:'Payment method'});
    const whereHeading=screen.getByRole('heading',{name:'Where it goes'});
    expect(whereHeading.compareDocumentPosition(merchantHeading)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(merchantHeading.compareDocumentPosition(paymentHeading)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(screen.getByRole('button',{name:/Merchant Cafe:/}).textContent).toContain('₹400');
    expect(screen.getByRole('button',{name:/Payment method UPI_GPAY:/}).textContent).toContain('₹400');

    // Add a transaction with a new Merchant and new Payment method -> tiles appear automatically
    fireEvent.click(screen.getByRole('button',{name:'Add transaction'}));
    fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'850'}});
    fireEvent.change(screen.getByLabelText('Merchant'),{target:{value:'__create__'}});
    fireEvent.change(screen.getByPlaceholderText('New merchant'),{target:{value:'FreshMart'}});
    fireEvent.click(screen.getByText('Add'));
    await waitFor(()=>expect((screen.getByLabelText('Merchant') as HTMLSelectElement).value).toBe('FreshMart'));

    fireEvent.change(screen.getByLabelText('Payment method'),{target:{value:'__create__'}});
    fireEvent.change(screen.getByPlaceholderText('New method'),{target:{value:'Amex Pay'}});
    fireEvent.click(screen.getByText('Add'));
    await waitFor(()=>expect((screen.getByLabelText('Payment method') as HTMLSelectElement).value).toBe('Amex Pay'));

    fireEvent.click(screen.getByRole('button',{name:'Save transactions'}));
    await waitFor(()=>expect(screen.getByRole('button',{name:/Merchant FreshMart:/})).toBeTruthy());
    expect(screen.getByRole('button',{name:/Merchant FreshMart:/}).textContent).toContain('₹850');
    expect(screen.getByRole('button',{name:/Payment method Amex Pay:/}).textContent).toContain('₹850');

    // Clicking Merchant tile opens matching transactions
    fireEvent.click(screen.getByRole('button',{name:/Merchant FreshMart:/}));
    expect(await screen.findByRole('dialog',{name:/Merchant FreshMart/})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Close details'}));

    // Settings -> Private -> Spent masks Merchant wise and Payment method amounts as ******
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Spent'}));
    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.getByRole('button',{name:/Merchant FreshMart:/}).querySelector('strong')?.textContent).toBe('******');
    expect(screen.getByRole('button',{name:/Payment method Amex Pay:/}).querySelector('strong')?.textContent).toBe('******');

    // Unchecking restores real values
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'Spent'}));
    fireEvent.click(screen.getByRole('button',{name:'Overview'}));
    expect(screen.getByRole('button',{name:/Merchant FreshMart:/}).querySelector('strong')?.textContent).toBe('₹850');
    expect(screen.getByRole('button',{name:/Payment method Amex Pay:/}).querySelector('strong')?.textContent).toBe('₹850');
  });

  it('allows editing both I owe and They owe fields in Settle modal to pay partial or full net balance',async()=>{
    store.accounts=[{id:'icici-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:10000}];
    store.rows=[
      {id:'sp-owe',splitGroupId:'sp-owe',date:'2026-12-08',type:'expense',amount:1000,description:'Stay',merchant:'Hotel',category:'Travel',account:'Cash',payment:'Cash',reviewed:false,splitShares:[{name:'Me',amount:500,paid:false,paidBy:'Serin'},{name:'Serin',amount:500,paid:true,paidBy:'Serin'}]},
      {id:'sp-rec',splitGroupId:'sp-rec',date:'2026-12-09',type:'expense',amount:600,description:'Lunch',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',reviewed:false,splitShares:[{name:'Me',amount:300,paid:true,paidBy:'Me'},{name:'Serin',amount:300,paid:false,paidBy:'Me'}]},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    fireEvent.click(screen.getByRole('button',{name:'Settle Serin'}));
    const dialog=await screen.findByRole('dialog',{name:'Settle with Serin'});
    const iOweInput=within(dialog).getByLabelText('I owe settle amount') as HTMLInputElement;
    const theyOweInput=within(dialog).getByLabelText('They owe settle amount') as HTMLInputElement;
    const netBalanceInput=within(dialog).getByLabelText('Settlement amount') as HTMLInputElement;

    expect(iOweInput.value).toBe('500');
    expect(theyOweInput.value).toBe('300');
    expect(netBalanceInput.value).toBe('200');

    // Pay partial: edit I owe to 400 and keep They owe 300 -> net payable becomes 100
    fireEvent.change(iOweInput,{target:{value:'400'}});
    expect(netBalanceInput.value).toBe('100');
    fireEvent.click(within(dialog).getByRole('button',{name:'Confirm settle'}));

    await waitFor(()=>expect(screen.getByRole('button',{name:/^ICICI_SalaryAccount:/}).textContent).toContain('₹9,900'));
    const serinTile=Array.from(document.querySelectorAll('.person-balance-tile')).find(el=>el.textContent?.includes('Serin')) as HTMLElement;
    expect(serinTile.querySelector('.amount-owe-red')?.textContent).toBe('₹100');
    expect(serinTile.querySelector('.amount-owed-green')?.textContent).toBe('₹0');
  });

  it('allows editing a transaction directly from a tile drill-down dialog',async()=>{
    store.rows=[
      {id:'drill-edit-1',date:'2026-12-10',type:'expense',amount:250,description:'Book purchase',merchant:'Bookstore',category:'Shopping',account:'ICICI_SalaryAccount',payment:'UPI',person:'Me',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    fireEvent.click(screen.getByRole('button',{name:/Spent this month/}));
    const dialog=await screen.findByRole('dialog',{name:'Expenses this month'});
    expect(dialog.textContent).toContain('₹250 total');

    fireEvent.click(within(dialog).getByRole('button',{name:'Edit Book purchase'}));
    expect(await screen.findByText('Edit transaction')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'375'}});
    fireEvent.click(screen.getByRole('button',{name:'Save transactions'}));

    await waitFor(()=>expect(store.rows[0].amount).toBe(375));
    expect((await screen.findByRole('dialog',{name:'Expenses this month'})).textContent).toContain('₹375 total');
  });

  it('updates both drill-down modal and Overview tiles when editing category, refund type, and amount from a tile list',async()=>{
    store.accounts=[{id:'icici-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:5000}];
    store.settingsData={customOptions:{key:'customOptions',value:{person:['Asha']}}};
    store.rows=[
      {id:'drill-cat-1',date:'2026-12-10',type:'expense',amount:200,description:'Coffee run',merchant:'Cafe',category:'Food',account:'ICICI_SalaryAccount',payment:'UPI',person:'Me',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    fireEvent.click(screen.getByRole('button',{name:/Category Food:/}));
    const dialog=await screen.findByRole('dialog',{name:/Food · this month/});
    fireEvent.click(within(dialog).getByRole('button',{name:'Edit Coffee run'}));

    const editModal=await screen.findByText('Edit transaction');
    const modalEl=editModal.closest('.modal') as HTMLElement;
    fireEvent.change(within(modalEl).getByLabelText('Type'),{target:{value:'refund'}});
    fireEvent.change(within(modalEl).getByLabelText('Person'),{target:{value:'Asha'}});
    fireEvent.change(within(modalEl).getByLabelText('Amount'),{target:{value:'150'}});
    fireEvent.click(within(modalEl).getByRole('button',{name:'Save transactions'}));

    await waitFor(()=>expect(store.rows[0]).toMatchObject({type:'refund',amount:150,person:'Asha',splitPerson:'Asha'}));
    expect((await screen.findByRole('dialog',{name:/Food · this month/})).textContent).toContain('₹150 total');
    fireEvent.click(screen.getByRole('button',{name:'Close details'}));
    expect(screen.getByRole('button',{name:/^ICICI_SalaryAccount:/}).textContent).toContain('₹5,150');
  });

  it('supports add, edit, delete, and paid transition in the left-side Pending Receivables section',async()=>{
    store.accounts=[{id:'icici-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:5000}];
    store.settingsData={customOptions:{key:'customOptions',value:{person:['Serin','Asha']}}};
    render(<App/>);
    await screen.findByText('Good afternoon');

    fireEvent.click(screen.getByRole('button',{name:/^Pending Receivables\s*\d*$/}));
    fireEvent.click(screen.getByRole('button',{name:'Add pending receivable'}));
    expect((screen.getByRole('checkbox',{name:'Receivable (off-balance)'}) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(screen.getByLabelText('Type'),{target:{value:'transfer'}});
    fireEvent.change(screen.getByLabelText('Person'),{target:{value:'Serin'}});
    fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'600'}});
    fireEvent.change(screen.getByLabelText('Comments'),{target:{value:'Flight split advance'}});
    fireEvent.click(screen.getByRole('button',{name:'＋ Add row'}));
    const amounts=screen.getAllByLabelText('Amount');
    const types=screen.getAllByLabelText('Type');
    const persons=screen.getAllByLabelText('Person');
    const comments=screen.getAllByLabelText('Comments');
    fireEvent.change(types[1],{target:{value:'transfer'}});
    fireEvent.change(persons[1],{target:{value:'Asha'}});
    fireEvent.change(amounts[1],{target:{value:'250'}});
    fireEvent.change(comments[1],{target:{value:'Concert pass'}});
    fireEvent.click(screen.getByRole('button',{name:'Save transactions'}));

    expect((await screen.findAllByText('Flight split advance')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Concert pass').length).toBeGreaterThan(0);

    // Not included in Transactions yet while unpaid
    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    expect(screen.queryByText('Flight split advance')).toBeNull();
    expect(screen.queryByText('Concert pass')).toBeNull();

    // Edit and Delete inside Pending Receivables (including editing Person via newly created name & Refund from column)
    fireEvent.click(screen.getByRole('button',{name:/^Pending Receivables\s*\d*$/}));
    expect(screen.getByText('REFUND FROM')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Edit Flight split advance'}));
    fireEvent.change(screen.getByLabelText('Person'),{target:{value:'__create__'}});
    const personInput=screen.getByPlaceholderText('New person');
    fireEvent.change(personInput,{target:{value:'Kiran'}});
    fireEvent.blur(personInput);
    fireEvent.change(screen.getByLabelText('Refund from'),{target:{value:'Asha'}});
    fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'750'}});
    fireEvent.change(screen.getByLabelText('Comments'),{target:{value:'Flight split revised'}});
    fireEvent.click(screen.getByRole('button',{name:'Save transactions'}));
    expect((await screen.findAllByText('Flight split revised')).length).toBeGreaterThan(0);
    const revisedRow=screen.getAllByText('Flight split revised')[0].closest('tr') as HTMLElement;
    expect(revisedRow.textContent).toContain('Kiran');
    expect(revisedRow.textContent).toContain('Asha');
    expect(revisedRow.textContent).toContain('₹750');

    fireEvent.click(screen.getByRole('button',{name:'Delete Concert pass'}));
    await waitFor(()=>expect(screen.queryByText('Concert pass')).toBeNull());

    // Mark Paid removes it from Pending Receivables list and moves it into Transactions
    fireEvent.click(screen.getByRole('checkbox',{name:'Paid Flight split revised'}));
    await waitFor(()=>expect(screen.queryByText('Flight split revised')).toBeNull());

    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));
    expect(screen.getAllByText('Flight split revised').length).toBeGreaterThan(0);
    expect(screen.getByText('Paid reversal · Flight split revised')).toBeTruthy();
  });

  it('shows eye reveal icons only for masked amounts and toggles one selected amount without opening drill-down',async()=>{
    store.accounts=[{id:'acc-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:10000}];
    store.rows=[
      {id:'e-1',date:'2026-12-08',type:'expense',amount:500,description:'Lunch box',merchant:'Cafe',category:'Food',account:'ICICI_SalaryAccount',payment:'UPI',person:'Me',reviewed:false},
      {id:'e-2',date:'2026-12-09',type:'expense',amount:300,description:'Cab ride',merchant:'Uber',category:'Transport',account:'ICICI_SalaryAccount',payment:'UPI',person:'Me',reviewed:false},
    ];
    render(<App/>);
    await screen.findByText('Good afternoon');

    // No eye icon when Private checkboxes are unchecked
    expect(screen.queryByRole('button',{name:/^Show /})).toBeNull();

    // Check Private -> Balance: eye appears only for Balance amounts, clicking reveals only that amount without opening drill-down
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(await screen.findByRole('checkbox',{name:'Balance'}));
    fireEvent.click(screen.getByRole('button',{name:'Overview'}));

    const accTile=screen.getByRole('button',{name:/^ICICI_SalaryAccount:/});
    expect(accTile.querySelector('.tile-hero strong')?.textContent).toBe('******');
    expect(within(accTile).queryByRole('button',{name:'Show available'})).toBeNull();
    const showBalBtn=within(accTile).getByRole('button',{name:'Show balance'});
    fireEvent.click(showBalBtn);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(accTile.querySelector('.tile-hero strong')?.textContent).toBe('₹9,200');
    fireEvent.click(within(accTile).getByRole('button',{name:'Hide balance'}));
    expect(accTile.querySelector('.tile-hero strong')?.textContent).toBe('******');

    // Check Private -> Spent: eye icon on each masked Transactions row reveals only that row
    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.click(screen.getByRole('checkbox',{name:'Spent'}));
    fireEvent.click(screen.getByRole('button',{name:/^Transactions\s*\d*$/}));

    const lunchRow=screen.getByText('Lunch box').closest('tr') as HTMLElement;
    const cabRow=screen.getByText('Cab ride').closest('tr') as HTMLElement;
    expect(lunchRow.querySelector('td.amount')?.textContent).toBe('******');
    expect(cabRow.querySelector('td.amount')?.textContent).toBe('******');

    fireEvent.click(within(lunchRow).getByRole('button',{name:'Show Lunch box amount'}));
    expect(lunchRow.querySelector('td.amount')?.textContent).toBe('−₹500');
    expect(cabRow.querySelector('td.amount')?.textContent).toBe('******');

    fireEvent.click(within(lunchRow).getByRole('button',{name:'Hide Lunch box amount'}));
    expect(lunchRow.querySelector('td.amount')?.textContent).toBe('******');
  });

  it('configures and tests GitHub Private Repo Sync in Settings',async()=>{
    vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
      if(url.includes('/contents/')&&init?.method==='PUT'){
        return new Response(JSON.stringify({content:{sha:'sha-1'}}),{status:200});
      }
      if(url.includes('/contents/')){
        return new Response(JSON.stringify({message:'Not Found'}),{status:404});
      }
      return new Response(JSON.stringify({full_name:'akhil/finch-data',private:true,default_branch:'main'}),{status:200});
    }));

    render(<App/>);
    await screen.findByText('Good afternoon');

    fireEvent.click(screen.getByRole('button',{name:'Quick add transaction'}));
    expect(await screen.findByRole('dialog',{name:'Add transactions'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Cancel'}));

    fireEvent.click(screen.getByRole('button',{name:'Settings'}));
    fireEvent.change(await screen.findByLabelText('GitHub username'),{target:{value:'akhil'}});
    fireEvent.change(screen.getByLabelText('GitHub private repo'),{target:{value:'finch-data'}});
    fireEvent.change(screen.getByLabelText('GitHub token'),{target:{value:'github_pat_test'}});

    fireEvent.click(screen.getByRole('button',{name:'Test GitHub connection'}));
    expect(await screen.findByText(/Connected to akhil\/finch-data/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button',{name:'Push to GitHub'}));
    expect(await screen.findByText('Pushed dashboard snapshot to GitHub')).toBeTruthy();
  });
});
