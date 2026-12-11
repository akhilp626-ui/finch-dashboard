// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {Account,Tx} from '../types';

const store=vi.hoisted(()=>({
  transactions:[] as Tx[],
  accounts:[] as Account[],
  settings:[] as Array<{key:string;value:unknown}>,
}));

vi.mock('./db',()=>({
  db:{
    transactions:{
      toArray:async()=>[...store.transactions],
      clear:async()=>{store.transactions=[]},
      bulkAdd:async(rows:Tx[])=>{store.transactions.push(...rows)},
    },
    accounts:{
      toArray:async()=>[...store.accounts],
      clear:async()=>{store.accounts=[]},
      bulkAdd:async(rows:Account[])=>{store.accounts.push(...rows)},
    },
    settings:{
      toArray:async()=>[...store.settings],
      clear:async()=>{store.settings=[]},
      bulkAdd:async(rows:Array<{key:string;value:unknown}>)=>{store.settings.push(...rows)},
    },
    transaction:async(...args:unknown[])=>(args[args.length-1] as ()=>Promise<void>)(),
  },
}));

import {pullFromBackend,pushToBackend,readCloudSyncConfig,saveCloudSyncConfig,scheduleCloudSync} from './cloud-sync';

describe('offline-first cloud sync client',()=>{
  beforeEach(()=>{
    localStorage.clear();
    store.transactions=[{id:'tx-1',date:'2026-12-09',description:'Metro',merchant:'BMRCL',amount:60,type:'expense',category:'Transport',account:'Cash',payment:'Cash',reviewed:false}];
    store.accounts=[{id:'acc-1',name:'Cash',institution:'',type:'cash',balance:1000}];
    store.settings=[{key:'preferences',value:{currency:'INR',weekStartsMonday:true,monthlyBudget:45000}}];
  });

  afterEach(()=>{
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('pushes snapshot with optional bearer token and pulls server state into IndexedDB',async()=>{
    const fetchMock=vi.fn(async(url:string,init?:RequestInit)=>{
      if(url.endsWith('/sync/push')){
        const body=JSON.parse(String(init?.body||'{}'));
        expect(body.transactions).toHaveLength(1);
        expect((init?.headers as Record<string,string>).Authorization).toBe('Bearer my-secret');
        return new Response(JSON.stringify({ok:true,syncSeq:7,updatedAt:'2026-12-09T17:40:00.000Z'}),{status:200});
      }
      return new Response(JSON.stringify({
        ok:true,
        syncSeq:9,
        snapshot:{
          version:1,
          updatedAt:'2026-12-09T17:41:00.000Z',
          syncSeq:9,
          transactions:[{id:'tx-remote',date:'2026-12-09',description:'Remote coffee',merchant:'Cafe',amount:140,type:'expense',category:'Food',account:'Cash',payment:'Cash',reviewed:false}],
          accounts:[{id:'acc-1',name:'Cash',institution:'',type:'cash',balance:860}],
          settings:[{key:'preferences',value:{currency:'USD',weekStartsMonday:true,monthlyBudget:2000}}],
        },
      }),{status:200});
    });
    vi.stubGlobal('fetch',fetchMock);

    const pushed=await pushToBackend(false,{apiBase:'http://127.0.0.1:8787/api/',token:'my-secret',enabled:true});
    expect(pushed.lastSyncSeq).toBe(7);
    expect(pushed.pendingChanges).toBe(false);

    const pulled=await pullFromBackend({apiBase:'http://127.0.0.1:8787/api',token:'my-secret'});
    expect(pulled.config.lastSyncSeq).toBe(9);
    expect(store.transactions[0].description).toBe('Remote coffee');
    expect(store.accounts[0].balance).toBe(860);
  });

  it('queues pending changes without blocking UI when backend is offline',async()=>{
    vi.useFakeTimers();
    vi.stubGlobal('fetch',vi.fn(async()=>{throw new Error('Failed to fetch')}));
    saveCloudSyncConfig({enabled:true,apiBase:'http://127.0.0.1:8787/api'});

    scheduleCloudSync();
    expect(readCloudSyncConfig().pendingChanges).toBe(true);

    await vi.advanceTimersByTimeAsync(900);
    await vi.waitFor(()=>expect(readCloudSyncConfig().lastError).toBe('Failed to fetch'));
    expect(readCloudSyncConfig().pendingChanges).toBe(true);
  });
});
