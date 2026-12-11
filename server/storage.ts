import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import type {Account,SplitShare,Tx} from '../src/types.ts';

export type SettingRow={key:string;value:unknown};

export type SyncSnapshot={
  version:1;
  updatedAt:string;
  syncSeq:number;
  transactions:Array<Omit<Tx,'billPhoto'>>;
  accounts:Account[];
  settings:SettingRow[];
};

export type SyncMutation={
  entityType:'transaction'|'account'|'setting';
  action:'upsert'|'delete';
  id:string;
  data?:unknown;
  updatedAt?:string;
};

export type BackupSummary={
  id:string;
  createdAt:string;
  note:string;
  transactionCount:number;
  accountCount:number;
};

const toPaise=(amount:number|undefined):number=>Math.round((Number(amount)||0)*100);
const fromPaise=(paise:number|null|undefined):number=>Number((((paise as number|null|undefined)??0)/100).toFixed(2));
const parseJson=<T>(raw:unknown,fallback:T):T=>{
  if(typeof raw!=='string'||!raw)return fallback;
  try{return JSON.parse(raw) as T}catch{return fallback}
};

export function createStorage(dbPath='data/finance.db'){
  if(dbPath!==':memory:')mkdirSync(dirname(dbPath),{recursive:true});
  const db=new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      institution TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL,
      balance_paise INTEGER NOT NULL DEFAULT 0,
      limit_paise INTEGER,
      show_tile INTEGER NOT NULL DEFAULT 1,
      bill_due_day INTEGER,
      bill_paid_month TEXT,
      bill_paid_expense_id TEXT,
      bill_paid_income_id TEXT,
      bill_paid_amount_paise INTEGER,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      created_at TEXT,
      description TEXT NOT NULL,
      merchant TEXT NOT NULL,
      amount_paise INTEGER NOT NULL DEFAULT 0,
      type TEXT NOT NULL,
      category TEXT NOT NULL,
      account TEXT NOT NULL,
      payment TEXT NOT NULL,
      person TEXT,
      notes TEXT,
      tags_json TEXT,
      reference_number TEXT,
      classification TEXT,
      import_source TEXT,
      reviewed INTEGER NOT NULL DEFAULT 0,
      extra INTEGER NOT NULL DEFAULT 0,
      is_write_off INTEGER NOT NULL DEFAULT 0,
      pending_receivable INTEGER NOT NULL DEFAULT 0,
      split_group_id TEXT,
      split_person TEXT,
      reverse_of_transaction_id TEXT,
      write_off_of_transaction_id TEXT,
      subtotal_paise INTEGER,
      gst_rate REAL,
      gst_amount_paise INTEGER,
      recurring_payment_id TEXT,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions(account);
    CREATE INDEX IF NOT EXISTS idx_tx_split_group ON transactions(split_group_id);
  `);
  const txCols=db.prepare('PRAGMA table_info(transactions)').all() as Array<{name:string}>;
  if(!txCols.some(col=>col.name==='pending_receivable')){
    db.exec('ALTER TABLE transactions ADD COLUMN pending_receivable INTEGER NOT NULL DEFAULT 0');
  }
  db.exec(`

    CREATE TABLE IF NOT EXISTS split_shares (
      id TEXT PRIMARY KEY,
      transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      share_order INTEGER NOT NULL,
      name TEXT NOT NULL,
      paid_by TEXT,
      base_amount_paise INTEGER,
      gst_amount_paise INTEGER,
      gst_rate REAL,
      amount_paise INTEGER NOT NULL DEFAULT 0,
      paid INTEGER NOT NULL DEFAULT 0,
      paid_transaction_id TEXT,
      write_off INTEGER NOT NULL DEFAULT 0,
      write_off_transaction_id TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sync_log (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS backups (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      transaction_count INTEGER NOT NULL DEFAULT 0,
      account_count INTEGER NOT NULL DEFAULT 0,
      snapshot_json TEXT NOT NULL
    );
  `);

  function runInTx<T>(fn:()=>T):T{
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=fn();
      db.exec('COMMIT');
      return result;
    }catch(error){
      try{db.exec('ROLLBACK')}catch{}
      throw error;
    }
  }

  function currentSyncSeq():number{
    const row=db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM sync_log').get() as {seq?:number};
    return Number(row?.seq??0);
  }

  function logSync(entityType:SyncMutation['entityType'],entityId:string,action:SyncMutation['action'],updatedAt:string){
    db.prepare('INSERT INTO sync_log (entity_type, entity_id, action, updated_at) VALUES (?, ?, ?, ?)').run(entityType,entityId,action,updatedAt);
  }

  function upsertAccountRow(account:Account,updatedAt:string){
    db.prepare(`
      INSERT INTO accounts (
        id, name, institution, type, balance_paise, limit_paise, show_tile,
        bill_due_day, bill_paid_month, bill_paid_expense_id, bill_paid_income_id,
        bill_paid_amount_paise, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name,
        institution=excluded.institution,
        type=excluded.type,
        balance_paise=excluded.balance_paise,
        limit_paise=excluded.limit_paise,
        show_tile=excluded.show_tile,
        bill_due_day=excluded.bill_due_day,
        bill_paid_month=excluded.bill_paid_month,
        bill_paid_expense_id=excluded.bill_paid_expense_id,
        bill_paid_income_id=excluded.bill_paid_income_id,
        bill_paid_amount_paise=excluded.bill_paid_amount_paise,
        updated_at=excluded.updated_at,
        deleted_at=NULL
    `).run(
      account.id,
      account.name,
      account.institution||'',
      account.type,
      toPaise(account.balance),
      account.limit!=null?toPaise(account.limit):null,
      account.showTile===false?0:1,
      account.billDueDay??null,
      account.billPaidMonth??null,
      account.billPaidExpenseId??null,
      account.billPaidIncomeId??null,
      account.billPaidAmount!=null?toPaise(account.billPaidAmount):null,
      updatedAt,
    );
  }

  function upsertTransactionRow(tx:Omit<Tx,'billPhoto'>,updatedAt:string){
    db.prepare(`
      INSERT INTO transactions (
        id, date, created_at, description, merchant, amount_paise, type, category, account, payment,
        person, notes, tags_json, reference_number, classification, import_source,
        reviewed, extra, is_write_off, pending_receivable, split_group_id, split_person,
        reverse_of_transaction_id, write_off_of_transaction_id,
        subtotal_paise, gst_rate, gst_amount_paise, recurring_payment_id,
        updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
      ON CONFLICT(id) DO UPDATE SET
        date=excluded.date,
        created_at=excluded.created_at,
        description=excluded.description,
        merchant=excluded.merchant,
        amount_paise=excluded.amount_paise,
        type=excluded.type,
        category=excluded.category,
        account=excluded.account,
        payment=excluded.payment,
        person=excluded.person,
        notes=excluded.notes,
        tags_json=excluded.tags_json,
        reference_number=excluded.reference_number,
        classification=excluded.classification,
        import_source=excluded.import_source,
        reviewed=excluded.reviewed,
        extra=excluded.extra,
        is_write_off=excluded.is_write_off,
        pending_receivable=excluded.pending_receivable,
        split_group_id=excluded.split_group_id,
        split_person=excluded.split_person,
        reverse_of_transaction_id=excluded.reverse_of_transaction_id,
        write_off_of_transaction_id=excluded.write_off_of_transaction_id,
        subtotal_paise=excluded.subtotal_paise,
        gst_rate=excluded.gst_rate,
        gst_amount_paise=excluded.gst_amount_paise,
        recurring_payment_id=excluded.recurring_payment_id,
        updated_at=excluded.updated_at,
        deleted_at=NULL
    `).run(
      tx.id,
      tx.date,
      tx.createdAt??null,
      tx.description,
      tx.merchant,
      toPaise(tx.amount),
      tx.type,
      tx.category,
      tx.account,
      tx.payment,
      tx.person??null,
      tx.notes??null,
      tx.tags?.length?JSON.stringify(tx.tags):null,
      tx.referenceNumber??null,
      tx.classification??null,
      tx.importSource??null,
      tx.reviewed?1:0,
      tx.extra?1:0,
      tx.isWriteOff?1:0,
      tx.pendingReceivable?1:0,
      tx.splitGroupId??null,
      tx.splitPerson??null,
      tx.reverseOfTransactionId??null,
      tx.writeOffOfTransactionId??null,
      tx.subtotal!=null?toPaise(tx.subtotal):null,
      tx.gstRate??null,
      tx.gstAmount!=null?toPaise(tx.gstAmount):null,
      tx.recurringPaymentId??null,
      updatedAt,
    );

    db.prepare('DELETE FROM split_shares WHERE transaction_id = ?').run(tx.id);
    if(tx.splitShares?.length){
      const insertShare=db.prepare(`
        INSERT INTO split_shares (
          id, transaction_id, share_order, name, paid_by, base_amount_paise,
          gst_amount_paise, gst_rate, amount_paise, paid, paid_transaction_id,
          write_off, write_off_transaction_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      tx.splitShares.forEach((share,index)=>{
        insertShare.run(
          `${tx.id}:${index}`,
          tx.id,
          index,
          share.name,
          share.paidBy??null,
          share.baseAmount!=null?toPaise(share.baseAmount):null,
          share.gstAmount!=null?toPaise(share.gstAmount):null,
          share.gstRate??null,
          toPaise(share.amount),
          share.paid?1:0,
          share.paidTransactionId??null,
          share.writeOff?1:0,
          share.writeOffTransactionId??null,
        );
      });
    }
  }

  function upsertSettingRow(setting:SettingRow,updatedAt:string){
    db.prepare(`
      INSERT INTO settings (key, value_json, updated_at, deleted_at)
      VALUES (?, ?, ?, NULL)
      ON CONFLICT(key) DO UPDATE SET
        value_json=excluded.value_json,
        updated_at=excluded.updated_at,
        deleted_at=NULL
    `).run(setting.key,JSON.stringify(setting.value??null),updatedAt);
  }

  function getSnapshot():SyncSnapshot{
    const accountRows=db.prepare('SELECT * FROM accounts WHERE deleted_at IS NULL ORDER BY name ASC').all() as Record<string,unknown>[];
    const txRows=db.prepare('SELECT * FROM transactions WHERE deleted_at IS NULL ORDER BY date DESC, created_at DESC').all() as Record<string,unknown>[];
    const shareRows=db.prepare('SELECT * FROM split_shares ORDER BY share_order ASC').all() as Record<string,unknown>[];
    const settingRows=db.prepare('SELECT key, value_json FROM settings WHERE deleted_at IS NULL ORDER BY key ASC').all() as Record<string,unknown>[];

    const sharesByTx=new Map<string,SplitShare[]>();
    for(const row of shareRows){
      const txId=String(row.transaction_id);
      const list=sharesByTx.get(txId)||[];
      list.push({
        name:String(row.name),
        amount:fromPaise(row.amount_paise as number),
        paid:Boolean(row.paid),
        ...(row.paid_by?{paidBy:String(row.paid_by)}:{}),
        ...(row.base_amount_paise!=null?{baseAmount:fromPaise(row.base_amount_paise as number)}:{}),
        ...(row.gst_amount_paise!=null?{gstAmount:fromPaise(row.gst_amount_paise as number)}:{}),
        ...(row.gst_rate!=null?{gstRate:Number(row.gst_rate)}:{}),
        ...(row.paid_transaction_id?{paidTransactionId:String(row.paid_transaction_id)}:{}),
        ...(row.write_off?{writeOff:true}:{}),
        ...(row.write_off_transaction_id?{writeOffTransactionId:String(row.write_off_transaction_id)}:{}),
      });
      sharesByTx.set(txId,list);
    }

    const accounts:Account[]=accountRows.map(row=>({
      id:String(row.id),
      name:String(row.name),
      institution:String(row.institution||''),
      type:String(row.type),
      balance:fromPaise(row.balance_paise as number),
      ...(row.limit_paise!=null?{limit:fromPaise(row.limit_paise as number)}:{}),
      showTile:row.show_tile===0?false:true,
      ...(row.bill_due_day!=null?{billDueDay:Number(row.bill_due_day)}:{}),
      ...(row.bill_paid_month?{billPaidMonth:String(row.bill_paid_month)}:{}),
      ...(row.bill_paid_expense_id?{billPaidExpenseId:String(row.bill_paid_expense_id)}:{}),
      ...(row.bill_paid_income_id?{billPaidIncomeId:String(row.bill_paid_income_id)}:{}),
      ...(row.bill_paid_amount_paise!=null?{billPaidAmount:fromPaise(row.bill_paid_amount_paise as number)}:{}),
    }));

    const transactions:Array<Omit<Tx,'billPhoto'>>=txRows.map(row=>{
      const id=String(row.id);
      const shares=sharesByTx.get(id);
      const tags=parseJson<string[]|undefined>(row.tags_json,undefined);
      return{
        id,
        date:String(row.date),
        ...(row.created_at?{createdAt:String(row.created_at)}:{}),
        description:String(row.description),
        merchant:String(row.merchant),
        amount:fromPaise(row.amount_paise as number),
        type:String(row.type) as Tx['type'],
        category:String(row.category),
        account:String(row.account),
        payment:String(row.payment),
        ...(row.person?{person:String(row.person)}:{}),
        ...(row.notes?{notes:String(row.notes)}:{}),
        ...(tags?.length?{tags}:{}),
        ...(row.reference_number?{referenceNumber:String(row.reference_number)}:{}),
        ...(row.classification?{classification:String(row.classification)}:{}),
        ...(row.import_source?{importSource:String(row.import_source)}:{}),
        reviewed:Boolean(row.reviewed),
        ...(row.extra?{extra:true}:{}),
        ...(row.is_write_off?{isWriteOff:true}:{}),
        ...(row.pending_receivable?{pendingReceivable:true}:{}),
        ...(row.split_group_id?{splitGroupId:String(row.split_group_id)}:{}),
        ...(shares?.length?{splitShares:shares}:{}),
        ...(row.split_person?{splitPerson:String(row.split_person)}:{}),
        ...(row.reverse_of_transaction_id?{reverseOfTransactionId:String(row.reverse_of_transaction_id)}:{}),
        ...(row.write_off_of_transaction_id?{writeOffOfTransactionId:String(row.write_off_of_transaction_id)}:{}),
        ...(row.subtotal_paise!=null?{subtotal:fromPaise(row.subtotal_paise as number)}:{}),
        ...(row.gst_rate!=null?{gstRate:Number(row.gst_rate)}:{}),
        ...(row.gst_amount_paise!=null?{gstAmount:fromPaise(row.gst_amount_paise as number)}:{}),
        ...(row.recurring_payment_id?{recurringPaymentId:String(row.recurring_payment_id)}:{}),
      };
    });

    const settings:SettingRow[]=settingRows.map(row=>({
      key:String(row.key),
      value:parseJson(row.value_json,null),
    }));

    return{
      version:1,
      updatedAt:new Date().toISOString(),
      syncSeq:currentSyncSeq(),
      transactions,
      accounts,
      settings,
    };
  }

  function pushSnapshot(payload:{transactions:Array<Omit<Tx,'billPhoto'>>;accounts:Account[];settings:SettingRow[];createBackup?:boolean}){
    const updatedAt=new Date().toISOString();
    return runInTx(()=>{
      const incomingTxIds=new Set(payload.transactions.map(t=>t.id));
      const incomingAccountIds=new Set(payload.accounts.map(a=>a.id));
      const incomingSettingKeys=new Set(payload.settings.map(s=>s.key));

      const existingTxIds=(db.prepare('SELECT id FROM transactions WHERE deleted_at IS NULL').all() as Array<{id:string}>).map(r=>r.id);
      for(const id of existingTxIds){
        if(!incomingTxIds.has(id)){
          db.prepare('DELETE FROM split_shares WHERE transaction_id = ?').run(id);
          db.prepare('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?').run(updatedAt,updatedAt,id);
          logSync('transaction',id,'delete',updatedAt);
        }
      }

      const existingAccIds=(db.prepare('SELECT id FROM accounts WHERE deleted_at IS NULL').all() as Array<{id:string}>).map(r=>r.id);
      for(const id of existingAccIds){
        if(!incomingAccountIds.has(id)){
          db.prepare('UPDATE accounts SET deleted_at = ?, updated_at = ? WHERE id = ?').run(updatedAt,updatedAt,id);
          logSync('account',id,'delete',updatedAt);
        }
      }

      const existingSettingKeys=(db.prepare('SELECT key FROM settings WHERE deleted_at IS NULL').all() as Array<{key:string}>).map(r=>r.key);
      for(const key of existingSettingKeys){
        if(!incomingSettingKeys.has(key)){
          db.prepare('UPDATE settings SET deleted_at = ?, updated_at = ? WHERE key = ?').run(updatedAt,updatedAt,key);
          logSync('setting',key,'delete',updatedAt);
        }
      }

      for(const acc of payload.accounts){
        upsertAccountRow(acc,updatedAt);
        logSync('account',acc.id,'upsert',updatedAt);
      }
      for(const tx of payload.transactions){
        upsertTransactionRow(tx,updatedAt);
        logSync('transaction',tx.id,'upsert',updatedAt);
      }
      for(const setting of payload.settings){
        upsertSettingRow(setting,updatedAt);
        logSync('setting',setting.key,'upsert',updatedAt);
      }

      if(payload.createBackup){
        const snap=getSnapshot();
        const backupId=randomUUID();
        db.prepare(`
          INSERT INTO backups (id, created_at, note, transaction_count, account_count, snapshot_json)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(backupId,updatedAt,'Auto sync snapshot',snap.transactions.length,snap.accounts.length,JSON.stringify(snap));
        db.prepare('DELETE FROM backups WHERE id NOT IN (SELECT id FROM backups ORDER BY created_at DESC LIMIT 30)').run();
      }

      return{
        ok:true as const,
        syncSeq:currentSyncSeq(),
        updatedAt,
        counts:{
          transactions:payload.transactions.length,
          accounts:payload.accounts.length,
          settings:payload.settings.length,
        },
      };
    });
  }

  function pushMutations(mutations:SyncMutation[]){
    const fallbackNow=new Date().toISOString();
    return runInTx(()=>{
      for(const mut of mutations){
        const ts=mut.updatedAt||fallbackNow;
        if(mut.entityType==='transaction'){
          if(mut.action==='delete'){
            db.prepare('DELETE FROM split_shares WHERE transaction_id = ?').run(mut.id);
            db.prepare('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?').run(ts,ts,mut.id);
          }else if(mut.data){
            upsertTransactionRow(mut.data as Omit<Tx,'billPhoto'>,ts);
          }
          logSync('transaction',mut.id,mut.action,ts);
        }else if(mut.entityType==='account'){
          if(mut.action==='delete'){
            db.prepare('UPDATE accounts SET deleted_at = ?, updated_at = ? WHERE id = ?').run(ts,ts,mut.id);
          }else if(mut.data){
            upsertAccountRow(mut.data as Account,ts);
          }
          logSync('account',mut.id,mut.action,ts);
        }else if(mut.entityType==='setting'){
          if(mut.action==='delete'){
            db.prepare('UPDATE settings SET deleted_at = ?, updated_at = ? WHERE key = ?').run(ts,ts,mut.id);
          }else{
            upsertSettingRow({key:mut.id,value:mut.data},ts);
          }
          logSync('setting',mut.id,mut.action,ts);
        }
      }
      return{ok:true as const,syncSeq:currentSyncSeq(),applied:mutations.length,updatedAt:fallbackNow};
    });
  }

  function pullSync(sinceSeq=0){
    const snapshot=getSnapshot();
    const changes=db.prepare('SELECT seq, entity_type AS entityType, entity_id AS entityId, action, updated_at AS updatedAt FROM sync_log WHERE seq > ? ORDER BY seq ASC LIMIT 500').all(sinceSeq);
    return{
      ok:true as const,
      syncSeq:snapshot.syncSeq,
      snapshot,
      changes,
    };
  }

  function createBackup(note='Manual backup'):BackupSummary{
    const snap=getSnapshot();
    const id=randomUUID();
    const createdAt=new Date().toISOString();
    db.prepare(`
      INSERT INTO backups (id, created_at, note, transaction_count, account_count, snapshot_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id,createdAt,note,snap.transactions.length,snap.accounts.length,JSON.stringify(snap));
    db.prepare('DELETE FROM backups WHERE id NOT IN (SELECT id FROM backups ORDER BY created_at DESC LIMIT 30)').run();
    return{id,createdAt,note,transactionCount:snap.transactions.length,accountCount:snap.accounts.length};
  }

  function listBackups(limit=20):BackupSummary[]{
    const rows=db.prepare('SELECT id, created_at AS createdAt, note, transaction_count AS transactionCount, account_count AS accountCount FROM backups ORDER BY created_at DESC LIMIT ?').all(limit) as Record<string,unknown>[];
    return rows.map(r=>({
      id:String(r.id),
      createdAt:String(r.createdAt),
      note:String(r.note||''),
      transactionCount:Number(r.transactionCount||0),
      accountCount:Number(r.accountCount||0),
    }));
  }

  function getBackup(id:string):SyncSnapshot|null{
    const row=db.prepare('SELECT snapshot_json AS snapshotJson FROM backups WHERE id = ?').get(id) as {snapshotJson?:string}|undefined;
    if(!row?.snapshotJson)return null;
    return parseJson<SyncSnapshot|null>(row.snapshotJson,null);
  }

  function getHealth(){
    const txCount=(db.prepare('SELECT COUNT(*) AS count FROM transactions WHERE deleted_at IS NULL').get() as {count?:number})?.count??0;
    const accCount=(db.prepare('SELECT COUNT(*) AS count FROM accounts WHERE deleted_at IS NULL').get() as {count?:number})?.count??0;
    const setCount=(db.prepare('SELECT COUNT(*) AS count FROM settings WHERE deleted_at IS NULL').get() as {count?:number})?.count??0;
    const backupCount=(db.prepare('SELECT COUNT(*) AS count FROM backups').get() as {count?:number})?.count??0;
    return{
      ok:true as const,
      dbPath,
      syncSeq:currentSyncSeq(),
      counts:{
        transactions:Number(txCount),
        accounts:Number(accCount),
        settings:Number(setCount),
        backups:Number(backupCount),
      },
    };
  }

  return{
    getHealth,
    getSnapshot,
    pushSnapshot,
    pushMutations,
    pullSync,
    createBackup,
    listBackups,
    getBackup,
    close:()=>db.close(),
  };
}
