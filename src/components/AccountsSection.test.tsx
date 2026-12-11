// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import type {Account} from '../types';
import {AccountsSection} from './AccountsSection';

afterEach(()=>cleanup());
const money=(amount:number)=>`₹${new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(amount)}`;
const base:Account={id:'card-1',name:'HDFC Debit',institution:'HDFC',type:'debit',balance:10000};

describe('accounts and cards management',()=>{
  it('adds an account with its opening balance and type',()=>{
    const onSave=vi.fn(async()=>{});
    render(<AccountsSection accounts={[]} rows={[]} money={money} onSave={onSave} onDelete={async()=>{}} onDrill={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Account or card name'),{target:{value:'ICICI Credit'}});
    fireEvent.change(screen.getByLabelText('Bank / institution'),{target:{value:'ICICI'}});
    fireEvent.change(screen.getByLabelText('Type'),{target:{value:'credit'}});
    fireEvent.change(screen.getByLabelText('Opening available credit'),{target:{value:'123.45'}});
    fireEvent.change(screen.getByLabelText('Credit limit'),{target:{value:'50000'}});
    fireEvent.change(screen.getByLabelText('Bill due day'),{target:{value:'12'}});
    expect((screen.getByRole('checkbox',{name:'Tile'}) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByText('＋ Add account / card'));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({name:'ICICI Credit',institution:'ICICI',type:'credit',balance:123.45,limit:50000,billDueDay:12,showTile:true}),undefined);
  });
  it('allows unchecking Tile so the account does not create an overview tile',()=>{
    const onSave=vi.fn(async()=>{});
    render(<AccountsSection accounts={[]} rows={[]} money={money} onSave={onSave} onDelete={async()=>{}} onDrill={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Account or card name'),{target:{value:'Hidden Wallet'}});
    fireEvent.click(screen.getByRole('checkbox',{name:'Tile'}));
    fireEvent.click(screen.getByText('＋ Add account / card'));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({name:'Hidden Wallet',showTile:false}),undefined);
  });
  it('updates an account and offers deletion',()=>{
    const onSave=vi.fn(async()=>{}),onDelete=vi.fn(async()=>{});
    vi.stubGlobal('confirm',vi.fn(()=>true));
    render(<AccountsSection accounts={[base]} rows={[]} money={money} onSave={onSave} onDelete={onDelete} onDrill={()=>{}}/>);
    fireEvent.click(screen.getByText('Edit'));
    fireEvent.change(screen.getByLabelText('Account or card name'),{target:{value:'HDFC Primary'}});
    fireEvent.change(screen.getByLabelText('Opening balance'),{target:{value:'12000.50'}});
    fireEvent.click(screen.getByText('Update account / card'));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({id:'card-1',name:'HDFC Primary',balance:12000.5}),'HDFC Debit');
    fireEvent.click(screen.getByRole('button',{name:'Delete HDFC Debit'}));
    expect(onDelete).toHaveBeenCalledWith(base);
  });
  it('allows adding and deleting custom account types in the Type combobox',async()=>{
    const onSave=vi.fn(async()=>{}),onCreateType=vi.fn(async()=>true),onDeleteType=vi.fn(async()=>true);
    vi.stubGlobal('confirm',vi.fn(()=>true));
    const{rerender}=render(<AccountsSection accounts={[]} rows={[]} money={money} customTypes={[]} onCreateType={onCreateType} onDeleteType={onDeleteType} onSave={onSave} onDelete={async()=>{}} onDrill={()=>{}}/>);

    fireEvent.change(screen.getByLabelText('Type'),{target:{value:'__create__'}});
    fireEvent.change(screen.getByPlaceholderText('New account type'),{target:{value:'Investment'}});
    fireEvent.click(screen.getByRole('button',{name:'Add'}));
    await vi.waitFor(()=>expect(onCreateType).toHaveBeenCalledWith('Investment'));

    rerender(<AccountsSection accounts={[]} rows={[]} money={money} customTypes={['Investment']} onCreateType={onCreateType} onDeleteType={onDeleteType} onSave={onSave} onDelete={async()=>{}} onDrill={()=>{}}/>);
    fireEvent.change(screen.getByLabelText('Account or card name'),{target:{value:'Zerodha Coin'}});
    fireEvent.click(screen.getByText('＋ Add account / card'));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({name:'Zerodha Coin',type:'Investment'}),undefined);

    fireEvent.change(screen.getByLabelText('Type'),{target:{value:'__manage__'}});
    fireEvent.click(screen.getByRole('button',{name:'Delete Investment'}));
    await vi.waitFor(()=>expect(onDeleteType).toHaveBeenCalledWith('Investment'));
  });
});
