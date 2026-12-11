import {afterEach,describe,expect,it} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Readable} from 'node:stream';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {createBackendServer} from './index.ts';
import {createStorage} from './storage.ts';

const cleanups:Array<()=>Promise<void>|void>=[];

afterEach(async()=>{
  while(cleanups.length){
    const fn=cleanups.pop();
    if(fn)await fn();
  }
});

describe('SQLite backend storage and HTTP API',()=>{
  it('stores transactions, split shares in minor units, accounts, settings, and backups losslessly',()=>{
    const dir=mkdtempSync(join(tmpdir(),'finch-db-'));
    const storage=createStorage(join(dir,'finance.db'));
    cleanups.push(()=>{
      storage.close();
      rmSync(dir,{recursive:true,force:true});
    });

    const pushed=storage.pushSnapshot({
      accounts:[
        {id:'acc-1',name:'ICICI_SalaryAccount',institution:'ICICI',type:'debit',balance:25000.75,showTile:true},
        {id:'acc-2',name:'HDFC Visa',institution:'HDFC',type:'credit',balance:50000,limit:50000,billDueDay:5,showTile:true},
      ],
      transactions:[
        {
          id:'tx-split-1',
          splitGroupId:'tx-split-1',
          date:'2026-12-09',
          createdAt:'2026-12-09T12:00:00.000Z',
          description:'Team lunch',
          merchant:'Cafe',
          amount:315.5,
          type:'expense',
          category:'Food',
          account:'ICICI_SalaryAccount',
          payment:'UPI',
          reviewed:false,
          extra:true,
          subtotal:300,
          gstRate:5,
          gstAmount:15.5,
          splitShares:[
            {name:'Me',baseAmount:150,gstAmount:7.75,amount:157.75,paid:true,paidBy:'Me'},
            {name:'Asha',baseAmount:150,gstAmount:7.75,amount:157.75,paid:false,paidBy:'Me'},
          ],
        },
      ],
      settings:[
        {key:'preferences',value:{currency:'INR',weekStartsMonday:true,monthlyBudget:45000}},
        {key:'customOptions',value:{accountType:['Investment']}},
      ],
      createBackup:true,
    });

    expect(pushed.ok).toBe(true);
    expect(pushed.counts).toEqual({transactions:1,accounts:2,settings:2});

    const pulled=storage.pullSync(0);
    expect(pulled.snapshot.transactions).toHaveLength(1);
    expect(pulled.snapshot.transactions[0].amount).toBe(315.5);
    expect(pulled.snapshot.transactions[0].splitShares).toHaveLength(2);
    expect(pulled.snapshot.transactions[0].splitShares?.[1]).toMatchObject({name:'Asha',amount:157.75,paid:false});
    const hdfcVisa=pulled.snapshot.accounts.find(acc=>acc.name==='HDFC Visa');
    expect(hdfcVisa).toMatchObject({name:'HDFC Visa',billDueDay:5,limit:50000});

    const backups=storage.listBackups();
    expect(backups).toHaveLength(1);
    const restoredBackup=storage.getBackup(backups[0].id);
    expect(restoredBackup?.transactions[0].description).toBe('Team lunch');

    const mutResult=storage.pushMutations([
      {entityType:'transaction',action:'delete',id:'tx-split-1'},
    ]);
    expect(mutResult.syncSeq).toBeGreaterThan(pushed.syncSeq);
    expect(storage.pullSync(pushed.syncSeq).changes.some(c=>c.action==='delete'&&c.entityId==='tx-split-1')).toBe(true);
    expect(storage.getSnapshot().transactions).toHaveLength(0);
  });

  it('serves authenticated sync & backup HTTP routes and validates payloads',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'finch-http-'));
    const backend=createBackendServer({dbPath:join(dir,'http.db'),token:'secret-token'});
    cleanups.push(async()=>{
      await backend.close();
      rmSync(dir,{recursive:true,force:true});
    });

    async function invoke(method:string,path:string,headers:Record<string,string>={},body?:unknown){
      const payload=body!==undefined?Buffer.from(JSON.stringify(body),'utf8'):undefined;
      const req=Readable.from(payload?[payload]:[]) as unknown as IncomingMessage;
      req.method=method;
      req.url=path;
      req.headers={host:'127.0.0.1:8787',...headers};
      let status=200;
      let rawBody='';
      const res={
        writeHead(code:number){status=code;return res},
        end(chunk?:string|Buffer){rawBody=chunk?chunk.toString():''},
      } as unknown as ServerResponse;
      await backend.handleRequest(req,res);
      return{status,json:rawBody?JSON.parse(rawBody):null};
    }

    const healthRes=await invoke('GET','/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.json).toMatchObject({ok:true,counts:{transactions:0,accounts:0}});

    const unauthRes=await invoke('GET','/api/sync');
    expect(unauthRes.status).toBe(401);

    const invalidRes=await invoke('POST','/api/sync/push',{authorization:'Bearer secret-token'},{bad:'shape'});
    expect(invalidRes.status).toBe(400);

    const pushRes=await invoke(
      'POST',
      '/api/sync/push',
      {'content-type':'application/json',authorization:'Bearer secret-token'},
      {
        accounts:[{id:'a1',name:'Cash',institution:'',type:'cash',balance:1500}],
        transactions:[{id:'t1',date:'2026-12-09',description:'Tea',merchant:'Stall',amount:30,type:'expense',category:'Food',account:'Cash',payment:'Cash',reviewed:false}],
        settings:[{key:'preferences',value:{currency:'INR',weekStartsMonday:true,monthlyBudget:40000}}],
      },
    );
    expect(pushRes.status).toBe(200);
    expect(pushRes.json.counts).toEqual({transactions:1,accounts:1,settings:1});

    const backupRes=await invoke('POST','/api/backups',{'content-type':'application/json',authorization:'Bearer secret-token'},{note:'Pre-release backup'});
    expect(backupRes.status).toBe(201);
    expect(backupRes.json.backup.transactionCount).toBe(1);

    const pullRes=await invoke('GET','/api/sync?since=0',{authorization:'Bearer secret-token'});
    expect(pullRes.status).toBe(200);
    expect(pullRes.json.snapshot.transactions[0]).toMatchObject({id:'t1',amount:30});
  });
});
