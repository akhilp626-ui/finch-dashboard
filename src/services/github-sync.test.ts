// @vitest-environment jsdom
import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {Account,Tx} from '../types';

const store=vi.hoisted(()=>({
  transactions:[{id:'t1',date:'2026-12-10',type:'expense',amount:350,description:'Coffee · ₹350',merchant:'Cafe',category:'Food',account:'ICICI_SalaryAccount',payment:'UPI',reviewed:false}] as Tx[],
  accounts:[{id:'a1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:5000}] as Account[],
  settings:[{key:'preferences',value:{currency:'INR',weekStartsMonday:true,monthlyBudget:45000}}] as Array<{key:string;value:unknown}>,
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
      bulkAdd:async(rows:Array<{key:string;value:unknown}>)=>{store.settings=[...rows]},
      bulkPut:async(rows:Array<{key:string;value:unknown}>)=>{store.settings=[...rows]},
    },
    transaction:async(...args:unknown[])=>(args[args.length-1] as ()=>Promise<void>)(),
  },
}));

import {buildGitHubSetupLink,consumeGitHubSetupFromHash,decodeBase64Utf8,encodeBase64Utf8,pullFromGitHub,pullFromGitHubIfNewer,pushToGitHub,readGitHubSyncConfig,saveGitHubSyncConfig,testGitHubConnection} from './github-sync';

beforeEach(()=>{
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('github-sync service',()=>{
  it('encodes and decodes UTF-8 JSON payloads with rupee symbols cleanly',()=>{
    const raw=JSON.stringify({note:'Lunch ₹450 · Paid by Asha'});
    expect(decodeBase64Utf8(encodeBase64Utf8(raw))).toBe(raw);
  });

  it('pushes initial snapshot to a private GitHub repo, blocks stale auto-overwrite, and pulls updates',async()=>{
    let remoteFile:{sha:string;content:string}|null=null;
    const fetchMock=vi.fn(async(url:string,init?:RequestInit)=>{
      if(url.includes('/repos/akhil/finance-data/contents/')){
        if(init?.method==='PUT'){
          const body=JSON.parse(String(init.body)) as {content:string};
          remoteFile={sha:'sha-new',content:body.content};
          return new Response(JSON.stringify({content:{sha:'sha-new'}}),{status:200});
        }
        if(!remoteFile)return new Response(JSON.stringify({message:'Not Found'}),{status:404});
        return new Response(JSON.stringify(remoteFile),{status:200});
      }
      return new Response(JSON.stringify({full_name:'akhil/finance-data',private:true,default_branch:'main'}),{status:200});
    });
    vi.stubGlobal('fetch',fetchMock);

    const repo=await testGitHubConnection({owner:'akhil',repo:'finance-data',token:'ghp_test123'});
    expect(repo).toEqual({fullName:'akhil/finance-data',isPrivate:true,defaultBranch:'main'});

    const pushed=await pushToGitHub({enabled:true});
    expect(pushed.lastSha).toBe('sha-new');
    expect(pushed.pendingChanges).toBe(false);

    // Simulate another device advancing the remote SHA
    const updatedSnapshot={version:1,updatedAt:'2026-12-11T10:00:00Z',transactions:[{...store.transactions[0],amount:999}],accounts:store.accounts,settings:store.settings};
    remoteFile={sha:'sha-other-device',content:encodeBase64Utf8(JSON.stringify(updatedSnapshot))};

    await expect(pushToGitHub(undefined,{force:false})).rejects.toThrow(/changed on another device/i);

    const newerCheck=await pullFromGitHubIfNewer();
    expect(newerCheck.updated).toBe(true);
    expect(store.transactions[0].amount).toBe(999);
    expect(newerCheck.config.lastSha).toBe('sha-other-device');

    // Manual pull works directly too
    const pulled=await pullFromGitHub();
    expect(pulled.snapshot.transactions[0].amount).toBe(999);

    // Forced push recovers automatically from a transient 409 SHA mismatch
    let putCount=0;
    vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
      if(url.includes('/contents/')&&init?.method==='PUT'){
        putCount++;
        if(putCount===1)return new Response(JSON.stringify({message:'finance-backup.json does not match old-sha'}),{status:409});
        return new Response(JSON.stringify({content:{sha:'sha-retried'}}),{status:200});
      }
      if(url.includes('/contents/')){
        expect(init?.cache).toBe('no-store');
        return new Response(JSON.stringify({sha:putCount===0?'old-sha':'fresh-sha',content:encodeBase64Utf8(JSON.stringify(updatedSnapshot))}),{status:200});
      }
      return new Response(JSON.stringify({full_name:'akhil/finance-data',private:true,default_branch:'main'}),{status:200});
    }));
    const retried=await pushToGitHub(undefined,{force:true});
    expect(retried.lastSha).toBe('sha-retried');
    expect(putCount).toBe(2);

    saveGitHubSyncConfig({enabled:false});
  });

  it('builds and consumes a #gh-setup link cleanly without mutating server/git files',()=>{
    saveGitHubSyncConfig({owner:'akhilp626-ui',repo:'finch-finance-data',branch:'main',filePath:'finance-backup.json',token:'pat_demo_local',enabled:true});
    const link=buildGitHubSetupLink('https://akhilp626-ui.github.io/finch-dashboard/');
    expect(link.startsWith('https://akhilp626-ui.github.io/finch-dashboard/#gh-setup=')).toBe(true);

    localStorage.clear();
    const hash=link.slice(link.indexOf('#'));
    window.history.replaceState({},'',hash);
    const imported=consumeGitHubSetupFromHash();
    expect(imported).toMatchObject({owner:'akhilp626-ui',repo:'finch-finance-data',token:'pat_demo_local',enabled:true,lastSha:''});
    expect(readGitHubSyncConfig().token).toBe('pat_demo_local');
    expect(window.location.hash).toBe('');
  });
});
