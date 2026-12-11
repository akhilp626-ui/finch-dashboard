import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {Account,Tx} from '../types';

const store=vi.hoisted(()=>({
  transactions:[{id:'tx-1',date:'2026-12-09',type:'expense',amount:100,description:'Tea',merchant:'Cafe',category:'Food',account:'Cash',payment:'Cash',reviewed:false}] as Tx[],
  accounts:[{id:'acc-1',name:'Cash',institution:'Wallet',type:'cash',balance:500}] as Account[],
  settings:[{key:'preferences',value:{currency:'INR',weekStartsMonday:true,monthlyBudget:45000}}] as Array<{key:string;value:unknown}>,
}));

vi.mock('./db',()=>({
  db:{
    transactions:{toArray:async()=>[...store.transactions],clear:async()=>{store.transactions=[]},bulkAdd:async(rows:Tx[])=>{store.transactions.push(...rows)}},
    accounts:{toArray:async()=>[...store.accounts],clear:async()=>{store.accounts=[]},bulkAdd:async(rows:Account[])=>{store.accounts.push(...rows)}},
    settings:{toArray:async()=>[...store.settings],clear:async()=>{store.settings=[]},bulkAdd:async(rows:Array<{key:string;value:unknown}>)=>{store.settings.push(...rows)}},
    transaction:async(...args:unknown[])=>(args[args.length-1] as ()=>Promise<void>)(),
  },
}));

import {AUTO_BACKUP_STORAGE_KEY,buildBackupSnapshot,readAutoBackup,restoreBackupSnapshot,runAutoBackupNow,scheduleAutoBackup} from './auto-backup';

describe('auto backup service',()=>{
  const memoryStorage=new Map<string,string>();
  beforeEach(()=>{
    memoryStorage.clear();
    vi.stubGlobal('localStorage',{
      getItem:(key:string)=>memoryStorage.get(key)??null,
      setItem:(key:string,val:string)=>memoryStorage.set(key,val),
      removeItem:(key:string)=>memoryStorage.delete(key),
    });
  });
  afterEach(()=>{
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('strips binary bill photos when building snapshots',()=>{
    const txWithBlob={...store.transactions[0],billPhoto:new Blob(['img'])};
    const snap=buildBackupSnapshot([txWithBlob],store.accounts,store.settings,'2026-12-09T10:00:00Z');
    expect((snap.transactions[0] as Tx).billPhoto).toBeUndefined();
    expect(snap.updatedAt).toBe('2026-12-09T10:00:00Z');
  });

  it('writes and restores snapshots from localStorage',async()=>{
    const snap=await runAutoBackupNow();
    expect(snap.transactions).toHaveLength(1);
    expect(readAutoBackup()?.accounts[0].name).toBe('Cash');

    store.transactions=[];store.accounts=[];store.settings=[];
    await restoreBackupSnapshot(snap);
    expect(store.transactions).toHaveLength(1);
    expect(store.accounts).toHaveLength(1);
    expect(store.settings).toHaveLength(1);
  });

  it('coalesces rapid changes with debounced idle scheduling',async()=>{
    vi.useFakeTimers();
    const onComplete=vi.fn();
    scheduleAutoBackup(onComplete);
    scheduleAutoBackup(onComplete);
    scheduleAutoBackup(onComplete);
    expect(onComplete).not.toHaveBeenCalled();

    await vi.runAllTimersAsync();
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(memoryStorage.has(AUTO_BACKUP_STORAGE_KEY)).toBe(true);
  });
});
