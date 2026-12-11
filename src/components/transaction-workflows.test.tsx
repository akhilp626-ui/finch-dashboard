// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {Tx} from '../types';
import {BatchTransactionForm} from './BatchTransactionForm';
import {buildBatchTransactions} from '../services/batch-transactions';
import {GroupSplitSection} from './GroupSplitSection';

const group=(id:string,shares:{name:string;amount:number;paid:boolean;paidBy?:string}[]=[{name:'Me',amount:100,paid:true},{name:'Asha',amount:100,paid:false}]):Tx=>({id,date:'2026-12-08',type:'expense',amount:200,category:'Food',account:'Group split',payment:'Cash',description:`Group ${id}`,merchant:`Group ${id}`,reviewed:false,splitGroupId:id,splitShares:shares});
const categories=['Food','Rent'],payments=['Cash','UPI_GPAY'],people=['Me','Asha'];

beforeEach(()=>{vi.stubGlobal('alert',vi.fn());vi.stubGlobal('confirm',vi.fn(()=>true));Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=> 'blob:bill-photo')});Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()})});
afterEach(()=>cleanup());

describe('bulk transaction entry',()=>{
  it('saves multiple rows and preserves the requested columns and values',async()=>{
    const onSave=vi.fn(async(_rows:Tx[])=>{}),onCreate=vi.fn(async()=>true),onClose=vi.fn();
    render(<BatchTransactionForm categoryOptions={categories} paymentOptions={payments} merchantOptions={['Cafe']} accountOptions={['HDFC Debit']} peopleOptions={people} groups={[]} onCreateOption={onCreate} onSave={onSave} onClose={onClose}/>);
    for(const header of ['Date','Type','Person','Amount','Category','Payment method','Merchant','Account / card','Comments'])expect(screen.getByText(header)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Date'),{target:{value:'2026-12-08'}});
    fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'75'}});
    fireEvent.change(screen.getByLabelText('Comments'),{target:{value:'Lunch'}});
    fireEvent.change(screen.getByLabelText('Merchant'),{target:{value:'Cafe'}});
    fireEvent.change(screen.getByLabelText('Account / card'),{target:{value:'HDFC Debit'}});
    fireEvent.click(screen.getByLabelText('Extra (unplanned)'));
    fireEvent.click(screen.getByText('＋ Add row'));
    const amounts=screen.getAllByLabelText('Amount');
    fireEvent.change(amounts[1],{target:{value:'120'}});
    fireEvent.change(screen.getAllByLabelText('Comments')[1],{target:{value:'Groceries'}});
    fireEvent.change(screen.getAllByLabelText('Type')[1],{target:{value:'income'}});
    fireEvent.click(screen.getByText('Save transactions'));
    await waitFor(()=>expect(onSave).toHaveBeenCalledTimes(1));
    const saved=onSave.mock.calls[0][0];
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({date:'2026-12-08',type:'expense',amount:75,category:'Food',payment:'Cash',merchant:'Cafe',account:'HDFC Debit',description:'Lunch',notes:'Lunch',person:'Me',extra:true});
    expect(saved[1]).toMatchObject({type:'income',amount:120,description:'Groceries'});
    expect(onClose).toHaveBeenCalled();
  });

  it('lets users create category, payment, merchant, and account values from the row',async()=>{
    const onCreate=vi.fn(async()=>true),onSave=vi.fn(async()=>{});
    render(<BatchTransactionForm categoryOptions={categories} paymentOptions={payments} merchantOptions={[]} accountOptions={[]} peopleOptions={people} groups={[]} onCreateOption={onCreate} onSave={onSave} onClose={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Category'),{target:{value:'__create__'}});
    fireEvent.change(screen.getByPlaceholderText('New category'),{target:{value:'Pets'}});
    fireEvent.click(screen.getByText('Add'));
    await waitFor(()=>expect(onCreate).toHaveBeenCalledWith('category','Pets'));
    fireEvent.change(screen.getByLabelText('Payment method'),{target:{value:'__create__'}});
    fireEvent.change(screen.getByPlaceholderText('New method'),{target:{value:'UPI_SuperMoney'}});
    fireEvent.click(screen.getByText('Add'));
    await waitFor(()=>expect(onCreate).toHaveBeenCalledWith('payment','UPI_SuperMoney'));
    fireEvent.change(screen.getByLabelText('Merchant'),{target:{value:'__create__'}});
    fireEvent.change(screen.getByPlaceholderText('New merchant'),{target:{value:'Corner shop'}});
    fireEvent.click(screen.getByText('Add'));
    await waitFor(()=>expect(onCreate).toHaveBeenCalledWith('merchant','Corner shop'));
    fireEvent.change(screen.getByLabelText('Account / card'),{target:{value:'__create__'}});
    fireEvent.change(screen.getByPlaceholderText('New account or card'),{target:{value:'Visa'}});
    fireEvent.click(screen.getByText('Add'));
    await waitFor(()=>expect(onCreate).toHaveBeenCalledWith('account','Visa'));
  });

  it('deletes a saved custom dropdown value after confirmation',async()=>{
    const onDelete=vi.fn(async(_group:string,_value:string)=>true);
    const props={categoryOptions:[...categories,'Pets'],paymentOptions:payments,merchantOptions:[],accountOptions:[],peopleOptions:people,groups:[],onCreateOption:async()=>true,onDeleteOption:async(group:string,value:string)=>onDelete(group,value),onSave:async()=>{},onClose:()=>{}};
    const {rerender}=render(<BatchTransactionForm {...props} customOptions={{category:['Pets']}}/>);
    fireEvent.change(screen.getByLabelText('Category'),{target:{value:'__manage__'}});
    fireEvent.click(screen.getByRole('button',{name:'Delete Pets'}));
    await waitFor(()=>expect(onDelete).toHaveBeenCalledWith('category','Pets'));
    rerender(<BatchTransactionForm {...props} customOptions={{category:[]}}/>);
    expect(screen.getByText('No custom values saved.')).toBeTruthy();
  });

  it('restores transaction editing while keeping its original ID',async()=>{
    const original:Tx={id:'existing-1',date:'2026-12-08',type:'expense',amount:240,description:'Amount due to Sherin',merchant:'Sherin',category:'Other',account:'Manual entry',payment:'Cash',person:'Sherin',reviewed:false};
    const onSave=vi.fn(async(_rows:Tx[])=>{});
    render(<BatchTransactionForm categoryOptions={categories} paymentOptions={payments} merchantOptions={[]} accountOptions={[]} peopleOptions={people} groups={[]} onCreateOption={async()=>true} onSave={onSave} onClose={()=>{}} initialTransaction={original}/>);
    expect(screen.getByText('Edit transaction')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'260'}});
    fireEvent.click(screen.getByText('Save transactions'));
    await waitFor(()=>expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0][0]).toMatchObject({id:'existing-1',amount:260,person:'Sherin'});
  });

  it('requires refund rows to identify a person without requiring a split group',async()=>{
    const onSave=vi.fn(async(_rows:Tx[])=>{});
    render(<BatchTransactionForm categoryOptions={categories} paymentOptions={payments} merchantOptions={[]} accountOptions={[]} peopleOptions={people} groups={[{id:'g-1',label:'Dinner'}]} onCreateOption={async()=>true} onSave={onSave} onClose={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Type'),{target:{value:'refund'}});
    fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'50'}});
    fireEvent.click(screen.getByText('Save transactions'));
    expect(window.alert).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();

    // Selecting Person allows saving refund even when group splits exist and no split group is picked
    fireEvent.change(screen.getByLabelText('Person'),{target:{value:'Asha'}});
    fireEvent.click(screen.getByText('Save transactions'));
    await waitFor(()=>expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0][0]).toMatchObject({type:'refund',amount:50,person:'Asha',splitPerson:'Asha'});
    expect(onSave.mock.calls[0][0][0].splitGroupId).toBeUndefined();
  });

  it('blocks a batch when a row has no positive amount',()=>{
    const onSave=vi.fn(async()=>{});
    render(<BatchTransactionForm categoryOptions={categories} paymentOptions={payments} merchantOptions={[]} accountOptions={[]} peopleOptions={people} groups={[]} onCreateOption={async()=>true} onSave={onSave} onClose={()=>{}}/>);
    fireEvent.click(screen.getByText('Save transactions'));
    expect(window.alert).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('links a refund to the selected person and split group',async()=>{
    const onSave=vi.fn(async(_rows:Tx[])=>{});
    render(<BatchTransactionForm categoryOptions={categories} paymentOptions={payments} merchantOptions={[]} accountOptions={[]} peopleOptions={people} groups={[{id:'g-1',label:'Dinner'}]} onCreateOption={async()=>true} onSave={onSave} onClose={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Type'),{target:{value:'refund'}});
    fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'40'}});
    fireEvent.change(screen.getByLabelText('Refund from'),{target:{value:'Asha'}});
    fireEvent.change(screen.getByLabelText('Split group'),{target:{value:'g-1'}});
    fireEvent.click(screen.getByText('Save transactions'));
    await waitFor(()=>expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0][0]).toMatchObject({type:'refund',amount:40,splitPerson:'Asha',splitGroupId:'g-1'});
  });

  it('lets users add, edit, and delete Type values from the Add transactions Type combobox',async()=>{
    const onCreate=vi.fn(async()=>true),onEdit=vi.fn(async()=>true),onDelete=vi.fn(async()=>true),onSave=vi.fn(async(_rows:Tx[])=>{});
    const baseProps={categoryOptions:categories,paymentOptions:payments,merchantOptions:[],accountOptions:[],peopleOptions:people,groups:[],onCreateOption:onCreate,onEditOption:onEdit,onDeleteOption:onDelete,onSave,onClose:()=>{}};
    const{rerender}=render(<BatchTransactionForm {...baseProps} customOptions={{txType:[]}}/>);

    fireEvent.change(screen.getByLabelText('Type'),{target:{value:'__create__'}});
    fireEvent.change(screen.getByPlaceholderText('New type'),{target:{value:'Investment'}});
    fireEvent.click(screen.getByText('Add'));
    await waitFor(()=>expect(onCreate).toHaveBeenCalledWith('txType','Investment'));

    rerender(<BatchTransactionForm {...baseProps} customOptions={{txType:['Investment']}}/>);
    fireEvent.change(screen.getByLabelText('Type'),{target:{value:'__manage__'}});
    fireEvent.click(screen.getByRole('button',{name:'Edit Investment'}));
    fireEvent.change(screen.getByLabelText('Edit value Investment'),{target:{value:'SIP'}});
    fireEvent.click(screen.getByRole('button',{name:'Save'}));
    await waitFor(()=>expect(onEdit).toHaveBeenCalledWith('txType','Investment','SIP'));

    rerender(<BatchTransactionForm {...baseProps} customOptions={{txType:['SIP']}}/>);
    fireEvent.click(screen.getByRole('button',{name:'Delete SIP'}));
    await waitFor(()=>expect(onDelete).toHaveBeenCalledWith('txType','SIP'));
  });
});

