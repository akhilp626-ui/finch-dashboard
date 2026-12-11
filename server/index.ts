import {createServer,type IncomingMessage,type Server,type ServerResponse} from 'node:http';
import {existsSync,readFileSync,statSync} from 'node:fs';
import {extname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {z} from 'zod';
import {createStorage,type SettingRow,type SyncMutation} from './storage.ts';
import type {Account,Tx} from '../src/types.ts';

const MAX_BODY_BYTES=10*1024*1024;

const splitShareSchema=z.object({
  name:z.string(),
  amount:z.number(),
  paid:z.boolean(),
  paidBy:z.string().optional(),
  baseAmount:z.number().optional(),
  gstAmount:z.number().optional(),
  gstRate:z.number().optional(),
  paidTransactionId:z.string().optional(),
  writeOff:z.boolean().optional(),
  writeOffTransactionId:z.string().optional(),
});

const txSchema=z.object({
  id:z.string().min(1),
  date:z.string().min(1),
  createdAt:z.string().optional(),
  description:z.string(),
  merchant:z.string(),
  amount:z.number(),
  type:z.string().min(1),
  category:z.string(),
  account:z.string(),
  payment:z.string(),
  person:z.string().optional(),
  notes:z.string().optional(),
  tags:z.array(z.string()).optional(),
  referenceNumber:z.string().optional(),
  classification:z.string().optional(),
  importSource:z.string().optional(),
  reviewed:z.boolean().default(false),
  extra:z.boolean().optional(),
  isWriteOff:z.boolean().optional(),
  pendingReceivable:z.boolean().optional(),
  splitGroupId:z.string().optional(),
  splitShares:z.array(splitShareSchema).optional(),
  splitPerson:z.string().optional(),
  reverseOfTransactionId:z.string().optional(),
  writeOffOfTransactionId:z.string().optional(),
  subtotal:z.number().optional(),
  gstRate:z.number().optional(),
  gstAmount:z.number().optional(),
  recurringPaymentId:z.string().optional(),
});

const accountSchema=z.object({
  id:z.string().min(1),
  name:z.string().min(1),
  institution:z.string().default(''),
  type:z.string().min(1),
  balance:z.number(),
  limit:z.number().optional(),
  showTile:z.boolean().optional(),
  billDueDay:z.number().optional(),
  billPaidMonth:z.string().optional(),
  billPaidExpenseId:z.string().optional(),
  billPaidIncomeId:z.string().optional(),
  billPaidAmount:z.number().optional(),
});

const settingSchema=z.object({
  key:z.string().min(1),
  value:z.unknown(),
});

const pushSnapshotSchema=z.object({
  transactions:z.array(txSchema),
  accounts:z.array(accountSchema),
  settings:z.array(settingSchema),
  createBackup:z.boolean().optional(),
});

const mutationSchema=z.object({
  entityType:z.enum(['transaction','account','setting']),
  action:z.enum(['upsert','delete']),
  id:z.string().min(1),
  data:z.unknown().optional(),
  updatedAt:z.string().optional(),
});

const pushMutationsSchema=z.object({
  mutations:z.array(mutationSchema),
});

const MIME_TYPES:Record<string,string>={
  '.html':'text/html; charset=utf-8',
  '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8',
  '.json':'application/json; charset=utf-8',
  '.png':'image/png',
  '.svg':'image/svg+xml',
  '.ico':'image/x-icon',
};

function sendJson(res:ServerResponse,status:number,payload:unknown){
  const body=JSON.stringify(payload);
  res.writeHead(status,{
    'Content-Type':'application/json; charset=utf-8',
    'Access-Control-Allow-Origin':'*',
    'Access-Control-Allow-Headers':'Content-Type, Authorization',
    'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
  });
  res.end(body);
}

async function readJsonBody(req:IncomingMessage):Promise<unknown>{
  return new Promise((resolvePromise,rejectPromise)=>{
    const chunks:Buffer[]=[];
    let total=0;
    req.on('data',(chunk:Buffer)=>{
      total+=chunk.length;
      if(total>MAX_BODY_BYTES){
        rejectPromise(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end',()=>{
      const raw=Buffer.concat(chunks).toString('utf8');
      if(!raw){resolvePromise({});return}
      try{resolvePromise(JSON.parse(raw))}
      catch{rejectPromise(new Error('Invalid JSON payload'))}
    });
    req.on('error',rejectPromise);
  });
}

function tryServeStatic(req:IncomingMessage,res:ServerResponse,staticDir:string|undefined,pathname:string):boolean{
  if(!staticDir||req.method!=='GET')return false;
  const root=resolve(staticDir);
  if(!existsSync(root))return false;
  const rel=pathname==='/'?'index.html':pathname.replace(/^\/+/,'');
  const candidate=resolve(join(root,rel));
  if(!candidate.startsWith(root))return false;
  const file=existsSync(candidate)&&statSync(candidate).isFile()?candidate:join(root,'index.html');
  if(!existsSync(file))return false;
  const mime=MIME_TYPES[extname(file)]||'application/octet-stream';
  res.writeHead(200,{'Content-Type':mime});
  res.end(readFileSync(file));
  return true;
}

export function createBackendServer({
  dbPath='data/finance.db',
  token=process.env.BACKEND_SYNC_TOKEN||'',
  staticDir,
}:{dbPath?:string;token?:string;staticDir?:string}={}){
  const storage=createStorage(dbPath);

  const handleRequest=async(req:IncomingMessage,res:ServerResponse)=>{
    if(req.method==='OPTIONS'){
      res.writeHead(204,{
        'Access-Control-Allow-Origin':'*',
        'Access-Control-Allow-Headers':'Content-Type, Authorization',
        'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
      });
      res.end();
      return;
    }

    const url=new URL(req.url||'/',`http://${req.headers.host||'localhost'}`);
    const pathname=url.pathname;

    if(!pathname.startsWith('/api/')){
      if(tryServeStatic(req,res,staticDir,pathname))return;
      sendJson(res,404,{error:'Not found'});
      return;
    }

    if(pathname==='/api/health'&&req.method==='GET'){
      sendJson(res,200,storage.getHealth());
      return;
    }

    if(token){
      const authHeader=req.headers.authorization||'';
      if(authHeader!==`Bearer ${token}`){
        sendJson(res,401,{error:'Unauthorized'});
        return;
      }
    }

    try{
      if(pathname==='/api/sync'&&req.method==='GET'){
        const since=Number(url.searchParams.get('since')||'0')||0;
        sendJson(res,200,storage.pullSync(since));
        return;
      }

      if(pathname==='/api/sync/push'&&req.method==='POST'){
        const body=await readJsonBody(req);
        const parsed=pushSnapshotSchema.safeParse(body);
        if(!parsed.success){
          sendJson(res,400,{error:'Invalid snapshot payload',details:parsed.error.flatten()});
          return;
        }
        const result=storage.pushSnapshot({
          transactions:parsed.data.transactions as Array<Omit<Tx,'billPhoto'>>,
          accounts:parsed.data.accounts as Account[],
          settings:parsed.data.settings as SettingRow[],
          createBackup:parsed.data.createBackup,
        });
        sendJson(res,200,result);
        return;
      }

      if(pathname==='/api/sync/mutations'&&req.method==='POST'){
        const body=await readJsonBody(req);
        const parsed=pushMutationsSchema.safeParse(body);
        if(!parsed.success){
          sendJson(res,400,{error:'Invalid mutations payload',details:parsed.error.flatten()});
          return;
        }
        const result=storage.pushMutations(parsed.data.mutations as SyncMutation[]);
        sendJson(res,200,result);
        return;
      }

      if(pathname==='/api/backups'&&req.method==='GET'){
        sendJson(res,200,{ok:true,backups:storage.listBackups()});
        return;
      }

      if(pathname==='/api/backups'&&req.method==='POST'){
        const body=await readJsonBody(req) as {note?:string};
        const created=storage.createBackup(typeof body?.note==='string'&&body.note.trim()?body.note.trim():'Manual backup');
        sendJson(res,201,{ok:true,backup:created});
        return;
      }

      if(pathname.startsWith('/api/backups/')&&req.method==='GET'){
        const id=pathname.slice('/api/backups/'.length);
        const snapshot=storage.getBackup(id);
        if(!snapshot){
          sendJson(res,404,{error:'Backup not found'});
          return;
        }
        sendJson(res,200,{ok:true,snapshot});
        return;
      }

      sendJson(res,404,{error:'Endpoint not found'});
    }catch(error){
      const message=error instanceof Error?error.message:'Internal server error';
      const status=message==='Payload too large'?413:message==='Invalid JSON payload'?400:500;
      sendJson(res,status,{error:message});
    }
  };

  const server:Server=createServer((req,res)=>{
    void handleRequest(req,res);
  });

  return{
    server,
    storage,
    handleRequest,
    close:async()=>{
      if(server.listening)await new Promise<void>(resolveClose=>server.close(()=>resolveClose()));
      storage.close();
    },
  };
}

const isEntrypoint=process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href;
if(isEntrypoint){
  const port=Number(process.env.PORT||'8787');
  const dbPath=process.env.FINANCE_DB_PATH||'data/finance.db';
  const staticDir=(process.env.SERVE_STATIC==='true'||process.argv.includes('--static'))?'dist':undefined;
  const instance=createBackendServer({dbPath,staticDir});
  instance.server.listen(port,'127.0.0.1',()=>{
    console.log(`Finch sync backend listening on http://127.0.0.1:${port} (SQLite: ${dbPath})`);
  });
}
