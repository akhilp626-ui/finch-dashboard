import type {Tx} from '../types';

function timestampMs(value?:string):number{
  if(!value)return 0;
  const ms=Date.parse(value);
  return Number.isFinite(ms)?ms:0;
}

export function newestTransactionsFirst(rows:Tx[]):Tx[]{
  return [...rows].sort((a,b)=>{
    const dateA=a.date||'',dateB=b.date||'';
    if(dateA!==dateB)return dateB>dateA?1:-1;
    const timeOrder=timestampMs(b.createdAt)-timestampMs(a.createdAt);
    if(timeOrder)return timeOrder;
    return b.id.localeCompare(a.id);
  });
}
