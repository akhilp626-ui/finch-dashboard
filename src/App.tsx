import {useEffect,useMemo,useState,type KeyboardEvent,type MouseEvent} from 'react';
import {Activity,ArrowDownLeft,ArrowLeft,ArrowRight,ArrowUpRight,CalendarDays,CreditCard,FolderOpen,LayoutDashboard,LogOut,Plus,Search,Settings,Trash2,UsersRound,X} from 'lucide-react';
import {Area,AreaChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {BatchTransactionForm} from './components/BatchTransactionForm';
import {MaskedValue} from './components/MaskedValue';
import {groupOptionsFromTransactions} from './services/batch-transactions';
import {AccountsSection} from './components/AccountsSection';
import {UpcomingPaymentTile} from './components/UpcomingPaymentTile';
import {RecurringPaymentsSection,type RecurringItem} from './components/RecurringPaymentsSection';
import {AccountBalanceTile} from './components/AccountBalanceTile';
import {ManualOverviewTiles,moveTileInOrder,orderOverviewTiles,reorderTileToTarget,type ManualTile} from './components/ManualOverviewTiles';
import {GroupSplitSection} from './components/GroupSplitSection';
import {OverviewReports} from './components/OverviewReports';
import {CreatableCombo} from './components/CreatableCombo';
import {createCustomOption,renameCustomOption,type CustomOptions,type OptionGroup} from './services/custom-options';
import {db,preferences} from './services/db';
import {indexSplitTransactions,settleShare} from './services/split-settlement';
import {buildPersonSettlementTransactions,summarizePersonBalances,type PersonBalanceSummary} from './services/personal-balances';
import {getBackupFileHandle,readAutoBackup,restoreBackupSnapshot,runAutoBackupNow,scheduleAutoBackup,setBackupFileHandle,type BackupFileHandle} from './services/auto-backup';
import {checkBackendHealth,createServerBackup,pullFromBackend,pushToBackend,readCloudSyncConfig,saveCloudSyncConfig,scheduleCloudSync,type CloudSyncConfig} from './services/cloud-sync';
import {buildGitHubSetupLink,consumeGitHubSetupFromHash,pullFromGitHub,pullFromGitHubIfNewer,pushToGitHub,readGitHubSyncConfig,saveGitHubSyncConfig,scheduleGitHubSync,testGitHubConnection,type GitHubSyncConfig} from './services/github-sync';
import {accountMetrics,aggregateAccountMetrics,creditBillDueInfo,currentAccountBalance} from './services/account-balances';
import {formatCurrency} from './services/currency-format';
import {transactionsForPeriod,type OverviewPeriod} from './services/overview-period';
import {newestTransactionsFirst} from './services/transaction-sort';
import {makePaidReversal,makeWriteOffReversal,paidTransactionIds,reverseTransactionType,writeOffTransactionIds} from './services/transaction-reversals';
import {changeUserPassword,isAdminUser,listUsers,registerUser,type UserAccount} from './services/auth';
import type {Account,Preferences,PrivacyMask,Tx} from './types';
import featuresGuideMd from '../docs/FEATURES.md?raw';

const nav=[['Overview',LayoutDashboard],['Transactions',ArrowUpRight],['Pending Receivables',ArrowDownLeft],['Accounts & cards',CreditCard],['Recurring payments',CalendarDays],['Reports',FolderOpen],['Group splits',UsersRound],['Settings',Settings]] as const;
const categoriesDefault=['Food','Rent','Transport','Shopping','Bills','Health','Other','Salary','Uncategorized'];
const paymentDefault=['Cash','UPI_SuperMoney','UPI_GPAY','Debit card','Credit card','Bank transfer'];
const today=()=>{const now=new Date();return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)};

