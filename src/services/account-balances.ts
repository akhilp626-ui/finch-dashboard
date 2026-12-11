import type {Account,Tx} from '../types';

export type TileMetrics={available:number;spent:number;balance:number;transactionCount:number};
export type CreditBillDue={daysLeft:number;isDueSoon:boolean;dueDate:string};

export function accountMetrics(account:Account,transactions:Tx[]):TileMetrics{
  const linked=transactions.filter(row=>row.account===account.name&&!row.isWriteOff&&!row.writeOffOfTransactionId&&!row.pendingReceivable);
  let inflows=0,outflows=0;
  for(const row of linked){
    if(account.type==='credit'){
      if(row.type==='expense')outflows+=row.amount;
      else if(row.type==='income'||row.type==='refund')inflows+=row.amount;
      else if(row.type==='transfer'){
        if(row.reverseOfTransactionId)outflows+=row.amount;
        else inflows+=row.amount;
      }
      continue;
    }
    if(row.type==='expense'||row.type==='transfer')outflows+=row.amount;
    else if(row.type==='income'||row.type==='refund')inflows+=row.amount;
  }
  const available=account.balance+inflows;
  return{available,spent:outflows,balance:available-outflows,transactionCount:linked.length};
}

export function creditBillDueInfo(account:Account,asOfYmd:string,currentMonth=asOfYmd.slice(0,7)):CreditBillDue|null{
  if(account.type!=='credit'||!account.billDueDay||account.billDueDay<1)return null;
  const asOf=new Date(`${asOfYmd}T00:00:00Z`);
  const year=asOf.getUTCFullYear(),monthIndex=asOf.getUTCMonth();
  const clampedDay=(y:number,m:number)=>Math.min(account.billDueDay!,new Date(Date.UTC(y,m+1,0)).getUTCDate());
  const dueThisMonth=new Date(Date.UTC(year,monthIndex,clampedDay(year,monthIndex)));
  const nextMonthDate=new Date(Date.UTC(year,monthIndex+1,1));
  const dueNextMonth=new Date(Date.UTC(nextMonthDate.getUTCFullYear(),nextMonthDate.getUTCMonth(),clampedDay(nextMonthDate.getUTCFullYear(),nextMonthDate.getUTCMonth())));
  const isPaidThisMonth=account.billPaidMonth===currentMonth;
  const target=!isPaidThisMonth&&dueThisMonth.getTime()>=asOf.getTime()?dueThisMonth:dueNextMonth;
  const daysLeft=Math.round((target.getTime()-asOf.getTime())/86400000);
  return{daysLeft,isDueSoon:!isPaidThisMonth&&daysLeft>=0&&daysLeft<5,dueDate:target.toISOString().slice(0,10)};
}

export function aggregateAccountMetrics(accounts:Account[],transactions:Tx[]):TileMetrics{
  return accounts.reduce<TileMetrics>((acc,account)=>{
    const metrics=accountMetrics(account,transactions);
    return{
      available:acc.available+metrics.available,
      spent:acc.spent+metrics.spent,
      balance:acc.balance+metrics.balance,
      transactionCount:acc.transactionCount+metrics.transactionCount,
    };
  },{available:0,spent:0,balance:0,transactionCount:0});
}

export function currentAccountBalance(account:Account,transactions:Tx[]):number{
  return accountMetrics(account,transactions).balance;
}

export function totalDebitCardBalance(accounts:Account[],transactions:Tx[]):number{
  return accounts.filter(account=>account.type==='debit').reduce((total,account)=>total+currentAccountBalance(account,transactions),0);
}