describe('group split tracker',()=>{
  it('calculates equal shares, attaches the bill photo, and records Paid status',async()=>{
    const onSave=vi.fn(async(_row:Tx)=>{}),onCreate=vi.fn(async()=>true);
    render(<GroupSplitSection rows={[]} people={people} categoryOptions={categories} paymentOptions={payments} onCreateOption={onCreate} onSave={onSave} onUpdate={async()=>{}} onAddTransaction={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Bill / comments'),{target:{value:'Dinner'}});
    fireEvent.change(screen.getByLabelText('Total amount before GST'),{target:{value:'500'}});
    fireEvent.click(screen.getByText('＋ Add person'));
    fireEvent.click(screen.getByText('＋ Add person'));
    fireEvent.change(screen.getByLabelText('Person 2'),{target:{value:'Asha'}});
    fireEvent.change(screen.getByLabelText('Person 3'),{target:{value:'__create__'}});
    fireEvent.change(screen.getByPlaceholderText('New person name'),{target:{value:'Ravi'}});
    fireEvent.click(screen.getByText('Add'));
    const photo=new File(['bill-image'],'bill.png',{type:'image/png'});
    fireEvent.change(screen.getByLabelText(/Bill photo/),{target:{files:[photo]}});
    await waitFor(()=>expect(screen.getByAltText('Bill photo preview')).toBeTruthy());
    const shares=screen.getAllByLabelText(/Share before GST for person/);
    expect(shares.map(input=>(input as HTMLInputElement).value)).toEqual(['166.67','166.67','166.66']);
    fireEvent.click(screen.getByText('Save group split'));
    await waitFor(()=>expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).toMatchObject({amount:525,subtotal:500,gstRate:5,gstAmount:25,description:'Dinner',splitShares:[{name:'Me',baseAmount:166.67,gstAmount:8.33,amount:175,paid:true},{name:'Asha',baseAmount:166.67,gstAmount:8.33,amount:175,paid:false},{name:'Ravi',baseAmount:166.66,gstAmount:8.34,amount:175,paid:false}],billPhoto:photo});
  });

  it('adjusts GST and assigns the remaining base share to the last person',async()=>{
    const onSave=vi.fn(async(_row:Tx)=>{});
    render(<GroupSplitSection rows={[]} people={people} categoryOptions={categories} paymentOptions={payments} onCreateOption={async()=>true} onSave={onSave} onUpdate={async()=>{}} onAddTransaction={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Bill / comments'),{target:{value:'Lunch'}});
    fireEvent.change(screen.getByLabelText('Total amount before GST'),{target:{value:'200'}});
    fireEvent.click(screen.getByText('＋ Add person'));
    fireEvent.change(screen.getByLabelText('Person 2'),{target:{value:'Asha'}});
    fireEvent.change(screen.getByLabelText('Share before GST for person 1'),{target:{value:'80'}});
    expect((screen.getByLabelText('Share before GST for person 2') as HTMLInputElement).value).toBe('120.00');
    fireEvent.change(screen.getByLabelText('GST rate (%)'),{target:{value:'10'}});
    expect((screen.getByLabelText('Total including GST for person 1') as HTMLInputElement).value).toBe('88.00');
    expect((screen.getByLabelText('Total including GST for person 2') as HTMLInputElement).value).toBe('132.00');
    fireEvent.click(screen.getByText('Save group split'));
    await waitFor(()=>expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).toMatchObject({subtotal:200,gstRate:10,gstAmount:20,amount:220,splitShares:[{name:'Me',baseAmount:80,gstAmount:8,amount:88},{name:'Asha',baseAmount:120,gstAmount:12,amount:132}]});
  });

  it('saves and calculates different GST rates on individual participant lines',async()=>{
    const saved:Tx[]=[];
    render(<GroupSplitSection rows={[]} people={['Me','Asha']} categoryOptions={['Food']} paymentOptions={['Cash']} onCreateOption={async()=>true} onSave={async row=>{saved.push(row)}} onUpdate={async()=>{}} onAddTransaction={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Bill / comments'),{target:{value:'Mixed GST'}});
    fireEvent.change(screen.getByLabelText('Total amount before GST'),{target:{value:'200'}});
    fireEvent.click(screen.getByRole('button',{name:'＋ Add person'}));
    fireEvent.change(screen.getByLabelText('Person 2'),{target:{value:'Asha'}});
    fireEvent.change(screen.getByLabelText('GST rate for person 1'),{target:{value:'5'}});
    fireEvent.change(screen.getByLabelText('GST rate for person 2'),{target:{value:'12'}});
    expect((screen.getByLabelText('GST amount for person 1') as HTMLInputElement).value).toBe('5.00');
    expect((screen.getByLabelText('GST amount for person 2') as HTMLInputElement).value).toBe('12.00');
    fireEvent.click(screen.getByText('Save group split'));
    await waitFor(()=>expect(saved).toHaveLength(1));
    expect(saved[0].splitShares?.map(share=>share.gstRate)).toEqual([5,12]);
    expect(saved[0].splitShares?.map(share=>share.amount)).toEqual([105,112]);
    expect(saved[0].amount).toBe(217);
  });

  it('lets the final share be edited and updates the subtotal and calculated amounts',async()=>{
    render(<GroupSplitSection rows={[]} people={['Me','Asha']} categoryOptions={['Food']} paymentOptions={['Cash']} onCreateOption={async()=>true} onSave={async()=>{}} onUpdate={async()=>{}} onAddTransaction={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Bill / comments'),{target:{value:'Editable lines'}});
    fireEvent.change(screen.getByLabelText('Total amount before GST'),{target:{value:'200'}});
    fireEvent.click(screen.getByRole('button',{name:'＋ Add person'}));
    fireEvent.change(screen.getByLabelText('Share before GST for person 2'),{target:{value:'130'}});
    expect((screen.getByLabelText('Total amount before GST') as HTMLInputElement).value).toBe('230.00');
    expect((screen.getByLabelText('Total including GST for person 2') as HTMLInputElement).value).toBe('136.50');
    fireEvent.change(screen.getByLabelText('Share before GST for person 1'),{target:{value:'100'}});
    expect((screen.getByLabelText('Share before GST for person 2') as HTMLInputElement).value).toBe('130.00');
    expect((screen.getByLabelText('Total amount before GST') as HTMLInputElement).value).toBe('230.00');
    fireEvent.change(screen.getByLabelText('GST amount for person 1'),{target:{value:'8'}});
    expect((screen.getByLabelText('GST rate for person 1') as HTMLInputElement).value).toBe('8');
    expect((screen.getByLabelText('Total including GST for person 1') as HTMLInputElement).value).toBe('108.00');
    fireEvent.change(screen.getByLabelText('Total including GST for person 2'),{target:{value:'110'}});
    expect((screen.getByLabelText('Share before GST for person 2') as HTMLInputElement).value).toBe('104.76');
    expect((screen.getByLabelText('Total amount before GST') as HTMLInputElement).value).toBe('204.76');
  });

  it('automatically marks Me paid and prevents clearing the paid state',async()=>{
    render(<GroupSplitSection rows={[]} people={['Me','Asha']} categoryOptions={['Food']} paymentOptions={['Cash']} onCreateOption={async()=>true} onSave={async()=>{}} onUpdate={async()=>{}} onAddTransaction={()=>{}}/>);
    fireEvent.click(screen.getByRole('button',{name:'＋ Add person'}));
    fireEvent.change(screen.getByLabelText('Person 2'),{target:{value:'Me'}});
    const boxes=screen.getAllByRole('checkbox');
    expect((boxes[1] as HTMLInputElement).checked).toBe(true);
    expect((boxes[1] as HTMLInputElement).disabled).toBe(true);
  });

  it('saves the selected account / card on a group split',async()=>{
    const onSave=vi.fn(async(_row:Tx)=>{});
    render(<GroupSplitSection rows={[]} people={people} categoryOptions={categories} paymentOptions={payments} accountOptions={['ICICI_SalaryAccount','My Visa']} onCreateOption={async()=>true} onSave={onSave} onUpdate={async()=>{}} onAddTransaction={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Bill / comments'),{target:{value:'Flights'}});
    fireEvent.change(screen.getByLabelText('Total amount before GST'),{target:{value:'1000'}});
    fireEvent.change(screen.getByLabelText('Account / card'),{target:{value:'My Visa'}});
    fireEvent.click(screen.getByText('Save group split'));
    await waitFor(()=>expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].account).toBe('My Visa');
  });

  it('saves the mapped payer for each split share',async()=>{
    const onSave=vi.fn(async(_row:Tx)=>{});
    render(<GroupSplitSection rows={[]} people={people} categoryOptions={categories} paymentOptions={payments} onCreateOption={async()=>true} onSave={onSave} onUpdate={async()=>{}} onAddTransaction={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Bill / comments'),{target:{value:'Taxi'}});
    fireEvent.change(screen.getByLabelText('Total amount before GST'),{target:{value:'200'}});
    fireEvent.click(screen.getByText('＋ Add person'));
    fireEvent.change(screen.getByLabelText('Person 2'),{target:{value:'Asha'}});
    fireEvent.change(screen.getByLabelText('Who paid for Asha'),{target:{value:'Asha'}});
    fireEvent.click(screen.getByText('Save group split'));
    await waitFor(()=>expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].splitShares?.find(share=>share.name==='Asha')?.paidBy).toBe('Asha');
  });

  it('subtracts a repayment mapped to the payer from the amount owed',()=>{
    const shared=group('payer-group',[{name:'Me',amount:100,paid:false,paidBy:'Asha'},{name:'Asha',amount:100,paid:false,paidBy:'Me'}]);
    const repayment:Tx={id:'pay-1',date:'2026-12-08',type:'expense',amount:40,category:'Food',account:'Cash',payment:'Cash',description:'Paid Asha back',merchant:'Asha',person:'Asha',reviewed:false,splitGroupId:'payer-group'};
    render(<GroupSplitSection rows={[shared,repayment]} people={people} categoryOptions={categories} paymentOptions={payments} onCreateOption={async()=>true} onSave={async()=>{}} onUpdate={async()=>{}} onAddTransaction={()=>{}}/>);
    expect(screen.getByText('Due 60.00')).toBeTruthy();
  });

  it('subtracts refunds from a person and lets Paid settle the remaining share',async()=>{
    const shared=group('g-1');
    const refund:Tx={id:'r-1',date:'2026-12-08',type:'refund',amount:40,category:'Food',account:'Manual entry',payment:'Cash',description:'Asha paid back',merchant:'Asha paid back',reviewed:false,splitPerson:'Asha',splitGroupId:'g-1'};
    const onUpdate=vi.fn(async(_row:Tx)=>{});
    render(<GroupSplitSection rows={[shared,refund]} people={people} categoryOptions={categories} paymentOptions={payments} onCreateOption={async()=>true} onSave={async(_row:Tx)=>{}} onUpdate={onUpdate} onAddTransaction={()=>{}}/>);
    expect(screen.getByText('Due 60.00')).toBeTruthy();
    const ashaName=screen.getAllByText('Asha').find(element=>element.tagName.toLowerCase()==='b')!;
    const ashaRow=ashaName.closest('.split-share-row') as HTMLElement;
    expect(ashaRow.querySelector('small')?.textContent).toContain('paid back 40.00');
    fireEvent.click(within(ashaRow).getByRole('checkbox',{name:'Paid Asha'}));
    await waitFor(()=>expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate.mock.calls[0][0].splitShares?.find(person=>person.name==='Asha')?.paid).toBe(true);
    fireEvent.click(within(ashaRow).getByRole('checkbox',{name:'Writeoff Asha'}));
    await waitFor(()=>expect(onUpdate).toHaveBeenCalledTimes(2));
    expect(onUpdate.mock.calls[1][0].splitShares?.find(person=>person.name==='Asha')?.writeOff).toBe(true);
  });

  it('asks before deleting a group split and calls the linked-delete handler',async()=>{
    const shared=group('delete-1'),onDelete=vi.fn(async(_row:Tx)=>{});
    render(<GroupSplitSection rows={[shared]} people={people} categoryOptions={categories} paymentOptions={payments} onCreateOption={async()=>true} onSave={async()=>{}} onUpdate={async()=>{}} onDelete={onDelete} onAddTransaction={()=>{}}/>);
    fireEvent.click(screen.getByRole('button',{name:'Delete split Group delete-1'}));
    await waitFor(()=>expect(onDelete).toHaveBeenCalledWith(shared));
  });

  it('blocks group splits if edited shares do not add up to the bill',()=>{
    const onSave=vi.fn(async()=>{});
    render(<GroupSplitSection rows={[]} people={people} categoryOptions={categories} paymentOptions={payments} onCreateOption={async()=>true} onSave={onSave} onUpdate={async()=>{}} onAddTransaction={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Bill / comments'),{target:{value:'Dinner'}});
    fireEvent.change(screen.getByLabelText('Total amount before GST'),{target:{value:'100'}});
    fireEvent.click(screen.getByText('＋ Add person'));
    fireEvent.change(screen.getByLabelText('Person 2'),{target:{value:'Asha'}});
    fireEvent.change(screen.getByLabelText('Share before GST for person 1'),{target:{value:'110'}});
    fireEvent.click(screen.getByText('Save group split'));
    expect(screen.getByText('The participant base shares must add up to the subtotal. Adjust the shares or the last-person remainder.')).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('converts a 250-row batch without dropping or corrupting entries',()=>{
    const entries=Array.from({length:250},(_,index)=>({key:String(index),date:'2026-12-08',type:'expense' as const,amount:String(index+1),category:'Food',payment:'Cash',merchant:'Cafe',account:'HDFC Debit',comments:`Row ${index+1}`,person:'',groupId:''}));
    const transactions=buildBatchTransactions(entries);
    expect(transactions).toHaveLength(250);
    expect(transactions[0]).toMatchObject({amount:1,description:'Row 1',merchant:'Cafe',account:'HDFC Debit',category:'Food',payment:'Cash'});
    expect(transactions[249]).toMatchObject({amount:250,description:'Row 250'});
    expect(new Set(transactions.map(row=>row.id)).size).toBe(250);
  });

  it('keeps the interface responsive with thousands of saved splits using progressive display',()=>{
    const rows=Array.from({length:2000},(_,index)=>group(`large-${index}`));
    render(<GroupSplitSection rows={rows} people={people} categoryOptions={categories} paymentOptions={payments} onCreateOption={async()=>true} onSave={async()=>{}} onUpdate={async()=>{}} onAddTransaction={()=>{}}/>);
    expect(screen.getByText('Showing 25 of 2000 group splits')).toBeTruthy();
    expect(screen.getByText('Group large-0')).toBeTruthy();
    expect(screen.queryByText('Group large-1999')).toBeNull();
    fireEvent.click(screen.getByText('Show 25 more'));
    expect(screen.getByText('Showing 50 of 2000 group splits')).toBeTruthy();
  });
});
