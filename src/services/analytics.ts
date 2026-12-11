import type {Tx} from '../types';
export function sumType(rows:Tx[],type:Tx['type']):number{return rows.filter(x=>x.type===type).reduce((sum,x)=>sum+x.amount,0)}
export function expensesBetween(rows:Tx[],from:string,to:string):number{return rows.filter(x=>x.type==='expense'&&x.date>=from&&x.date<=to).reduce((sum,x)=>sum+x.amount,0)}
export function topByMerchant(rows:Tx[]):Array<{name:string;value:number}>{const totals=new Map<string,number>();for(const row of rows)if(row.type==='expense')totals.set(row.merchant,(totals.get(row.merchant)||0)+row.amount);return [...totals].map(([name,value])=>({name,value})).sort((a,b)=>b.value-a.value)}
