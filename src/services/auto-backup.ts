import type {Account,Tx} from '../types';
import {db} from './db';
import {scopedStorageKey} from './auth';

export const AUTO_BACKUP_STORAGE_KEY='finch-finance:auto-backup';

export type BackupSnapshot={
  version:1;
  updatedAt:string;
  transactions:Array<Omit<Tx,'billPhoto'>>;
  accounts:Account[];
  settings:Array<{key:string;value:unknown}>;
};

export type BackupFileHandle={
  name:string;
  createWritable?:()=>Promise<{write:(data:string)=>Promise<void>;close:()=>Promise<void>}>;
};

export function buildBackupSnapshot(transactions:Tx[],accounts:Account[],settings:Array<{key:string;value:unknown}>,updatedAt=new Date().toISOString()):BackupSnapshot{
  return{
    version:1,
    updatedAt,
    transactions:transactions.map(({billPhoto:_photo,...rest})=>rest),
    accounts,
    settings,
  };
}

let linkedBackupHandle:BackupFileHandle|null=null;
let debounceTimer:ReturnType<typeof setTimeout>|null=null;
let pendingIdle=false;
let runningBackup=false;
let queuedAgain=false;

export function setBackupFileHandle(handle:BackupFileHandle|null){
  linkedBackupHandle=handle;
}

export function getBackupFileHandle():BackupFileHandle|null{
  return linkedBackupHandle;
}

export async function runAutoBackupNow():Promise<BackupSnapshot>{
  const[transactions,accounts,settings]=await Promise.all([
    db.transactions.toArray(),
    db.accounts.toArray(),
    db.settings.toArray(),
  ]);
  const snapshot=buildBackupSnapshot(transactions,accounts,settings);
  const json=JSON.stringify(snapshot);
  try{
    if(typeof localStorage!=='undefined')localStorage.setItem(scopedStorageKey(AUTO_BACKUP_STORAGE_KEY),json);
  }catch{
    // Ignore storage quota errors so auto-backup never interrupts dashboard actions.
  }
  if(linkedBackupHandle?.createWritable){
    try{
      const writable=await linkedBackupHandle.createWritable();
      await writable.write(json);
      await writable.close();
    }catch{
      // Keep local backup intact if file handle permission expired.
    }
  }
  return snapshot;
}

function runWhenIdle(task:()=>void){
  const ric=(globalThis as typeof globalThis&{requestIdleCallback?:(cb:()=>void,opts?:{timeout:number})=>number}).requestIdleCallback;
  if(typeof ric==='function'){
    ric(task,{timeout:2000});
    return;
  }
  setTimeout(task,0);
}

export function scheduleAutoBackup(onComplete?:(snapshot:BackupSnapshot)=>void){
  if(debounceTimer)clearTimeout(debounceTimer);
  debounceTimer=setTimeout(()=>{
    debounceTimer=null;
    if(pendingIdle)return;
    pendingIdle=true;
    runWhenIdle(()=>{
      pendingIdle=false;
      if(runningBackup){queuedAgain=true;return}
      runningBackup=true;
      void runAutoBackupNow()
        .then(snapshot=>{onComplete?.(snapshot)})
        .catch(()=>{})
        .finally(()=>{
          runningBackup=false;
          if(queuedAgain){queuedAgain=false;scheduleAutoBackup(onComplete)}
        });
    });
  },400);
}

export function readAutoBackup():BackupSnapshot|null{
  try{
    if(typeof localStorage==='undefined')return null;
    const raw=localStorage.getItem(scopedStorageKey(AUTO_BACKUP_STORAGE_KEY));
    if(!raw)return null;
    const parsed=JSON.parse(raw) as Partial<BackupSnapshot>;
    if(!Array.isArray(parsed.transactions)||!Array.isArray(parsed.accounts)||!Array.isArray(parsed.settings))return null;
    return parsed as BackupSnapshot;
  }catch{
    return null;
  }
}

export async function restoreBackupSnapshot(snapshot:BackupSnapshot){
  if(!Array.isArray(snapshot.transactions)||!Array.isArray(snapshot.accounts)||!Array.isArray(snapshot.settings)){
    throw new Error('Invalid backup file format.');
  }
  await db.transaction('rw',db.transactions,db.accounts,db.settings,async()=>{
    await db.transactions.clear();
    await db.accounts.clear();
    await db.settings.clear();
    if(snapshot.transactions.length)await db.transactions.bulkAdd(snapshot.transactions as Tx[]);
    if(snapshot.accounts.length)await db.accounts.bulkAdd(snapshot.accounts);
    if(snapshot.settings.length)await db.settings.bulkAdd(snapshot.settings);
  });
}