export default function App({currentUser,onSignOut,onUsersChange}:{currentUser?:UserAccount;onSignOut?:()=>void;onUsersChange?:()=>void}={}){
  const activeUsername=currentUser?.username||'Akhil';
  const activeUserId=currentUser?.id||'akhil';
  const canManageUsers=isAdminUser(currentUser||{id:'akhil',isPrimary:true});
  const[currentPw,setCurrentPw]=useState(''),[newPw,setNewPw]=useState(''),[newUserUsername,setNewUserUsername]=useState(''),[newUserPassword,setNewUserPassword]=useState(''),[managedUsers,setManagedUsers]=useState<UserAccount[]>(()=>listUsers());
  const[rows,setRows]=useState<Tx[]>([]),[accounts,setAccounts]=useState<Account[]>([]),[customOptions,setCustomOptions]=useState<CustomOptions>({}),[prefs,setPrefs]=useState<Preferences>({currency:'INR',weekStartsMonday:true,monthlyBudget:45000,largeExpenseAlert:10000}),[section,setSection]=useState('Overview'),[filter,setFilter]=useState<OverviewPeriod>('This month'),[customStart,setCustomStart]=useState(today()),[customEnd,setCustomEnd]=useState(today()),[query,setQuery]=useState(''),[modal,setModal]=useState(false),[editingTransaction,setEditingTransaction]=useState<Tx|undefined>(),[drill,setDrill]=useState<{title:string;rows:Tx[]}|null>(null),[toast,setToast]=useState(''),[recurring,setRecurring]=useState<RecurringItem[]>([]),[manualTiles,setManualTiles]=useState<ManualTile[]>([]),[tileOrder,setTileOrder]=useState<string[]>([]),[tileManagerOpen,setTileManagerOpen]=useState(false),[moveTilesMode,setMoveTilesMode]=useState(false),[draggedTileId,setDraggedTileId]=useState(''),[categoryBudgets,setCategoryBudgets]=useState<Record<string,number>>({}),[settlingPerson,setSettlingPerson]=useState<PersonBalanceSummary|null>(null),[settleDirection,setSettleDirection]=useState<'i-pay'|'they-pay'>('i-pay'),[settleAmount,setSettleAmount]=useState(''),[settleIOwe,setSettleIOwe]=useState(''),[settleTheyOwe,setSettleTheyOwe]=useState(''),[settleAccount,setSettleAccount]=useState('ICICI_SalaryAccount'),[settlePayment,setSettlePayment]=useState('UPI'),[lastBackupAt,setLastBackupAt]=useState(()=>readAutoBackup()?.updatedAt||''),[backupFileName,setBackupFileName]=useState(''),[syncState,setSyncState]=useState<CloudSyncConfig>(()=>readCloudSyncConfig()),[syncBusy,setSyncBusy]=useState(false),[ghSyncState,setGhSyncState]=useState<GitHubSyncConfig>(()=>readGitHubSyncConfig()),[ghSyncBusy,setGhSyncBusy]=useState(false),[installPrompt,setInstallPrompt]=useState<{prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>}|null>(null),[privacy,setPrivacy]=useState<PrivacyMask>({hideBalance:false,hideAvailable:false,hideSpent:false,hideAll:false}),[revealedMaskKeys,setRevealedMaskKeys]=useState<Set<string>>(()=>new Set());
  const triggerBackup=()=>{scheduleAutoBackup(snapshot=>setLastBackupAt(snapshot.updatedAt));scheduleCloudSync(next=>setSyncState(next));scheduleGitHubSync(next=>setGhSyncState(next))};
  async function reloadSettingsFromDb(){
    const loaded=await Promise.all([db.settings.get('recurringPayments'),db.settings.get('manualOverviewTiles'),db.settings.get('overviewTileOrder'),db.settings.get('customOptions'),db.settings.get('categoryBudgets'),db.settings.get('privacyMask')]);
    const val=(row:unknown)=>(row as {value?:unknown}|undefined)?.value??row;
    if(Array.isArray(val(loaded[0])))setRecurring(val(loaded[0]) as RecurringItem[]);
    if(Array.isArray(val(loaded[1])))setManualTiles(val(loaded[1]) as ManualTile[]);
    if(Array.isArray(val(loaded[2])))setTileOrder(val(loaded[2]) as string[]);
    if(val(loaded[3]))setCustomOptions(val(loaded[3]) as CustomOptions);
    if(val(loaded[4]))setCategoryBudgets(val(loaded[4]) as Record<string,number>);
    if(val(loaded[5]))setPrivacy({hideBalance:false,hideAvailable:false,hideSpent:false,hideReceivable:false,hideAll:false,...(val(loaded[5]) as Partial<PrivacyMask>)});
  }
  async function refresh(){setRows(newestTransactionsFirst(await db.transactions.toArray()));setAccounts(await db.accounts.toArray());setPrefs({...{currency:'INR',weekStartsMonday:true,monthlyBudget:45000,largeExpenseAlert:10000},...await preferences()})}
  useEffect(()=>{void refresh();let alive=true;void db.settings.get('customOptions').then(x=>{if(alive&&x?.value)setCustomOptions(x.value as CustomOptions)});void db.settings.get('recurringPayments').then(x=>{if(alive&&Array.isArray(x?.value))setRecurring(x.value as RecurringItem[])});void db.settings.get('manualOverviewTiles').then(x=>{if(alive&&Array.isArray(x?.value))setManualTiles(x.value as ManualTile[])});void db.settings.get('overviewTileOrder').then(x=>{if(alive&&Array.isArray(x?.value))setTileOrder(x.value as string[])});void db.settings.get('categoryBudgets').then(x=>{if(alive&&x?.value)setCategoryBudgets(x.value as Record<string,number>)});void db.settings.get('privacyMask').then(x=>{if(alive&&x?.value)setPrivacy({hideBalance:false,hideAvailable:false,hideSpent:false,hideReceivable:false,hideAll:false,...(x.value as Partial<PrivacyMask>)})});if(typeof window!=='undefined'&&window.location.search.includes('add=1')){setEditingTransaction(undefined);setModal(true);window.history.replaceState({},'',window.location.pathname+window.location.hash)}const importedGh=canManageUsers?consumeGitHubSetupFromHash():null;if(importedGh)setGhSyncState(importedGh);void pullFromGitHubIfNewer(importedGh||undefined).then(res=>{if(!alive||!res.updated||!res.snapshot)return;setGhSyncState(res.config);return Promise.all([refresh(),reloadSettingsFromDb()]).then(()=>notify(`Synced ${res.snapshot?.transactions.length||0} transactions from GitHub`))}).catch(()=>{});const onInstallPrompt=(event:Event)=>{event.preventDefault();setInstallPrompt(event as unknown as {prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>})};const onOnline=()=>{const current=readCloudSyncConfig();if(current.enabled&&current.pendingChanges)void pushToBackend(false).then(next=>{if(alive)setSyncState(next)}).catch(()=>{});const gh=readGitHubSyncConfig();if(gh.enabled&&gh.pendingChanges)void pushToGitHub(undefined,{force:false}).then(next=>{if(alive)setGhSyncState(next)}).catch(()=>{})};window.addEventListener('beforeinstallprompt',onInstallPrompt);window.addEventListener('online',onOnline);return()=>{alive=false;window.removeEventListener('beforeinstallprompt',onInstallPrompt);window.removeEventListener('online',onOnline)}},[]);
  const money=(amount:number)=>formatCurrency(amount,prefs.currency||'INR');
  const month=today().slice(0,7),paidIds=useMemo(()=>paidTransactionIds(rows),[rows]),writeOffIds=useMemo(()=>writeOffTransactionIds(rows),[rows]),isVisibleInTransactions=(row:Tx)=>!row.pendingReceivable||paidIds.has(row.id),transactionLedgerRows=useMemo(()=>rows.filter(isVisibleInTransactions),[rows,paidIds]),monthRows=transactionLedgerRows.filter(x=>x.date.startsWith(month)),expenses=monthRows.filter(x=>x.type==='expense'&&!x.isWriteOff&&!x.writeOffOfTransactionId&&!x.pendingReceivable&&x.account!=='Net settlement offset'),sum=(items:Tx[])=>items.reduce((n,x)=>n+x.amount,0),spent=sum(expenses);
  const periodOptions={weekStartsMonday:prefs.weekStartsMonday,customStart,customEnd};
  const periodRows=transactionsForPeriod(transactionLedgerRows,filter,today(),periodOptions),periodExpenses=periodRows.filter(x=>x.type==='expense'&&!x.isWriteOff&&!x.writeOffOfTransactionId&&!x.pendingReceivable&&x.account!=='Net settlement offset'),periodSpent=sum(periodExpenses),periodLabel=filter==='Today'?'today':filter==='Yesterday'?'yesterday':filter==='This week'?'this week':filter==='Last week'?'last week':filter==='Last month'?'last month':filter==='Custom'?`${customStart<=customEnd?customStart:customEnd} – ${customStart<=customEnd?customEnd:customStart}`:filter==='Last 7 days'?'last 7 days':'this month';
  const summarizeExpenses=(pick:(row:Tx)=>string)=>{const map=new Map<string,{name:string;value:number;rows:Tx[]}>();for(const row of periodExpenses){const raw=pick(row).trim();if(!raw)continue;const key=raw.toLowerCase(),existing=map.get(key);if(existing){existing.value+=row.amount;existing.rows.push(row)}else map.set(key,{name:raw,value:row.amount,rows:[row]})}return [...map.values()].filter(item=>item.value!==0).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name))};
  const categorySummary=useMemo(()=>summarizeExpenses(row=>row.category),[periodExpenses]);
  const merchantSummary=useMemo(()=>summarizeExpenses(row=>row.merchant),[periodExpenses]);
  const paymentSummary=useMemo(()=>summarizeExpenses(row=>row.payment),[periodExpenses]);
  const daily=useMemo(()=>Array.from({length:14},(_,i)=>{const d=new Date();d.setDate(d.getDate()-13+i);const date=d.toISOString().slice(0,10);return{date:d.toLocaleDateString('en-IN',{day:'numeric',month:'short'}),amount:rows.filter(x=>x.date===date&&x.type==='expense'&&!x.pendingReceivable&&x.account!=='Net settlement offset').reduce((n,x)=>n+x.amount,0)}}),[rows]);
  const filteredRows=useMemo(()=>{const scoped=transactionLedgerRows.filter(x=>section==='Income'?x.type==='income':section==='Transactions'?true:section==='Overview'?x.type==='expense':true);let result=transactionsForPeriod(scoped,filter,today(),{weekStartsMonday:prefs.weekStartsMonday,customStart,customEnd});if(query)result=result.filter(x=>`${x.description} ${x.merchant} ${x.category} ${x.account} ${x.person||''}`.toLowerCase().includes(query.toLowerCase()));return result},[transactionLedgerRows,section,filter,query,prefs.weekStartsMonday,customStart,customEnd]);
  const receivableRows=useMemo(()=>rows.filter(r=>r.pendingReceivable&&!r.isWriteOff&&!r.writeOffOfTransactionId&&!paidIds.has(r.id)&&!writeOffIds.has(r.id)),[rows,paidIds,writeOffIds]);
  const filteredReceivableRows=useMemo(()=>query?receivableRows.filter(x=>`${x.description} ${x.merchant} ${x.category} ${x.account} ${x.person||''}`.toLowerCase().includes(query.toLowerCase())):receivableRows,[receivableRows,query]);
  const notify=(message:string)=>{setToast(message);window.setTimeout(()=>setToast(''),2600)};
  const primaryPaidAccount=()=>accounts.find(a=>a.name.trim().toLowerCase()==='icici_salaryaccount')?.name||rows.find(r=>r.account.trim().toLowerCase()==='icici_salaryaccount')?.account||'ICICI_SalaryAccount';
  async function addOption(group:OptionGroup,value:string){const result=await createCustomOption(customOptions,group,value,next=>db.settings.put({key:'customOptions',value:next}));if(!result){notify('Enter a valid value');return false}setCustomOptions(result.options);triggerBackup();return true}
  async function renameOption(group:OptionGroup,oldValue:string,newValue:string){const result=await renameCustomOption(customOptions,group,oldValue,newValue,next=>db.settings.put({key:'customOptions',value:next}));if(!result){notify('Enter a unique valid value');return false}setCustomOptions(result.options);triggerBackup();return true}
  async function deleteOption(group:OptionGroup,value:string){const next={...customOptions,[group]:(customOptions[group]||[]).filter(x=>x.toLowerCase()!==value.toLowerCase())};await db.settings.put({key:'customOptions',value:next});setCustomOptions(next);triggerBackup();return true}
  async function saveBatch(items:Tx[]){await db.transaction('rw',db.transactions,async()=>{const now=Date.now(),stamped=[] as Tx[];for(let index=0;index<items.length;index++){const item=items[index],existing=await db.transactions.get(item.id);stamped.push({...item,createdAt:existing?.createdAt||new Date(now+index).toISOString()})}await db.transactions.bulkPut(stamped);for(const item of stamped){const linked=await db.transactions.where('reverseOfTransactionId').equals(item.id).first();if(!linked)continue;if(!item.pendingReceivable&&(!item.person||item.person.trim().toLowerCase()==='me')){await db.transactions.where('reverseOfTransactionId').equals(item.id).delete();continue}await db.transactions.put({...linked,type:item.pendingReceivable?'refund':reverseTransactionType(item.type),amount:item.amount,description:`Paid reversal · ${item.description}`,merchant:item.merchant,category:item.category,payment:item.payment,person:item.person,splitGroupId:item.splitGroupId})}});await refresh();triggerBackup();notify(`${items.length} transaction${items.length===1?'':'s'} saved`)}
  async function saveSplit(row:Tx){await db.transactions.add({...row,createdAt:row.createdAt||new Date().toISOString()});await refresh();triggerBackup();notify('Group split saved')}
  async function saveAccount(account:Account,oldName?:string){await db.transaction('rw',db.accounts,db.transactions,async()=>{if(oldName&&oldName!==account.name)await db.transactions.where('account').equals(oldName).modify({account:account.name});await db.accounts.put(account)});await refresh();triggerBackup();notify(`${account.name} saved`)}
  async function deleteAccount(account:Account){await db.accounts.delete(account.id);await refresh();triggerBackup();notify(`${account.name} removed`)}
  async function updateSplit(row:Tx){
    await db.transaction('rw',db.transactions,async()=>{
      const previous=await db.transactions.get(row.id);
      let nextRow=row;
      if(previous?.splitShares&&row.splitShares){
        const groupId=row.splitGroupId||row.id;
        const groupRows=settlementRows.get(groupId)||[previous];
        const updatedShares=[] as typeof row.splitShares;
        for(const share of row.splitShares){
          const prevShare=previous.splitShares.find(item=>item.name===share.name);
          let updated={...share};
          const paidBy=(updated.paidBy||'Me').trim();
          const isOwedToMe=paidBy.toLowerCase()==='me';
          const isMyShare=updated.name.trim().toLowerCase()==='me';
          const account=row.account==='Group split'?'Manual entry':row.account;
          if(!prevShare?.paid&&updated.paid){
            const settlement=settleShare(previous,prevShare||updated,groupRows);
            if(settlement.remaining>0){
              const txId=crypto.randomUUID();
              await db.transactions.add({
                id:txId,
                date:today(),
                createdAt:new Date().toISOString(),
                type:isOwedToMe?'refund':isMyShare?'expense':'transfer',
                amount:settlement.remaining,
                description:isOwedToMe?`${updated.name} paid · ${row.description}`:isMyShare?`Paid ${paidBy} · ${row.description}`:`${updated.name} paid ${paidBy} · ${row.description}`,
                merchant:isOwedToMe?updated.name:paidBy,
                category:row.category,
                account:primaryPaidAccount(),
                payment:row.payment,
                person:isOwedToMe?updated.name:isMyShare?paidBy:updated.name,
                notes:`Paid share · ${row.description}`,
                reviewed:false,
                splitGroupId:groupId,
                ...(isOwedToMe?{splitPerson:updated.name}:{}),
              });
              updated={...updated,paidTransactionId:txId};
            }
          }else if(prevShare?.paid&&!updated.paid&&prevShare.paidTransactionId){
            await db.transactions.delete(prevShare.paidTransactionId);
            updated={...updated,paidTransactionId:undefined};
          }
          if(!prevShare?.writeOff&&updated.writeOff){
            const settlement=settleShare(previous,prevShare||updated,groupRows);
            if(settlement.remaining>0){
              const txId=crypto.randomUUID();
              await db.transactions.add({
                id:txId,
                date:today(),
                createdAt:new Date().toISOString(),
                type:isOwedToMe?'refund':isMyShare?'expense':'transfer',
                amount:settlement.remaining,
                description:isOwedToMe?`Writeoff · ${updated.name} · ${row.description}`:isMyShare?`Writeoff · ${paidBy} · ${row.description}`:`Writeoff · ${updated.name} · ${paidBy} · ${row.description}`,
                merchant:isOwedToMe?updated.name:paidBy,
                category:row.category,
                account,
                payment:row.payment,
                person:isOwedToMe?updated.name:isMyShare?paidBy:updated.name,
                notes:`Writeoff share · ${row.description}`,
                reviewed:false,
                isWriteOff:true,
                splitGroupId:groupId,
                ...(isOwedToMe?{splitPerson:updated.name}:{}),
              });
              updated={...updated,writeOffTransactionId:txId};
            }
          }else if(prevShare?.writeOff&&!updated.writeOff&&prevShare.writeOffTransactionId){
            await db.transactions.delete(prevShare.writeOffTransactionId);
            updated={...updated,writeOffTransactionId:undefined};
          }
          updatedShares.push(updated);
        }
        nextRow={...row,splitShares:updatedShares};
      }
      await db.transactions.put(nextRow);
    });
    await refresh();
    triggerBackup();
  }
  async function deleteTransaction(row:Tx){
    if(!window.confirm(`Delete “${row.description}”?`))return;
    await db.transaction('rw',db.transactions,async()=>{
      if(!row.reverseOfTransactionId&&!row.writeOffOfTransactionId){
        await db.transactions.where('reverseOfTransactionId').equals(row.id).delete();
        await db.transactions.where('writeOffOfTransactionId').equals(row.id).delete();
      }
      await db.transactions.delete(row.id);
      if(row.splitGroupId){
        const parent=rows.find(item=>(item.splitGroupId||item.id)===row.splitGroupId&&item.splitShares?.some(share=>share.paidTransactionId===row.id||share.writeOffTransactionId===row.id));
        if(parent?.splitShares){
          await db.transactions.put({...parent,splitShares:parent.splitShares.map(share=>share.paidTransactionId===row.id?{...share,paid:false,paidTransactionId:undefined}:share.writeOffTransactionId===row.id?{...share,writeOff:false,writeOffTransactionId:undefined}:share)});
        }
      }
    });
    if(row.recurringPaymentId){
      const linkedSchedule=recurring.find(item=>item.id===row.recurringPaymentId&&(item.paidTransactionId===row.id||item.writeOffTransactionId===row.id));
      if(linkedSchedule){
        await saveRecurring(recurring.map(item=>item.id===linkedSchedule.id?{
          ...item,
          ...(item.paidTransactionId===row.id?{paidMonth:undefined,paidTransactionId:undefined}:{}),
          ...(item.writeOffTransactionId===row.id?{writeOffMonth:undefined,writeOffTransactionId:undefined}:{}),
        }:item));
      }
    }
    const linkedCard=accounts.find(acc=>acc.billPaidExpenseId===row.id||acc.billPaidIncomeId===row.id);
    if(linkedCard){
      const twinId=linkedCard.billPaidExpenseId===row.id?linkedCard.billPaidIncomeId:linkedCard.billPaidExpenseId;
      if(twinId)await db.transactions.delete(twinId);
      await db.accounts.put({...linkedCard,billPaidMonth:undefined,billPaidExpenseId:undefined,billPaidIncomeId:undefined,billPaidAmount:undefined});
    }
    await refresh();
    triggerBackup();
    notify('Transaction deleted');
  }
  async function setTransactionPaid(row:Tx,paid:boolean){await db.transaction('rw',db.transactions,async()=>{const reversals=db.transactions.where('reverseOfTransactionId').equals(row.id);if(paid){if(!await reversals.first())await db.transactions.add(makePaidReversal(row,today(),primaryPaidAccount()))}else await reversals.delete()});await refresh();triggerBackup();notify(paid?`${row.description} marked paid`:`${row.description} marked unpaid`)}
  async function setTransactionWriteOff(row:Tx,writeOff:boolean){await db.transaction('rw',db.transactions,async()=>{const writeoffs=db.transactions.where('writeOffOfTransactionId').equals(row.id);if(writeOff){if(!await writeoffs.first())await db.transactions.add(makeWriteOffReversal(row,today()))}else await writeoffs.delete()});await refresh();triggerBackup();notify(writeOff?`${row.description} written off`:`${row.description} writeoff removed`)}
  async function setTransactionExtra(row:Tx,extra:boolean){await db.transactions.put({...row,extra});await refresh();triggerBackup();notify(extra?`${row.description} marked as extra (unplanned)`:`${row.description} removed from extra`)}
  async function setTransactionReceivable(row:Tx,pendingReceivable:boolean){await db.transactions.put({...row,pendingReceivable});await refresh();triggerBackup();notify(pendingReceivable?`${row.description} marked as pending receivable (off-balance)`:`${row.description} included in balances`)}
  async function deleteSplit(row:Tx){const groupId=row.splitGroupId||row.id;await db.transaction('rw',db.transactions,async()=>{await db.transactions.where('splitGroupId').equals(groupId).delete();await db.transactions.delete(row.id)});await refresh();triggerBackup();notify('Split and linked refunds deleted')}
  function detail(title:string,items:Tx[]){setDrill({title,rows:items})}
  async function saveRecurring(next:RecurringItem[]){setRecurring(next);await db.settings.put({key:'recurringPayments',value:next});triggerBackup()}
  async function saveManualTiles(next:ManualTile[]){setManualTiles(next);await db.settings.put({key:'manualOverviewTiles',value:next});triggerBackup()}
  async function saveTileOrder(next:string[]){setTileOrder(next);await db.settings.put({key:'overviewTileOrder',value:next});triggerBackup()}
  async function toggleRecurringPaid(item:RecurringItem,paid:boolean){
    const paidMonth=today().slice(0,7);
    let paidTransactionId=item.paidTransactionId;
    if(paid){
      const existingLinked=item.paidMonth===paidMonth&&paidTransactionId?await db.transactions.get(paidTransactionId):undefined;
      if(!existingLinked){
        paidTransactionId=crypto.randomUUID();
        await db.transactions.add({
          id:paidTransactionId,
          date:today(),
          createdAt:new Date().toISOString(),
          type:item.type||'expense',
          amount:item.amount,
          description:item.notes?.trim()||item.name,
          merchant:item.merchant||item.name,
          category:item.category||'Bills',
          account:primaryPaidAccount(),
          payment:item.payment||'Cash',
          person:item.person||'Me',
          notes:item.notes?.trim()||`Recurring payment · day ${item.day}`,
          reviewed:false,
          recurringPaymentId:item.id,
          ...(item.splitPerson?{splitPerson:item.splitPerson}:{}),
          ...(item.splitGroupId?{splitGroupId:item.splitGroupId}:{}),
        });
      }
    }else{
      if(paidTransactionId)await db.transactions.delete(paidTransactionId);
      paidTransactionId=undefined;
    }
    await saveRecurring(recurring.map(row=>row.id===item.id?{...row,paidMonth:paid?paidMonth:undefined,paidTransactionId}:row));
    await refresh();
    notify(paid?`${item.name} paid and transaction recorded`:`${item.name} unpaid and linked transaction removed`);
  }
  async function toggleRecurringWriteOff(item:RecurringItem,writeOff:boolean){
    const writeOffMonth=today().slice(0,7);
    let writeOffTransactionId=item.writeOffTransactionId;
    if(writeOff){
      const existingLinked=item.writeOffMonth===writeOffMonth&&writeOffTransactionId?await db.transactions.get(writeOffTransactionId):undefined;
      if(!existingLinked){
        writeOffTransactionId=crypto.randomUUID();
        await db.transactions.add({
          id:writeOffTransactionId,
          date:today(),
          createdAt:new Date().toISOString(),
          type:item.type||'expense',
          amount:item.amount,
          description:`Writeoff · ${item.notes?.trim()||item.name}`,
          merchant:item.merchant||item.name,
          category:item.category||'Bills',
          account:item.account||'Manual entry',
          payment:item.payment||'Cash',
          person:item.person||'Me',
          notes:item.notes?.trim()||`Recurring writeoff · day ${item.day}`,
          reviewed:false,
          isWriteOff:true,
          recurringPaymentId:item.id,
          ...(item.splitPerson?{splitPerson:item.splitPerson}:{}),
          ...(item.splitGroupId?{splitGroupId:item.splitGroupId}:{}),
        });
      }
    }else{
      if(writeOffTransactionId)await db.transactions.delete(writeOffTransactionId);
      writeOffTransactionId=undefined;
    }
    await saveRecurring(recurring.map(row=>row.id===item.id?{...row,writeOffMonth:writeOff?writeOffMonth:undefined,writeOffTransactionId}:row));
    await refresh();
    notify(writeOff?`${item.name} written off and transaction recorded`:`${item.name} writeoff removed and linked transaction deleted`);
  }
  async function toggleCreditBillPaid(account:Account,paid:boolean,amount:number){
    if(paid&&(!Number.isFinite(amount)||amount<=0)){notify('Enter a positive bill payment amount');return}
    await db.transaction('rw',db.transactions,db.accounts,async()=>{
      if(paid){
        const debitName=mainDebitAccount?.name||'ICICI_SalaryAccount';
        const now=Date.now(),expenseId=crypto.randomUUID(),incomeId=crypto.randomUUID();
        await db.transactions.add({
          id:expenseId,date:today(),createdAt:new Date(now).toISOString(),
          type:'expense',amount,description:`Credit card bill payment · ${account.name}`,
          merchant:account.name,category:'Bills',account:debitName,payment:'Bank transfer',
          person:'Me',notes:`Credit card bill payment to ${account.name}`,reviewed:false,
        });
        await db.transactions.add({
          id:incomeId,date:today(),createdAt:new Date(now+1).toISOString(),
          type:'income',amount,description:`Bill payment received · ${account.name}`,
          merchant:debitName,category:'Bills',account:account.name,payment:'Bank transfer',
          person:'Me',notes:`Credit card bill payment from ${debitName}`,reviewed:false,
        });
        await db.accounts.put({...account,billPaidMonth:month,billPaidExpenseId:expenseId,billPaidIncomeId:incomeId,billPaidAmount:amount});
      }else{
        if(account.billPaidExpenseId)await db.transactions.delete(account.billPaidExpenseId);
        if(account.billPaidIncomeId)await db.transactions.delete(account.billPaidIncomeId);
        await db.accounts.put({...account,billPaidMonth:undefined,billPaidExpenseId:undefined,billPaidIncomeId:undefined,billPaidAmount:undefined});
      }
    });
    await refresh();
    triggerBackup();
    notify(paid?`${account.name} bill paid (${money(amount)})`:`${account.name} bill payment reversed`);
  }
  const round2=(n:number)=>Math.round(n*100)/100;
  function syncNetFromSides(nextIOwe:string,nextTheyOwe:string){
    setSettleIOwe(nextIOwe);
    setSettleTheyOwe(nextTheyOwe);
    const net=round2((Number(nextIOwe)||0)-(Number(nextTheyOwe)||0));
    setSettleDirection(net>=0?'i-pay':'they-pay');
    setSettleAmount(String(Math.abs(net)));
  }
  function syncSidesFromBalance(nextBalance:string){
    setSettleAmount(nextBalance);
    const bal=Math.max(0,Number(nextBalance)||0);
    if(!settlingPerson)return;
    if(settlingPerson.theyOwe<=0){setSettleIOwe(nextBalance);setSettleTheyOwe('0');return}
    if(settlingPerson.iOwe<=0){setSettleTheyOwe(nextBalance);setSettleIOwe('0');return}
    if(settleDirection==='i-pay')setSettleIOwe(String(round2((Number(settleTheyOwe)||0)+bal)));
    else setSettleTheyOwe(String(round2((Number(settleIOwe)||0)+bal)));
  }
  function openSettleModal(person:PersonBalanceSummary){
    const net=round2(person.iOwe-person.theyOwe);
    setSettlingPerson(person);
    setSettleIOwe(String(person.iOwe));
    setSettleTheyOwe(String(person.theyOwe));
    setSettleDirection(net>=0?'i-pay':'they-pay');
    setSettleAmount(String(Math.abs(net)));
    setSettleAccount(mainDebitAccount?.name||accounts[0]?.name||'ICICI_SalaryAccount');
    setSettlePayment(payments[0]||'UPI');
  }
  async function confirmPersonSettle(){
    if(!settlingPerson)return;
    const iVal=round2(Math.max(0,Number(settleIOwe)||0)),theyVal=round2(Math.max(0,Number(settleTheyOwe)||0));
    if(!Number.isFinite(iVal)||!Number.isFinite(theyVal)||(iVal<=0&&theyVal<=0)){notify('Enter a valid settlement amount');return}
    const created=buildPersonSettlementTransactions({personName:settlingPerson.name,direction:settleDirection,amount:Number(settleAmount)||0,iOweAmount:iVal,theyOweAmount:theyVal,account:settleAccount,payment:settlePayment,date:today(),rows});
    if(!created.length){notify('Nothing to settle for that amount');return}
    await db.transactions.bulkAdd(created);
    await refresh();
    triggerBackup();
    const netPaid=round2(Math.abs(iVal-theyVal));
    notify(`${settlingPerson.name} settled (net ${money(netPaid)})`);
    setSettlingPerson(null);
  }
  function triggerFileDownload(content:string,mimeType:string,filename:string){
    const blob=new Blob([content],{type:mimeType});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;
    link.download=filename;
    link.click();
    URL.revokeObjectURL(url);
  }
  async function downloadJsonBackup(){
    const snapshot=await runAutoBackupNow();
    setLastBackupAt(snapshot.updatedAt);
    triggerFileDownload(JSON.stringify(snapshot,null,2),'application/json',`finch-backup-${today()}.json`);
    notify('Backup JSON downloaded');
  }
  function downloadFeaturesMarkdown(){
    triggerFileDownload(featuresGuideMd,'text/markdown;charset=utf-8','finch-dashboard-features.md');
    notify('Features guide (.md) downloaded');
  }
  async function linkAutoBackupFile(){
    const picker=(window as unknown as {showSaveFilePicker?:(opts:{suggestedName:string;types:{description:string;accept:Record<string,string[]>}[]})=>Promise<BackupFileHandle>}).showSaveFilePicker;
    if(!picker){notify('Direct file linking is not supported in this browser; auto-backup uses local snapshot + JSON download');return}
    try{
      const handle=await picker({suggestedName:`finch-auto-backup-${today()}.json`,types:[{description:'JSON backup',accept:{'application/json':['.json']}}]});
      setBackupFileHandle(handle);
      setBackupFileName(handle.name||'Linked JSON file');
      const snapshot=await runAutoBackupNow();
      setLastBackupAt(snapshot.updatedAt);
      notify(`Linked auto-backup file ${handle.name||''}`.trim());
    }catch{notify('File link cancelled')}
  }
  async function handleRestoreFile(file:File|undefined){
    if(!file)return;
    try{
      const parsed=JSON.parse(await file.text());
      await restoreBackupSnapshot(parsed);
      await refresh();
      await reloadSettingsFromDb();
      const snap=await runAutoBackupNow();
      setLastBackupAt(snap.updatedAt);
      triggerBackup();
      notify('Backup restored');
    }catch{notify('Invalid backup JSON file')}
  }
  function updateSyncField(patch:Partial<CloudSyncConfig>){
    const next=saveCloudSyncConfig(patch);
    setSyncState(next);
    return next;
  }
  async function handleTestBackend(){
    setSyncBusy(true);
    try{
      const health=await checkBackendHealth(syncState);
      const next=saveCloudSyncConfig({...syncState,lastError:''});
      setSyncState(next);
      notify(`Connected · ${health.counts.transactions} txns, ${health.counts.accounts} accounts (seq #${health.syncSeq})`);
    }catch(error){
      const message=error instanceof Error?error.message:'Backend unreachable';
      setSyncState(saveCloudSyncConfig({...syncState,lastError:message}));
      notify(`Sync error: ${message}`);
    }finally{setSyncBusy(false)}
  }
  async function handlePushToBackend(){
    setSyncBusy(true);
    try{
      const next=await pushToBackend(false,syncState);
      setSyncState(next);
      notify(`Pushed to server (seq #${next.lastSyncSeq})`);
    }catch(error){
      const message=error instanceof Error?error.message:'Push failed';
      setSyncState(saveCloudSyncConfig({...syncState,lastError:message}));
      notify(`Push failed: ${message}`);
    }finally{setSyncBusy(false)}
  }
  async function handlePullFromBackend(){
    setSyncBusy(true);
    try{
      const{config,snapshot}=await pullFromBackend(syncState);
      await refresh();
      await reloadSettingsFromDb();
      const snap=await runAutoBackupNow();
      setLastBackupAt(snap.updatedAt);
      setSyncState(config);
      notify(`Restored ${snapshot.transactions.length} transactions from server (seq #${config.lastSyncSeq})`);
    }catch(error){
      const message=error instanceof Error?error.message:'Pull failed';
      setSyncState(saveCloudSyncConfig({...syncState,lastError:message}));
      notify(`Pull failed: ${message}`);
    }finally{setSyncBusy(false)}
  }
  async function handleCreateServerBackup(){
    setSyncBusy(true);
    try{
      const backup=await createServerBackup(`Dashboard snapshot ${today()}`,syncState);
      notify(`Server backup saved (${backup.transactionCount} txns)`);
    }catch(error){
      const message=error instanceof Error?error.message:'Server backup failed';
      setSyncState(saveCloudSyncConfig({...syncState,lastError:message}));
      notify(`Server backup failed: ${message}`);
    }finally{setSyncBusy(false)}
  }
  function updateGitHubField(patch:Partial<GitHubSyncConfig>){
    const next=saveGitHubSyncConfig(patch);
    setGhSyncState(next);
    return next;
  }
  async function handleTestGitHub(){
    setGhSyncBusy(true);
    try{
      const info=await testGitHubConnection(ghSyncState);
      setGhSyncState(saveGitHubSyncConfig({...ghSyncState,lastError:''}));
      notify(`Connected to ${info.fullName} (${info.isPrivate?'Private':'Public'} · ${info.defaultBranch})`);
    }catch(error){
      const message=error instanceof Error?error.message:'GitHub connection failed';
      setGhSyncState(saveGitHubSyncConfig({...ghSyncState,lastError:message}));
      notify(`GitHub error: ${message}`);
    }finally{setGhSyncBusy(false)}
  }
  async function handlePushGitHub(){
    setGhSyncBusy(true);
    try{
      const next=await pushToGitHub(ghSyncState,{force:true});
      setGhSyncState(next);
      notify('Pushed dashboard snapshot to GitHub');
    }catch(error){
      const message=error instanceof Error?error.message:'GitHub push failed';
      setGhSyncState(saveGitHubSyncConfig({...ghSyncState,lastError:message}));
      notify(`GitHub push failed: ${message}`);
    }finally{setGhSyncBusy(false)}
  }
  async function handlePullGitHub(){
    setGhSyncBusy(true);
    try{
      const{config,snapshot}=await pullFromGitHub(ghSyncState);
      await refresh();
      await reloadSettingsFromDb();
      const snap=await runAutoBackupNow();
      setLastBackupAt(snap.updatedAt);
      setGhSyncState(config);
      notify(`Restored ${snapshot.transactions.length} transactions from GitHub`);
    }catch(error){
      const message=error instanceof Error?error.message:'GitHub pull failed';
      setGhSyncState(saveGitHubSyncConfig({...ghSyncState,lastError:message}));
      notify(`GitHub pull failed: ${message}`);
    }finally{setGhSyncBusy(false)}
  }
  async function handleChangePassword(){
    try{
      await changeUserPassword(activeUserId,currentPw,newPw);
      setCurrentPw('');
      setNewPw('');
      notify('Password updated');
    }catch(error){
      notify(error instanceof Error?error.message:'Unable to update password');
    }
  }
  async function handleCreateManagedUser(){
    try{
      const created=await registerUser(newUserUsername,newUserPassword,currentUser||{id:activeUserId,isPrimary:canManageUsers});
      setManagedUsers(listUsers());
      onUsersChange?.();
      setNewUserUsername('');
      setNewUserPassword('');
      notify(`User "${created.username}" created`);
    }catch(error){
      notify(error instanceof Error?error.message:'Unable to create user');
    }
  }
  async function handleInstallPwa(){
    if(!installPrompt)return;
    await installPrompt.prompt();
    const choice=await installPrompt.userChoice;
    if(choice.outcome==='accepted')setInstallPrompt(null);
  }
  async function handleCopyGitHubSetupLink(){
    try{
      const link=buildGitHubSetupLink();
      if(typeof navigator!=='undefined'&&navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(link);
        notify('Setup link copied — open it on your phone/tablet to auto-configure sync');
      }else{
        window.prompt('Copy this setup link and open it on your phone or tablet:',link);
      }
    }catch(error){
      notify(error instanceof Error?error.message:'Enter your GitHub sync details first');
    }
  }
  async function updatePrivacyMask(patch:Partial<PrivacyMask>){
    const next:PrivacyMask='hideAll' in patch
      ?{hideBalance:!!patch.hideAll,hideAvailable:!!patch.hideAll,hideSpent:!!patch.hideAll,hideReceivable:!!patch.hideAll,hideAll:!!patch.hideAll}
      :{...privacy,...patch,hideAll:false};
    setPrivacy(next);
    setRevealedMaskKeys(new Set());
    await db.settings.put({key:'privacyMask',value:next});
    triggerBackup();
  }
  const MASK_TEXT='******';
  const toggleMaskReveal=(key:string)=>setRevealedMaskKeys(cur=>{const next=new Set(cur);if(next.has(key))next.delete(key);else next.add(key);return next});
  const renderMasked=(key:string,masked:boolean,value:string,label:string,as:'span'|'strong'|'b'='strong',className?:string)=><MaskedValue masked={masked} revealed={revealedMaskKeys.has(key)} onToggle={()=>toggleMaskReveal(key)} value={value} label={label} as={as} className={className}/>;
  const cardButtonProps=(onOpen:()=>void)=>({role:'button' as const,tabIndex:0,onClick:(e:MouseEvent)=>{if(!(e.target as HTMLElement).closest('button'))onOpen()},onKeyDown:(e:KeyboardEvent)=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onOpen()}}});
  const maskBalance=(amount:number)=>(privacy.hideAll||privacy.hideBalance)?MASK_TEXT:money(amount);
  const maskAvailable=(amount:number)=>(privacy.hideAll||privacy.hideAvailable)?MASK_TEXT:money(amount);
  const maskSpent=(amount:number)=>(privacy.hideAll||privacy.hideSpent)?MASK_TEXT:money(amount);
  const maskReceivable=(amount:number)=>(privacy.hideAll||privacy.hideReceivable)?MASK_TEXT:money(amount);
  const maskOther=(amount:number)=>privacy.hideAll?MASK_TEXT:money(amount);
  const categories=[...new Set([...categoriesDefault,...(customOptions.category||[])])],payments=[...new Set([...paymentDefault,...(customOptions.payment||[])])],people=[...new Set(['Me',...(customOptions.person||[])])];
  const groups=groupOptionsFromTransactions(rows);
  const nonCreditAccounts=accounts.filter(a=>a.type!=='credit');
  const nonCreditMetrics=aggregateAccountMetrics(nonCreditAccounts,rows);
  const settlementRows=indexSplitTransactions(rows);
  const personBalanceTiles=summarizePersonBalances(rows,people);
  const visiblePersonTiles=personBalanceTiles.filter(person=>person.iOwe!==0||person.theyOwe!==0||person.available!==0||person.spent!==0||person.balance!==0||person.writeOff!==0);
  const youOweMap=new Map<string,Tx>(),theyOweMap=new Map<string,Tx>();
  let youOweGross=0,youOwePaid=0,youOweBalance=0,theyOweGross=0,theyOwePaid=0,theyOweBalance=0;
  for(const group of rows)if(group.splitGroupId&&group.splitShares?.length){
    const linked=settlementRows.get(group.splitGroupId||group.id)||[group];
    for(const share of group.splitShares){
      const balance=settleShare(group,share,linked);
      if(balance.owedBy.toLowerCase()==='me'&&balance.owedTo.toLowerCase()!=='me'){
        youOweGross+=share.amount;
        youOwePaid+=share.paid?share.amount:balance.paidBack;
        youOweBalance+=balance.remaining;
        for(const tx of linked)youOweMap.set(tx.id,tx);
      }else if(balance.owedTo.toLowerCase()==='me'&&balance.owedBy.toLowerCase()!=='me'){
        theyOweGross+=share.amount;
        theyOwePaid+=share.paid?share.amount:balance.paidBack;
        theyOweBalance+=balance.remaining;
        for(const tx of linked)theyOweMap.set(tx.id,tx);
      }
    }
  }
  for(const person of personBalanceTiles){
    const personalRows=person.rows.filter(r=>!r.splitGroupId);
    if(person.iOwe>0&&personalRows.length){
      const gross=personalRows.filter(r=>r.type==='expense').reduce((n,r)=>n+r.amount,0);
      const settled=personalRows.filter(r=>r.type==='transfer').reduce((n,r)=>n+r.amount,0);
      youOweGross+=gross;
      youOwePaid+=settled;
      youOweBalance+=Math.max(0,gross-settled);
      for(const tx of personalRows)youOweMap.set(tx.id,tx);
    }
    if(person.theyOwe>0&&personalRows.length){
      const gross=personalRows.filter(r=>r.type==='transfer').reduce((n,r)=>n+r.amount,0);
      const settled=personalRows.filter(r=>r.type==='expense').reduce((n,r)=>n+r.amount,0);
      theyOweGross+=Math.max(0,gross-settled);
      theyOweBalance+=Math.max(0,gross-settled);
      for(const tx of personalRows)theyOweMap.set(tx.id,tx);
    }
  }
  const youOweRows=[...youOweMap.values()],theyOweRows=[...theyOweMap.values()];
  const mainDebitAccount=accounts.find(a=>a.name.trim().toLowerCase()==='icici_salaryaccount')||(rows.some(r=>r.account.trim().toLowerCase()==='icici_salaryaccount')?{id:'icici-virtual',name:'ICICI_SalaryAccount',institution:'',type:'debit' as const,balance:0}:undefined);
  const extraRows=rows.filter(x=>x.extra);
  const extraSpent=extraRows.filter(x=>x.type==='expense'&&!x.isWriteOff&&!x.writeOffOfTransactionId&&!x.pendingReceivable).reduce((n,x)=>n+x.amount,0);
  const receivableTotal=receivableRows.reduce((n,r)=>n+r.amount,0);
  const activeRecurring=recurring.filter(x=>x.active);
  const unpaidRecurring=activeRecurring.filter(x=>x.paidMonth!==month&&x.writeOffMonth!==month).map(item=>{
    const date=new Date(),year=date.getFullYear(),monthIndex=date.getMonth(),lastDay=new Date(year,monthIndex+1,0).getDate();
    return{...item,due:new Date(year,monthIndex,Math.min(item.day,lastDay))};
  }).sort((a,b)=>a.due.getTime()-b.due.getTime());
  const upcomingInWeek=unpaidRecurring.filter(item=>item.due.getTime()<=Date.now()+7*86400000);
  const historyStart=new Date();historyStart.setMonth(historyStart.getMonth()-3);const historicalByCategory=new Map<string,number[]>();for(const row of rows)if(row.type==='expense'&&row.date>=historyStart.toISOString().slice(0,10)&&row.date<`${month}-01`){const values=historicalByCategory.get(row.category)||[];values.push(row.amount);historicalByCategory.set(row.category,values)}
  const unusualExpenses=expenses.filter(row=>{const history=[...(historicalByCategory.get(row.category)||[])].sort((a,b)=>a-b);if(history.length<4)return false;const median=history[Math.floor(history.length/2)];return row.amount>Math.max(1000,median*3)});
  const largeExpenseThreshold=prefs.largeExpenseAlert||10000;const largeExpenses=expenses.filter(row=>row.amount>=largeExpenseThreshold);
  const splitGroups=rows.filter(row=>row.splitGroupId&&row.splitShares?.length);
  const showSpentTile=periodSpent!==0||(prefs.monthlyBudget||0)!==0;
  const visibleAccountTiles=accounts.filter(account=>account.showTile!==false).map(account=>({account,metrics:accountMetrics(account,rows),linked:rows.filter(row=>row.account===account.name)})).filter(item=>item.metrics.balance!==0||item.metrics.available!==0||item.metrics.spent!==0);
  const showTransactionsCountTile=periodRows.length>0;
  const showExtraTile=extraSpent!==0;
  const showReceivableTile=receivableTotal!==0;
  const showUpcomingTile=!!unpaidRecurring[0]&&unpaidRecurring[0].amount!==0;
  const showYouOweTile=youOweBalance!==0||youOweGross!==0||youOwePaid!==0;
  const showTheyOweTile=theyOweBalance!==0||theyOweGross!==0||theyOwePaid!==0;
  const visibleManualTiles=manualTiles.filter(tile=>{const avail=tile.available??tile.amount,sp=tile.spent??0;return tile.amount!==0||avail!==0||sp!==0});
  const visibleSplitGroups=splitGroups.map(group=>{const linked=settlementRows.get(group.splitGroupId||group.id)||[group],due=(group.splitShares||[]).reduce((sum,share)=>sum+settleShare(group,share,linked).remaining,0),settled=Math.max(0,group.amount-due);return{group,linked,due,settled}}).filter(item=>item.group.amount!==0||item.settled!==0||item.due!==0);
  const visibleCategorySummary=categorySummary;
  const rawOverviewTiles=[
    ...(showSpentTile?[{id:'spent',label:`Spent ${periodLabel}`,kind:'built-in' as const,render:()=><div className="stat-card stat-card-clickable" {...cardButtonProps(()=>detail(`Expenses ${periodLabel}`,periodExpenses))} aria-label={`Spent ${periodLabel}: ${maskSpent(periodSpent)}, Budget / Spent ${periodLabel}: ${maskOther(prefs.monthlyBudget||0)} / ${maskSpent(periodSpent)}`}><div className="stat-top"><span>Spent {periodLabel}</span><ArrowUpRight size={17}/></div>{renderMasked('tile:spent:hero',privacy.hideAll||privacy.hideSpent,money(periodSpent),'spent amount')}<small className="muted">Budget / Spent {periodLabel}: {renderMasked('tile:spent:budget',privacy.hideAll,money(prefs.monthlyBudget||0),'budget amount','span')} / {renderMasked('tile:spent:sub',privacy.hideAll||privacy.hideSpent,money(periodSpent),'period spent','span')} · {periodExpenses.length} transaction{periodExpenses.length===1?'':'s'}</small></div>}]:[]),
    ...visibleAccountTiles.map(({account,metrics,linked})=>({id:`account:${account.id}`,label:account.name,kind:'account' as const,render:()=><AccountBalanceTile account={account} balance={metrics.balance} available={metrics.available} spent={metrics.spent} transactionCount={metrics.transactionCount} billDue={creditBillDueInfo(account,today(),month)} isBillPaid={account.billPaidMonth===month} onPayBill={account.type==='credit'?(paid,amount)=>toggleCreditBillPaid(account,paid,amount):undefined} mask={{balance:privacy.hideBalance,available:privacy.hideAvailable,spent:privacy.hideSpent,all:privacy.hideAll}} reveal={{keys:revealedMaskKeys,onToggle:toggleMaskReveal}} money={money} onOpen={()=>detail(`${account.name} transactions`,linked)}/>})),
    ...(showTransactionsCountTile?[{id:'transactions-count',label:`Transactions ${periodLabel}`,kind:'built-in' as const,render:()=><button className="stat-card stat-card-clickable" onClick={()=>detail(`Transactions ${periodLabel}`,periodRows)}><div className="stat-top"><span>Transactions {periodLabel}</span><Activity size={17}/></div><strong>{periodRows.length}</strong><small className="muted">Selected period</small></button>}]:[]),
    ...(showExtraTile?[{id:'extra-transactions',label:'Unplanned Expenses',kind:'built-in' as const,render:()=><div className="stat-card stat-card-clickable extra-tile" {...cardButtonProps(()=>detail('Unplanned Expenses',extraRows))} aria-label={`Unplanned Expenses: ${maskSpent(extraSpent)}, ${extraRows.length} transactions`}><div className="stat-top"><span className="extra-title">Unplanned Expenses</span><ArrowUpRight size={16}/></div>{renderMasked('tile:extra:spent',privacy.hideAll||privacy.hideSpent,money(extraSpent),'unplanned amount')}<small className="muted">{extraRows.length} unplanned transaction{extraRows.length===1?'':'s'}</small><div className="tile-metrics"><span><small>Txns</small><b>{extraRows.length}</b></span></div></div>}]:[]),
    ...(showReceivableTile?[{id:'pending-receivables',label:'Pending Receivables',kind:'built-in' as const,render:()=><div className="stat-card stat-card-clickable receivable-tile" {...cardButtonProps(()=>detail('Pending Receivables',receivableRows))} aria-label={`Pending Receivables: ${maskReceivable(receivableTotal)}, ${receivableRows.length} transactions`}><div className="stat-top"><span className="receivable-title">Pending Receivables</span><ArrowDownLeft size={16}/></div>{renderMasked('tile:receivables:total',privacy.hideAll||!!privacy.hideReceivable,money(receivableTotal),'receivables total')}<small className="muted">Off-balance · {receivableRows.length} pending transaction{receivableRows.length===1?'':'s'}</small><div className="tile-metrics"><span><small>Txns</small><b>{receivableRows.length}</b></span></div></div>}]:[]),
    ...(showUpcomingTile?[{id:'upcoming-payment',label:'Next upcoming payment',kind:'built-in' as const,render:()=><UpcomingPaymentTile payment={unpaidRecurring[0]} transactionCount={unpaidRecurring.length} hideAmount={privacy.hideAll} revealed={revealedMaskKeys.has('tile:upcoming:amount')} onToggleReveal={()=>toggleMaskReveal('tile:upcoming:amount')} money={money} onOpen={()=>setSection('Recurring payments')}/>}]:[]),
    ...(showYouOweTile?[{id:'amount-owed',label:'Amounts you owe people',kind:'built-in' as const,render:()=><div className="stat-card stat-card-clickable" {...cardButtonProps(()=>detail('Amounts you owe people',youOweRows))} aria-label={`Amounts you owe people: ${maskBalance(youOweBalance)}`}><div className="stat-top"><span>Amounts you owe people</span><UsersRound size={17}/></div><div className="tile-hero"><small className="tile-hero-tag">Balance</small>{renderMasked('tile:youOwe:balance',privacy.hideAll||privacy.hideBalance,money(youOweBalance),'balance')}</div><small className="muted">Split balances and mapped personal expenses</small><div className="tile-metrics"><span><small>Available</small>{renderMasked('tile:youOwe:available',privacy.hideAll||privacy.hideAvailable,money(youOweGross),'available','b')}</span><span><small>Spent</small>{renderMasked('tile:youOwe:spent',privacy.hideAll||privacy.hideSpent,money(youOwePaid),'spent','b')}</span><span><small>Txns</small><b>{youOweRows.length}</b></span></div></div>}]:[]),
    ...(showTheyOweTile?[{id:'amount-they-owe',label:'Amount they owe me',kind:'built-in' as const,render:()=><div className="stat-card stat-card-clickable" {...cardButtonProps(()=>detail('Amount they owe me',theyOweRows))} aria-label={`Amount they owe me: ${maskBalance(theyOweBalance)}`}><div className="stat-top"><span>Amount they owe me</span><ArrowDownLeft size={17}/></div><div className="tile-hero"><small className="tile-hero-tag">Balance</small>{renderMasked('tile:theyOwe:balance',privacy.hideAll||privacy.hideBalance,money(theyOweBalance),'balance')}</div><small className="muted">Receivable from splits and balances</small><div className="tile-metrics"><span><small>Available</small>{renderMasked('tile:theyOwe:available',privacy.hideAll||privacy.hideAvailable,money(theyOweGross),'available','b')}</span><span><small>Spent</small>{renderMasked('tile:theyOwe:spent',privacy.hideAll||privacy.hideSpent,money(theyOwePaid),'spent','b')}</span><span><small>Txns</small><b>{theyOweRows.length}</b></span></div></div>}]:[]),
    ...visibleManualTiles.map(tile=>{const avail=tile.available??tile.amount,sp=tile.spent??0,tx=tile.transactions??0;return{id:`manual:${tile.id}`,label:tile.title,kind:'manual' as const,render:()=><article className="stat-card manual-stat-card"><div className="stat-top"><span>{tile.title}</span><small>Manual</small></div><div className="tile-hero"><small className="tile-hero-tag">Balance</small>{renderMasked(`manual:${tile.id}:balance`,privacy.hideAll||privacy.hideBalance,money(tile.amount),'balance')}</div>{tile.note&&<small className="muted">{tile.note}</small>}<div className="tile-metrics"><span><small>Available</small>{renderMasked(`manual:${tile.id}:available`,privacy.hideAll||privacy.hideAvailable,money(avail),'available','b')}</span><span><small>Spent</small>{renderMasked(`manual:${tile.id}:spent`,privacy.hideAll||privacy.hideSpent,money(sp),'spent','b')}</span><span><small>Txns</small><b>{tx}</b></span></div></article>}}),
  ];
  const orderedOverviewTiles=orderOverviewTiles(rawOverviewTiles,tileOrder);
  const orderedTileIds=orderedOverviewTiles.map(tile=>tile.id);
  const moveOverviewTile=async(id:string,direction:-1|1)=>{await saveTileOrder(moveTileInOrder(orderedTileIds,id,direction))};

  return <div className="shell"><aside className="sidebar"><a className="brand" onClick={()=>setSection('Overview')}><span className="brand-mark">f</span><span>finch<span className="brand-dot">.</span><small>PERSONAL FINANCE</small></span></a><div className="nav-label">WORKSPACE</div><nav>{nav.map(([label,Icon])=><button key={label} title={label} className={`nav-item ${section===label?'active':''}`} onClick={()=>setSection(label)}><Icon size={17}/><span>{label}</span>{label==='Transactions'&&<span className="nav-count">{transactionLedgerRows.length}</span>}{label==='Pending Receivables'&&<span className="nav-count">{receivableRows.length}</span>}</button>)}</nav><div className="sidebar-bottom"><div className="privacy">Private by design<small>Your data stays on this device</small></div><button className="profile" onClick={()=>setSection('Settings')}><span className="avatar">{activeUsername[0]?.toUpperCase()||'A'}</span><span>{activeUsername}<small>Account &amp; security</small></span></button></div></aside>
  <main className="main"><header className="topbar"><div className="crumb">Workspace　›　<b>{section}</b></div><div className="top-actions"><span className="sync"><span/> {ghSyncState.enabled?(ghSyncState.pendingChanges?'GitHub sync pending':ghSyncState.lastSyncedAt?'GitHub synced':'GitHub sync ready'):syncState.enabled?(syncState.pendingChanges?'Sync pending':syncState.lastSyncedAt?'Cloud synced':'Cloud sync ready'):'All changes saved'}</span>{onSignOut&&<button type="button" className="btn secondary signout-btn" onClick={onSignOut}><LogOut size={14}/> Switch user</button>}</div></header><div className="content"><div className="welcome-row"><div><p className="eyebrow">{new Date().toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).toUpperCase()}</p><h1>{section==='Overview'?'Good afternoon':section}</h1><p className="subhead">{section==='Overview'?'Your financial snapshot for this month.':'Your financial activity, in one place.'}</p></div><div className="welcome-actions">{section!=='Settings'&&<button className="btn primary" onClick={()=>{setEditingTransaction(undefined);setModal(true)}}><Plus size={16}/> Add transaction</button>}</div></div>
  {section==='Overview'&&<><div className="overview-bar"><span className="period-label"><CalendarDays size={16}/> Overview period</span><div className="segmented">{(['Today','Yesterday','This week','Last week','This month','Last month','Custom'] as OverviewPeriod[]).map(value=><button className={filter===value?'selected':''} key={value} onClick={()=>setFilter(value)}>{value}</button>)}</div>{filter==='Custom'&&<div className="custom-period-dates"><label>From<input type="date" aria-label="Period start date" value={customStart} onChange={e=>setCustomStart(e.target.value)}/></label><label>To<input type="date" aria-label="Period end date" value={customEnd} onChange={e=>setCustomEnd(e.target.value)}/></label></div>}<div className="overview-bar-actions"><button className={`btn secondary ${moveTilesMode?'active-toggle':''}`} onClick={()=>setMoveTilesMode(value=>!value)}>{moveTilesMode?'Done moving':'Move tiles'}</button><button className="btn secondary" onClick={()=>setTileManagerOpen(value=>!value)}>{tileManagerOpen?'Hide tile editor':'Add / edit tiles'}</button></div></div>{(prefs.monthlyBudget>0&&spent>=prefs.monthlyBudget*.8||upcomingInWeek.length>0||unusualExpenses.length>0||largeExpenses.length>0)&&<div className="alert-strip">{prefs.monthlyBudget>0&&spent>=prefs.monthlyBudget*.8&&<button onClick={()=>setSection('Settings')}><b>Budget</b><span>{Math.round(spent/prefs.monthlyBudget*100)}% of monthly limit used · {money(Math.max(0,prefs.monthlyBudget-spent))} left</span></button>}{upcomingInWeek.length>0&&<button onClick={()=>setSection('Recurring payments')}><b>Upcoming</b><span>{upcomingInWeek.length} scheduled payment{upcomingInWeek.length===1?'':'s'} due in the next 7 days</span></button>}{unusualExpenses.length>0&&<button onClick={()=>detail('Unusual expenses this month',unusualExpenses)}><b>Unusual spending</b><span>{unusualExpenses.length} expense{unusualExpenses.length===1?'':'s'} above your recent category pattern</span></button>}{largeExpenses.length>0&&<button onClick={()=>detail('Large expenses this month',largeExpenses)}><b>Large transactions</b><span>{largeExpenses.length} expense{largeExpenses.length===1?'':'s'} of {money(largeExpenseThreshold)} or more</span></button>}</div>}<section className="panel trend-panel trend-panel-top"><div className="panel-heading"><div><h2>Spending activity</h2><p>Daily expenses over the last 14 days</p></div></div><div className="trend-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={daily}><CartesianGrid stroke="#edf0eb" vertical={false}/><XAxis dataKey="date"/><YAxis/><Tooltip formatter={value=>money(Number(value))}/><Area type="monotone" dataKey="amount" stroke="#64876d" fill="#dce9dc"/></AreaChart></ResponsiveContainer></div></section><div className="stat-grid">
    {orderedOverviewTiles.map((tile,index)=>moveTilesMode?<div className="tile-move-wrap" key={tile.id} draggable onDragStart={()=>setDraggedTileId(tile.id)} onDragOver={e=>e.preventDefault()} onDrop={()=>{if(draggedTileId)void saveTileOrder(reorderTileToTarget(orderedTileIds,draggedTileId,tile.id));setDraggedTileId('')}}><div className="tile-card-controls"><span>{tile.kind}</span><div><button className="icon-btn" aria-label={`Move ${tile.label} earlier`} disabled={index===0} onClick={()=>void moveOverviewTile(tile.id,-1)}><ArrowLeft size={14}/></button><button className="icon-btn" aria-label={`Move ${tile.label} later`} disabled={index===orderedOverviewTiles.length-1} onClick={()=>void moveOverviewTile(tile.id,1)}><ArrowRight size={14}/></button></div></div>{tile.render()}</div>:<div className="tile-slot" key={tile.id}>{tile.render()}</div>)}
  </div>{tileManagerOpen&&<ManualOverviewTiles tiles={manualTiles} onSave={saveManualTiles} money={money} renderCards={false} overviewTiles={orderedOverviewTiles.map(({id,label,kind})=>({id,label,kind}))} onMoveOverviewTile={moveOverviewTile}/>}{visiblePersonTiles.length>0&&<section className="person-tiles-section"><div className="person-tiles-head"><h2>Person-wise balances</h2><small className="muted">Ordered by highest amount you owe first</small></div><div className="stat-grid person-tile-grid">{visiblePersonTiles.map(person=><article className="stat-card person-balance-tile" key={person.key} onClick={e=>{if(!(e.target as HTMLElement).closest('button'))detail(`${person.name} · transactions`,person.rows)}}><div role="button" tabIndex={0} className="tile-open-btn" onClick={e=>{if(!(e.target as HTMLElement).closest('button'))detail(`${person.name} · transactions`,person.rows)}} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();detail(`${person.name} · transactions`,person.rows)}}} aria-label={`${person.name}: You owe ${maskOther(person.iOwe)}, They owe ${maskOther(person.theyOwe)}, ${person.rows.length} transactions`}><div className="stat-top"><span>{person.name}</span><UsersRound size={16}/></div><div className="person-amounts"><div><small>I owe</small>{renderMasked(`person:${person.key}:iOwe`,privacy.hideAll,money(person.iOwe),'I owe amount','strong','amount-owe-red')}</div><div><small>They owe</small>{renderMasked(`person:${person.key}:theyOwe`,privacy.hideAll,money(person.theyOwe),'They owe amount','strong','amount-owed-green')}</div></div><div className="tile-metrics"><span><small>Available</small>{renderMasked(`person:${person.key}:available`,privacy.hideAll||privacy.hideAvailable,money(person.available),'available','b')}</span><span><small>Spent</small>{renderMasked(`person:${person.key}:spent`,privacy.hideAll||privacy.hideSpent,money(person.spent),'spent','b')}</span><span><small>Balance</small>{renderMasked(`person:${person.key}:balance`,privacy.hideAll||privacy.hideBalance,money(person.balance),'balance','b')}</span><span className="writeoff-metric"><small>Writeoff</small>{renderMasked(`person:${person.key}:writeoff`,privacy.hideAll,money(person.writeOff),'writeoff','b')}</span><span><small>Txns</small><b>{person.rows.length}</b></span></div></div>{(person.iOwe>0||person.theyOwe>0)&&<div className="person-settle-bar"><button type="button" className="btn secondary settle-btn" onClick={e=>{e.stopPropagation();openSettleModal(person)}} aria-label={`Settle ${person.name}`}>Settle</button></div>}</article>)}</div></section>}{visibleSplitGroups.length>0&&<section className="person-tiles-section"><div className="person-tiles-head"><h2>Split-wise report</h2><small className="muted">Bill totals, settled amounts, and remaining balances</small></div><div className="stat-grid">{visibleSplitGroups.slice(0,50).map(({group,linked,due,settled})=><div className="stat-card stat-card-clickable" key={group.id} {...cardButtonProps(()=>detail(`${group.description} · split transactions`,linked))} aria-label={`Split ${group.description}: ${maskBalance(due)} still owed`}><div className="stat-top"><span>{group.description}</span><span className="pill">{group.category}</span></div>{renderMasked(`split:${group.id}:due`,privacy.hideAll||privacy.hideBalance,money(due),'owed amount')}<small className="muted">{group.date} · {group.splitShares?.length||0} people · still owed</small><div className="tile-metrics"><span><small>Available</small>{renderMasked(`split:${group.id}:available`,privacy.hideAll||privacy.hideAvailable,money(group.amount),'available','b')}</span><span><small>Spent</small>{renderMasked(`split:${group.id}:spent`,privacy.hideAll||privacy.hideSpent,money(settled),'spent','b')}</span><span><small>Balance</small>{renderMasked(`split:${group.id}:balance`,privacy.hideAll||privacy.hideBalance,money(due),'balance','b')}</span><span><small>Txns</small><b>{linked.length}</b></span></div></div>)}</div></section>}{visibleCategorySummary.length>0&&<section className="person-tiles-section"><div className="person-tiles-head"><h2>Where it goes</h2><small className="muted">Spending by category ({periodLabel})</small></div><div className="stat-grid">{visibleCategorySummary.map(item=>{const limit=categoryBudgets[item.name],sharePct=periodSpent>0?Math.round(item.value/periodSpent*100):0;return <div className="stat-card stat-card-clickable" key={item.name} {...cardButtonProps(()=>detail(`${item.name} · ${periodLabel}`,item.rows))} aria-label={`Category ${item.name}: ${maskSpent(item.value)}, ${item.rows.length} transactions`}><div className="stat-top"><span>{item.name}</span><span className="pill">{sharePct}%</span></div>{renderMasked(`cat:${item.name}:spent`,privacy.hideAll||privacy.hideSpent,money(item.value),'category spent')}<small className="muted">{item.rows.length} transaction{item.rows.length===1?'':'s'}{limit?<> · Limit {renderMasked(`cat:${item.name}:limit`,privacy.hideAll,money(limit),'limit amount','span')}</>:''}</small></div>})}</div></section>}{merchantSummary.length>0&&<section className="person-tiles-section"><div className="person-tiles-head"><h2>Merchant wise</h2><small className="muted">Spending by merchant ({periodLabel})</small></div><div className="stat-grid">{merchantSummary.map(item=>{const sharePct=periodSpent>0?Math.round(item.value/periodSpent*100):0;return <div className="stat-card stat-card-clickable" key={item.name} {...cardButtonProps(()=>detail(`Merchant ${item.name} · ${periodLabel}`,item.rows))} aria-label={`Merchant ${item.name}: ${maskSpent(item.value)}, ${item.rows.length} transactions`}><div className="stat-top"><span>{item.name}</span><span className="pill">{sharePct}%</span></div>{renderMasked(`merchant:${item.name}:spent`,privacy.hideAll||privacy.hideSpent,money(item.value),'merchant spent')}<small className="muted">{item.rows.length} transaction{item.rows.length===1?'':'s'}</small></div>})}</div></section>}{paymentSummary.length>0&&<section className="person-tiles-section"><div className="person-tiles-head"><h2>Payment method</h2><small className="muted">Spending by payment method ({periodLabel})</small></div><div className="stat-grid">{paymentSummary.map(item=>{const sharePct=periodSpent>0?Math.round(item.value/periodSpent*100):0;return <div className="stat-card stat-card-clickable" key={item.name} {...cardButtonProps(()=>detail(`Payment ${item.name} · ${periodLabel}`,item.rows))} aria-label={`Payment method ${item.name}: ${maskSpent(item.value)}, ${item.rows.length} transactions`}><div className="stat-top"><span>{item.name}</span><span className="pill">{sharePct}%</span></div>{renderMasked(`payment:${item.name}:spent`,privacy.hideAll||privacy.hideSpent,money(item.value),'payment spent')}<small className="muted">{item.rows.length} transaction{item.rows.length===1?'':'s'}</small></div>})}</div></section>}</>}
  {section==='Transactions'&&<section className="panel module-panel"><div className="module-toolbar"><div><h2>{section}</h2><p>{filteredRows.length} records · stored locally</p></div><label className="searchbox"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search transactions"/></label></div><TransactionTable rows={filteredRows} money={money} privacy={privacy} revealedKeys={revealedMaskKeys} onToggleReveal={toggleMaskReveal} paidIds={paidIds} writeOffIds={writeOffIds} onPaidToggle={setTransactionPaid} onWriteOffToggle={setTransactionWriteOff} onExtraToggle={setTransactionExtra} onReceivableToggle={setTransactionReceivable} onDelete={deleteTransaction} onEdit={row=>{setEditingTransaction(row);setModal(true)}}/></section>}
  {section==='Pending Receivables'&&<section className="panel module-panel"><div className="module-toolbar"><div><h2>Pending Receivables</h2><p>{filteredReceivableRows.length} pending · {renderMasked('page:pendingReceivables:total',privacy.hideAll||!!privacy.hideReceivable,money(filteredReceivableRows.reduce((n,r)=>n+r.amount,0)),'Pending Receivables total','span')} off-balance · added to Transactions once marked Paid</p></div><div className="overview-bar-actions"><label className="searchbox"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search pending receivables"/></label><button type="button" className="btn primary" onClick={()=>{setEditingTransaction(undefined);setModal(true)}}><Plus size={16}/> Add pending receivable</button></div></div><TransactionTable rows={filteredReceivableRows} money={money} privacy={privacy} revealedKeys={revealedMaskKeys} onToggleReveal={toggleMaskReveal} showRefundFrom paidIds={paidIds} writeOffIds={writeOffIds} onPaidToggle={setTransactionPaid} onWriteOffToggle={setTransactionWriteOff} onExtraToggle={setTransactionExtra} onReceivableToggle={setTransactionReceivable} onDelete={deleteTransaction} onEdit={row=>{setEditingTransaction(row);setModal(true)}}/></section>}
  {section==='Group splits'&&<GroupSplitSection rows={rows} people={people} categoryOptions={categories} paymentOptions={payments} accountOptions={[...accounts.map(account=>account.name),...(customOptions.account||[])]} onCreateOption={addOption} onDeleteOption={deleteOption} customOptions={customOptions} onSave={saveSplit} onUpdate={updateSplit} onDelete={deleteSplit} onAddTransaction={()=>{setEditingTransaction(undefined);setModal(true)}}/>}
  {section==='Reports'&&<div className="report-stack"><OverviewReports rows={rows} money={money} onDrill={detail}/><section className="panel module-panel"><div className="panel-heading"><div><h2>Monthly cash flow</h2><p>Income and expenses grouped by calendar month</p></div></div><MonthlyReport rows={rows} money={money} onDrill={detail}/></section></div>}
  {section==='Recurring payments'&&<RecurringPaymentsSection recurring={recurring} people={people} categories={categories} payments={payments} accounts={[...accounts.map(account=>account.name),...(customOptions.account||[])]} groups={groups} customOptions={customOptions} money={money} onCreateOption={addOption} onDeleteOption={deleteOption} onSave={saveRecurring} onPaidToggle={toggleRecurringPaid} onWriteOffToggle={toggleRecurringWriteOff}/> }
  {section==='Settings'&&<section className="panel planning-panel"><h2>Settings</h2><p>Choose your base currency and default budget.</p><div className="backup-panel"><h3>User Profile &amp; Security</h3><p className="muted">Signed in as <b>{activeUsername}</b>. Each user profile has its own isolated transactions, accounts, and sync settings.</p><div className="planning-form"><label>Current password<input type="password" aria-label="Current password" value={currentPw} onChange={e=>setCurrentPw(e.target.value)} placeholder="Current password"/></label><label>New password<input type="password" aria-label="New password" value={newPw} onChange={e=>setNewPw(e.target.value)} placeholder="Minimum 4 characters"/></label><button type="button" className="btn secondary" onClick={()=>void handleChangePassword()}>Update password</button>{onSignOut&&<button type="button" className="btn primary" onClick={onSignOut}>Switch user / Sign out</button>}</div>{canManageUsers&&<div className="backup-panel"><h4>Create user (Akhil admin only)</h4><p className="muted">Only Akhil can add new user profiles on this device. New users start with a clean isolated dashboard.</p><div className="planning-form"><label>New username<input aria-label="New username" value={newUserUsername} onChange={e=>setNewUserUsername(e.target.value)} placeholder="e.g. Ravi"/></label><label>New user password<input type="password" aria-label="New user password" value={newUserPassword} onChange={e=>setNewUserPassword(e.target.value)} placeholder="Minimum 4 characters"/></label><button type="button" className="btn primary" onClick={()=>void handleCreateManagedUser()}>Create user</button></div>{managedUsers.length>0&&<div className="backup-meta"><span>Saved users: <b>{managedUsers.map(u=>u.username).join(', ')}</b></span></div>}</div>}</div><div className="planning-form"><label>Currency<CreatableCombo value={prefs.currency} options={['INR','USD','EUR','GBP',...(customOptions.currency||[])]} customValues={customOptions.currency||[]} onDeleteOption={value=>deleteOption('currency',value)} onChange={currency=>setPrefs({...prefs,currency})} onCreate={value=>addOption('currency',value)} ariaLabel="Currency"/></label><label>Monthly budget<input type="number" value={prefs.monthlyBudget} onChange={e=>setPrefs({...prefs,monthlyBudget:Number(e.target.value)})}/></label><label>Large expense alert threshold<input type="number" min="1" value={prefs.largeExpenseAlert||10000} onChange={e=>setPrefs({...prefs,largeExpenseAlert:Number(e.target.value)})}/></label><button className="btn primary" onClick={()=>{void db.settings.put({key:'preferences',value:prefs});triggerBackup();notify('Settings saved')}}>Save settings</button></div><div className="backup-panel private-panel"><h3>Private</h3><p className="muted">Hide sensitive tile amounts as ****** and uncheck to reveal the real values.</p><div className="private-checks"><label className="paid-check"><input type="checkbox" checked={privacy.hideBalance} onChange={e=>void updatePrivacyMask({hideBalance:e.target.checked})}/> Balance</label><label className="paid-check"><input type="checkbox" checked={privacy.hideAvailable} onChange={e=>void updatePrivacyMask({hideAvailable:e.target.checked})}/> Available</label><label className="paid-check"><input type="checkbox" checked={privacy.hideSpent} onChange={e=>void updatePrivacyMask({hideSpent:e.target.checked})}/> Spent</label><label className="paid-check"><input type="checkbox" checked={!!privacy.hideReceivable} onChange={e=>void updatePrivacyMask({hideReceivable:e.target.checked})}/> Pending Receivables</label><label className="paid-check"><input type="checkbox" checked={privacy.hideAll} onChange={e=>void updatePrivacyMask({hideAll:e.target.checked})}/> All</label></div></div><div className="backup-panel"><h3>Auto-backup &amp; restore</h3><p className="muted">Automatically snapshots transactions, accounts, recurring items, and settings in the background after every change without blocking the dashboard.</p><div className="backup-meta"><span>Last auto-backup: <b>{lastBackupAt?new Date(lastBackupAt).toLocaleString('en-IN'):'Not run yet'}</b></span>{backupFileName&&<span>Linked file: <b>{backupFileName}</b></span>}{getBackupFileHandle()?.name&&!backupFileName&&<span>Linked file: <b>{getBackupFileHandle()?.name}</b></span>}</div><div className="backup-actions"><button type="button" className="btn secondary" onClick={()=>void downloadJsonBackup()}>Download backup JSON</button><button type="button" className="btn secondary" onClick={()=>void linkAutoBackupFile()}>Link auto-backup file</button><label className="btn secondary backup-upload">Restore backup JSON<input type="file" accept="application/json,.json" hidden onChange={e=>void handleRestoreFile(e.target.files?.[0])}/></label><button type="button" className="btn secondary" onClick={downloadFeaturesMarkdown}>Download features guide (.md)</button></div></div><div className="backup-panel"><h3>GitHub Private Repo Sync &amp; Android App (Free 24/7)</h3><p className="muted">Host Finch on GitHub Pages (HTTPS) and install it on your Android phone &amp; tablet via Chrome <strong>⋮ → Install app</strong>. Sync data privately to your own Private GitHub repo using a fine-grained Personal Access Token (<code>Contents: Read &amp; Write</code>).</p>{installPrompt&&<div className="backup-actions"><button type="button" className="btn primary" onClick={()=>void handleInstallPwa()}>Install Finch app on device</button></div>}<div className="planning-form"><label>GitHub username<input aria-label="GitHub username" value={ghSyncState.owner} onChange={e=>updateGitHubField({owner:e.target.value})} placeholder="your-github-username"/></label><label>Private data repo<input aria-label="GitHub private repo" value={ghSyncState.repo} onChange={e=>updateGitHubField({repo:e.target.value})} placeholder="finch-finance-data"/></label><label>Branch<input aria-label="GitHub branch" value={ghSyncState.branch} onChange={e=>updateGitHubField({branch:e.target.value})} placeholder="main"/></label><label>Backup file path<input aria-label="GitHub file path" value={ghSyncState.filePath} onChange={e=>updateGitHubField({filePath:e.target.value})} placeholder="finance-backup.json"/></label><label>Personal Access Token<input type="password" aria-label="GitHub token" value={ghSyncState.token} onChange={e=>updateGitHubField({token:e.target.value})} placeholder="github_pat_..."/></label><label className="paid-check"><input type="checkbox" aria-label="Auto-sync with GitHub" checked={ghSyncState.enabled} onChange={e=>{const enabled=e.target.checked;const next=updateGitHubField({enabled});if(enabled&&next.owner&&next.repo&&next.token)void pushToGitHub(next,{force:false}).then(setGhSyncState).catch(error=>{const message=error instanceof Error?error.message:'GitHub sync failed';setGhSyncState(saveGitHubSyncConfig({pendingChanges:true,lastError:message}));notify(`GitHub sync error: ${message}`)})}}/> Auto-sync with GitHub after every change</label></div><div className="backup-meta"><span>Last GitHub sync: <b>{ghSyncState.lastSyncedAt?new Date(ghSyncState.lastSyncedAt).toLocaleString('en-IN'):'Never'}</b></span>{ghSyncState.pendingChanges&&<span className="sync-pending-tag">Pending upload</span>}{ghSyncState.lastError&&<span className="sync-error-tag">Last error: {ghSyncState.lastError}</span>}</div><div className="backup-actions"><button type="button" className="btn secondary" disabled={ghSyncBusy} onClick={()=>void handleTestGitHub()}>Test GitHub connection</button><button type="button" className="btn primary" disabled={ghSyncBusy} onClick={()=>void handlePushGitHub()}>Push to GitHub</button><button type="button" className="btn secondary" disabled={ghSyncBusy} onClick={()=>void handlePullGitHub()}>Pull from GitHub</button>{canManageUsers&&ghSyncState.token&&<button type="button" className="btn secondary" onClick={()=>void handleCopyGitHubSetupLink()}>Copy device setup link</button>}</div></div><div className="backup-panel"><h3>Cloud sync &amp; SQLite backend</h3><p className="muted">Offline-first sync against the persistent SQLite API server (<code>npm run dev:server</code>). IndexedDB stays primary so the UI remains fast even offline.</p><div className="planning-form"><label>Backend API URL<input aria-label="Backend API URL" value={syncState.apiBase} onChange={e=>updateSyncField({apiBase:e.target.value})} placeholder="/api or http://127.0.0.1:8787/api"/></label><label>Sync bearer token (optional)<input type="password" aria-label="Sync bearer token" value={syncState.token} onChange={e=>updateSyncField({token:e.target.value})} placeholder="Leave blank for local dev"/></label><label className="paid-check"><input type="checkbox" aria-label="Auto cloud sync" checked={syncState.enabled} onChange={e=>{const enabled=e.target.checked;const next=updateSyncField({enabled});if(enabled)void pushToBackend(false,next).then(setSyncState).catch(()=>{})}}/> Auto-sync after every change</label></div><div className="backup-meta"><span>Last cloud sync: <b>{syncState.lastSyncedAt?new Date(syncState.lastSyncedAt).toLocaleString('en-IN'):'Never'}</b></span><span>Sync seq: <b>#{syncState.lastSyncSeq}</b></span>{syncState.pendingChanges&&<span className="sync-pending-tag">Pending upload</span>}{syncState.lastError&&<span className="sync-error-tag">Last error: {syncState.lastError}</span>}</div><div className="backup-actions"><button type="button" className="btn secondary" disabled={syncBusy} onClick={()=>void handleTestBackend()}>Test connection</button><button type="button" className="btn primary" disabled={syncBusy} onClick={()=>void handlePushToBackend()}>Push to server</button><button type="button" className="btn secondary" disabled={syncBusy} onClick={()=>void handlePullFromBackend()}>Pull from server</button><button type="button" className="btn secondary" disabled={syncBusy} onClick={()=>void handleCreateServerBackup()}>Create server backup</button></div></div></section>}
  {section==='Accounts & cards'&&<AccountsSection accounts={accounts} rows={rows} money={money} customTypes={customOptions.accountType||[]} onCreateType={value=>addOption('accountType',value)} onDeleteType={value=>deleteOption('accountType',value)} onSave={saveAccount} onDelete={deleteAccount} onDrill={detail}/>}
  {!['Overview','Transactions','Pending Receivables','Group splits','Reports','Recurring payments','Settings','Accounts & cards'].includes(section)&&<section className="panel empty-module"><h2>{section}</h2><p>Add transactions to see your financial activity and insights.</p></section>}
  </div></main>
  {section!=='Settings'&&!modal&&<button type="button" className="mobile-fab" aria-label="Quick add transaction" onClick={()=>{setEditingTransaction(undefined);setModal(true)}}><Plus size={22}/></button>}
  {settlingPerson&&<div className="scrim" onClick={()=>setSettlingPerson(null)}><section className="modal settle-modal" role="dialog" aria-modal="true" aria-label={`Settle with ${settlingPerson.name}`} onClick={e=>e.stopPropagation()}><div className="modal-head"><div><h2>Settle with {settlingPerson.name}</h2><p>I owe {money(settlingPerson.iOwe)} · They owe {money(settlingPerson.theyOwe)} · Net balance {money(Math.abs(round2(settlingPerson.iOwe-settlingPerson.theyOwe)))}</p></div><button className="icon-btn" aria-label="Close settle modal" onClick={()=>setSettlingPerson(null)}><X/></button></div><div className="planning-form"><div className="settle-pair"><label>I owe amount<input type="number" min="0" step="any" aria-label="I owe settle amount" value={settleIOwe} onChange={e=>syncNetFromSides(e.target.value,settleTheyOwe)}/></label><label>They owe amount<input type="number" min="0" step="any" aria-label="They owe settle amount" value={settleTheyOwe} onChange={e=>syncNetFromSides(settleIOwe,e.target.value)}/></label></div><label>Direction<select aria-label="Settlement direction" value={settleDirection} onChange={e=>{const next=e.target.value as 'i-pay'|'they-pay';setSettleDirection(next);if(next==='i-pay')syncNetFromSides(String(settlingPerson.iOwe),settlingPerson.theyOwe>0?String(settlingPerson.theyOwe):'0');else syncNetFromSides(settlingPerson.iOwe>0?String(settlingPerson.iOwe):'0',String(settlingPerson.theyOwe))}}><option value="i-pay">I pay {settlingPerson.name} (net {money(Math.max(0,round2((Number(settleIOwe)||0)-(Number(settleTheyOwe)||0))))})</option><option value="they-pay">{settlingPerson.name} pays me (net {money(Math.max(0,round2((Number(settleTheyOwe)||0)-(Number(settleIOwe)||0))))})</option></select></label><label>Balance amount to pay / receive<input type="number" min="0" step="any" aria-label="Settlement amount" value={settleAmount} onChange={e=>syncSidesFromBalance(e.target.value)}/></label><div className="quick-amounts"><button type="button" className="btn secondary" onClick={()=>syncNetFromSides(String(settlingPerson.iOwe),String(settlingPerson.theyOwe))}>Full</button><button type="button" className="btn secondary" onClick={()=>syncNetFromSides(String(round2(settlingPerson.iOwe/2)),String(round2(settlingPerson.theyOwe/2)))}>50%</button><button type="button" className="btn secondary" onClick={()=>syncNetFromSides(String(settlingPerson.iOwe),'0')}>I owe only</button><button type="button" className="btn secondary" onClick={()=>syncNetFromSides('0',String(settlingPerson.theyOwe))}>They owe only</button></div><label>Account<select aria-label="Settlement account" value={settleAccount} onChange={e=>setSettleAccount(e.target.value)}>{[...new Set([settleAccount,...accounts.map(a=>a.name),...(customOptions.account||[]),'Cash'])].filter(Boolean).map(acc=><option key={acc} value={acc}>{acc}</option>)}</select></label><label>Payment method<select aria-label="Settlement payment" value={settlePayment} onChange={e=>setSettlePayment(e.target.value)}>{[...new Set([settlePayment,...payments])].filter(Boolean).map(pmt=><option key={pmt} value={pmt}>{pmt}</option>)}</select></label><div className="modal-actions"><button type="button" className="btn secondary" onClick={()=>setSettlingPerson(null)}>Cancel</button><button type="button" className="btn primary" onClick={()=>void confirmPersonSettle()}>Confirm settle</button></div></div></section></div>}
  {drill&&(()=>{const liveDrillRows=drill.rows.map(item=>rows.find(r=>r.id===item.id)||item);const drillTotalMasked=Boolean(privacy.hideAll||(privacy.hideSpent&&liveDrillRows.some(x=>x.type==='expense'&&!x.pendingReceivable))||(privacy.hideAvailable&&liveDrillRows.some(x=>x.type==='income'||x.type==='refund'))||(!!privacy.hideReceivable&&liveDrillRows.some(x=>x.pendingReceivable)));return <div className="scrim" onClick={()=>setDrill(null)}><section className="modal drill-modal" role="dialog" aria-modal="true" aria-label={drill.title} onClick={e=>e.stopPropagation()}><div className="modal-head"><div><h2>{drill.title}</h2><p>{liveDrillRows.length} transactions · {renderMasked(`drill:${drill.title}:total`,drillTotalMasked,money(liveDrillRows.reduce((n,x)=>n+x.amount,0)),`${drill.title} total`,'span')} total</p></div><button className="icon-btn" aria-label="Close details" onClick={()=>setDrill(null)}><X/></button></div><TransactionTable rows={liveDrillRows} money={money} privacy={privacy} revealedKeys={revealedMaskKeys} onToggleReveal={toggleMaskReveal} showRefundFrom={drill.title==='Pending Receivables'} paidIds={paidIds} writeOffIds={writeOffIds} onPaidToggle={setTransactionPaid} onWriteOffToggle={setTransactionWriteOff} onExtraToggle={setTransactionExtra} onReceivableToggle={setTransactionReceivable} onEdit={row=>{setEditingTransaction(row);setModal(true)}}/></section></div>})()}
  {modal&&<BatchTransactionForm key={editingTransaction?.id||'new'} categoryOptions={categories} paymentOptions={payments} merchantOptions={customOptions.merchant||[]} accountOptions={[...accounts.map(x=>x.name),...(customOptions.account||[])]} peopleOptions={people} groups={groups} customOptions={customOptions} initialTransaction={editingTransaction} defaultPendingReceivable={!editingTransaction&&section==='Pending Receivables'} onCreateOption={addOption} onEditOption={renameOption} onDeleteOption={deleteOption} onSave={saveBatch} onClose={()=>{setModal(false);setEditingTransaction(undefined)}}/>}
  {toast&&<div className="toast">{toast}</div>}</div>
}

function formatEntryTime(createdAt?:string):string{
  if(!createdAt)return '';
  const date=new Date(createdAt);
  if(Number.isNaN(date.getTime()))return '';
  return date.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'});
}

function TransactionTable({rows,money,privacy,revealedKeys,onToggleReveal,showRefundFrom=false,onDelete,onEdit,paidIds,writeOffIds,onPaidToggle,onWriteOffToggle,onExtraToggle,onReceivableToggle}:{rows:Tx[];money:(amount:number)=>string;privacy?:PrivacyMask;revealedKeys?:Set<string>;onToggleReveal?:(key:string)=>void;showRefundFrom?:boolean;onDelete?:(row:Tx)=>void;onEdit?:(row:Tx)=>void;paidIds?:Set<string>;writeOffIds?:Set<string>;onPaidToggle?:(row:Tx,paid:boolean)=>void;onWriteOffToggle?:(row:Tx,writeOff:boolean)=>void;onExtraToggle?:(row:Tx,extra:boolean)=>void;onReceivableToggle?:(row:Tx,pendingReceivable:boolean)=>void}){
  const orderedRows=useMemo(()=>newestTransactionsFirst(rows),[rows]);
  const isHidden=(row:Tx)=>!!privacy&&(privacy.hideAll||(!!privacy.hideReceivable&&!!row.pendingReceivable)||(privacy.hideSpent&&row.type==='expense'&&!row.pendingReceivable)||(privacy.hideAvailable&&(row.type==='income'||row.type==='refund')));
  return <div className="table-wrap full-table"><table><thead><tr><th>TRANSACTION</th><th>PERSON</th>{showRefundFrom&&<th>REFUND FROM</th>}<th>CATEGORY</th><th>DATE &amp; TIME</th><th>ACCOUNT</th><th className="right">AMOUNT</th>{onExtraToggle&&<th>Extra</th>}{onReceivableToggle&&<th>Receivable</th>}{onPaidToggle&&<th>Paid</th>}{onWriteOffToggle&&<th>Writeoff</th>}{(onDelete||onEdit)&&<th>Actions</th>}</tr></thead><tbody>{orderedRows.slice(0,500).map(row=>{const isShareRow=row.id.includes(':share:'),canMarkPaid=!isShareRow&&(!!row.pendingReceivable||(!!row.person&&row.person.trim().toLowerCase()!=='me'))&&!row.reverseOfTransactionId&&!row.writeOffOfTransactionId,canWriteOff=!isShareRow&&!row.reverseOfTransactionId&&!row.writeOffOfTransactionId,time=formatEntryTime(row.createdAt),hidden=isHidden(row),refundFromText=row.refundFrom||row.splitPerson||(row.person&&row.person.trim().toLowerCase()!=='me'?row.person:'—'),rowRevealKey=`tx:${row.id}`;return <tr key={row.id}><td><span className="cell-main">{row.merchant}<small>{row.description}</small></span></td><td>{row.person||'Me'}</td>{showRefundFrom&&<td>{refundFromText}</td>}<td><span className="pill">{row.category}</span></td><td><span className="cell-main"><span>{row.date}</span>{time&&<small>{time}</small>}</span></td><td>{row.account}</td><td className={`right amount ${row.type==='income'||row.type==='refund'?'positive':''}`}><MaskedValue masked={hidden} revealed={!!revealedKeys?.has(rowRevealKey)} onToggle={()=>onToggleReveal?.(rowRevealKey)} value={`${row.type==='expense'?'−':'+'}${money(row.amount)}`} label={`${row.description} amount`} as="span"/></td>{onExtraToggle&&<td>{isShareRow?'—':<label className="paid-check"><input type="checkbox" aria-label={`Extra ${row.description}`} checked={!!row.extra} onChange={e=>onExtraToggle(row,e.target.checked)}/> Extra</label>}</td>}{onReceivableToggle&&<td>{canWriteOff?<label className="paid-check"><input type="checkbox" aria-label={`Receivable ${row.description}`} checked={!!row.pendingReceivable} onChange={e=>onReceivableToggle(row,e.target.checked)}/> Receivable</label>:'—'}</td>}{onPaidToggle&&<td>{canMarkPaid?<label className="paid-check"><input type="checkbox" aria-label={`Paid ${row.description}`} checked={!!paidIds?.has(row.id)} onChange={e=>onPaidToggle(row,e.target.checked)}/> Paid</label>:'—'}</td>}{onWriteOffToggle&&<td>{canWriteOff?<label className="paid-check"><input type="checkbox" aria-label={`Writeoff ${row.description}`} checked={!!writeOffIds?.has(row.id)} onChange={e=>onWriteOffToggle(row,e.target.checked)}/> Writeoff</label>:'—'}</td>}{(onDelete||onEdit)&&<td>{onEdit&&!isShareRow?<button className="icon-btn" title="Edit transaction" aria-label={`Edit ${row.description}`} onClick={()=>onEdit(row)}>✎</button>:(!onDelete&&'—')}{onDelete&&<button className="icon-btn delete" title="Delete transaction" aria-label={`Delete ${row.description}`} onClick={()=>onDelete(row)}><Trash2 size={15}/></button>}</td>}</tr>})}</tbody></table>{orderedRows.length>500&&<p className="split-count">Showing 500 of {orderedRows.length} rows. Refine your search to see more.</p>}{!orderedRows.length&&<div className="empty">No transactions found.</div>}</div>
}
function MonthlyReport({rows,money,onDrill}:{rows:Tx[];money:(amount:number)=>string;onDrill:(title:string,rows:Tx[])=>void}){const months=new Map<string,Tx[]>();for(const row of rows){const key=row.date.slice(0,7);months.set(key,[...(months.get(key)||[]),row])}if(!months.size)return <p className="empty-report">No transactions recorded yet.</p>;return <div className="planning-list">{[...months].sort((a,b)=>b[0].localeCompare(a[0])).slice(0,24).map(([month,items])=>{const inflow=items.filter(x=>x.type==='income').reduce((n,x)=>n+x.amount,0),outflow=items.filter(x=>x.type==='expense').reduce((n,x)=>n+x.amount,0),refunds=items.filter(x=>x.type==='refund').reduce((n,x)=>n+x.amount,0);return <button className="overview-report-row" key={month} onClick={()=>onDrill(`${month} transactions`,items)}><span><b>{month}</b><small>Income {money(inflow)} · Expenses {money(outflow)}{refunds>0?` · Refunds ${money(refunds)}`:''}</small></span><span><b>{money(inflow-outflow)}</b><small>Net cash flow</small></span></button>})}</div>}
