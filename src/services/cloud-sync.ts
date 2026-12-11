import {buildBackupSnapshot,restoreBackupSnapshot,type BackupSnapshot} from './auto-backup';
import {db} from './db';
import {scopedStorageKey} from './auth';

export const CLOUD_SYNC_STORAGE_KEY='finch-finance:cloud-sync';

export type CloudSyncConfig={
  apiBase:string;
  token:string;
  enabled:boolean;
  lastSyncSeq:number;
  lastSyncedAt:string;
  pendingChanges:boolean;
  lastError:string;
};

export type BackendHealth={
  ok:boolean;
  dbPath:string;
  syncSeq:number;
  counts:{transactions:number;accounts:number;settings:number;backups:number};
};

export type ServerBackupSummary={
  id:string;
  createdAt:string;
  note:string;
  transactionCount:number;
  accountCount:number;
};

const defaultConfig:CloudSyncConfig={
  apiBase:'/api',
  token:'',
  enabled:false,
  lastSyncSeq:0,
  lastSyncedAt:'',
  pendingChanges:false,
  lastError:'',
};

export function normalizeApiBase(raw:string):string{
  const trimmed=(raw||'').trim().replace(/\/+$/,'');
  return trimmed||'/api';
}

export function readCloudSyncConfig():CloudSyncConfig{
  try{
    if(typeof localStorage==='undefined')return{...defaultConfig};
    const raw=localStorage.getItem(scopedStorageKey(CLOUD_SYNC_STORAGE_KEY));
    if(!raw)return{...defaultConfig};
    return{...defaultConfig,...(JSON.parse(raw) as Partial<CloudSyncConfig>)};
  }catch{
    return{...defaultConfig};
  }
}

export function saveCloudSyncConfig(patch:Partial<CloudSyncConfig>):CloudSyncConfig{
  const next={
    ...readCloudSyncConfig(),
    ...patch,
  };
  next.apiBase=normalizeApiBase(next.apiBase);
  try{
    if(typeof localStorage!=='undefined')localStorage.setItem(scopedStorageKey(CLOUD_SYNC_STORAGE_KEY),JSON.stringify(next));
  }catch{
    // Ignore storage quota errors so sync metadata never blocks UI state.
  }
  return next;
}

function buildHeaders(token:string,withJson=false):Record<string,string>{
  const headers:Record<string,string>={};
  if(withJson)headers['Content-Type']='application/json';
  if(token.trim())headers.Authorization=`Bearer ${token.trim()}`;
  return headers;
}

async function requestJson<T>(url:string,init?:RequestInit):Promise<T>{
  const response=await fetch(url,init);
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
    const message=(data as {error?:string})?.error||`HTTP ${response.status}`;
    throw new Error(message);
  }
  return data as T;
}

export async function checkBackendHealth(override?:Partial<CloudSyncConfig>):Promise<BackendHealth>{
  const config=override?{...readCloudSyncConfig(),...override}:readCloudSyncConfig();
  const base=normalizeApiBase(config.apiBase);
  return requestJson<BackendHealth>(`${base}/health`,{
    method:'GET',
    headers:buildHeaders(config.token),
  });
}

export async function pushToBackend(createBackup=false,override?:Partial<CloudSyncConfig>):Promise<CloudSyncConfig>{
  const config=override?{...readCloudSyncConfig(),...override}:readCloudSyncConfig();
  const base=normalizeApiBase(config.apiBase);
  const[transactions,accounts,settings]=await Promise.all([
    db.transactions.toArray(),
    db.accounts.toArray(),
    db.settings.toArray(),
  ]);
  const snapshot=buildBackupSnapshot(transactions,accounts,settings);
  const result=await requestJson<{ok:boolean;syncSeq:number;updatedAt:string}>(`${base}/sync/push`,{
    method:'POST',
    headers:buildHeaders(config.token,true),
    body:JSON.stringify({
      transactions:snapshot.transactions,
      accounts:snapshot.accounts,
      settings:snapshot.settings,
      createBackup,
    }),
  });
  return saveCloudSyncConfig({
    ...config,
    lastSyncSeq:result.syncSeq,
    lastSyncedAt:result.updatedAt,
    pendingChanges:false,
    lastError:'',
  });
}

export async function pullFromBackend(override?:Partial<CloudSyncConfig>):Promise<{config:CloudSyncConfig;snapshot:BackupSnapshot}>{
  const config=override?{...readCloudSyncConfig(),...override}:readCloudSyncConfig();
  const base=normalizeApiBase(config.apiBase);
  const result=await requestJson<{ok:boolean;syncSeq:number;snapshot:BackupSnapshot}>(`${base}/sync?since=${config.lastSyncSeq}`,{
    method:'GET',
    headers:buildHeaders(config.token),
  });
  await restoreBackupSnapshot(result.snapshot);
  const updated=saveCloudSyncConfig({
    ...config,
    lastSyncSeq:result.syncSeq,
    lastSyncedAt:new Date().toISOString(),
    pendingChanges:false,
    lastError:'',
  });
  return{config:updated,snapshot:result.snapshot};
}

export async function listServerBackups(override?:Partial<CloudSyncConfig>):Promise<ServerBackupSummary[]>{
  const config=override?{...readCloudSyncConfig(),...override}:readCloudSyncConfig();
  const base=normalizeApiBase(config.apiBase);
  const result=await requestJson<{ok:boolean;backups:ServerBackupSummary[]}>(`${base}/backups`,{
    method:'GET',
    headers:buildHeaders(config.token),
  });
  return result.backups||[];
}

export async function createServerBackup(note='Manual cloud backup',override?:Partial<CloudSyncConfig>):Promise<ServerBackupSummary>{
  const config=override?{...readCloudSyncConfig(),...override}:readCloudSyncConfig();
  const base=normalizeApiBase(config.apiBase);
  const result=await requestJson<{ok:boolean;backup:ServerBackupSummary}>(`${base}/backups`,{
    method:'POST',
    headers:buildHeaders(config.token,true),
    body:JSON.stringify({note}),
  });
  return result.backup;
}

let syncTimer:ReturnType<typeof setTimeout>|null=null;
let syncRunning=false;
let syncQueuedAgain=false;

export function scheduleCloudSync(onComplete?:(config:CloudSyncConfig)=>void){
  const existing=readCloudSyncConfig();
  if(!existing.enabled)return;
  const current=saveCloudSyncConfig({pendingChanges:true});
  onComplete?.(current);
  if(syncTimer)clearTimeout(syncTimer);
  syncTimer=setTimeout(()=>{
    syncTimer=null;
    if(syncRunning){syncQueuedAgain=true;return}
    syncRunning=true;
    void pushToBackend(false)
      .then(updated=>{onComplete?.(updated)})
      .catch(error=>{
        const failed=saveCloudSyncConfig({
          pendingChanges:true,
          lastError:error instanceof Error?error.message:'Sync failed',
        });
        onComplete?.(failed);
      })
      .finally(()=>{
        syncRunning=false;
        if(syncQueuedAgain){
          syncQueuedAgain=false;
          scheduleCloudSync(onComplete);
        }
      });
  },800);
}
