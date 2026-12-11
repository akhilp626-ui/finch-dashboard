import type {Tx} from '../types';

export type OverviewPeriod='Today'|'Yesterday'|'This week'|'Last week'|'This month'|'Last month'|'Last 7 days'|'Custom';
export type PeriodOptions={weekStartsMonday?:boolean;customStart?:string;customEnd?:string};

function shiftDays(ymd:string,days:number):string{
  const date=new Date(`${ymd}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}

function weekStartFor(ymd:string,weekStartsMonday=true):string{
  const date=new Date(`${ymd}T00:00:00Z`);
  const day=date.getUTCDay();
  const offset=weekStartsMonday?(day===0?6:day-1):day;
  return shiftDays(ymd,-offset);
}

export function periodBounds(period:OverviewPeriod,asOf=new Date().toISOString().slice(0,10),options:PeriodOptions={}):{start:string;end:string}{
  if(period==='Today')return{start:asOf,end:asOf};
  if(period==='Yesterday'){const y=shiftDays(asOf,-1);return{start:y,end:y}}
  if(period==='This week')return{start:weekStartFor(asOf,options.weekStartsMonday??true),end:asOf};
  if(period==='Last week'){const thisStart=weekStartFor(asOf,options.weekStartsMonday??true);return{start:shiftDays(thisStart,-7),end:shiftDays(thisStart,-1)}}
  if(period==='This month')return{start:`${asOf.slice(0,7)}-01`,end:asOf};
  if(period==='Last month'){
    const date=new Date(`${asOf.slice(0,7)}-01T00:00:00Z`);
    date.setUTCDate(0);
    const end=date.toISOString().slice(0,10);
    return{start:`${end.slice(0,7)}-01`,end};
  }
  if(period==='Custom'){
    const rawStart=options.customStart||asOf,rawEnd=options.customEnd||rawStart;
    return rawStart<=rawEnd?{start:rawStart,end:rawEnd}:{start:rawEnd,end:rawStart};
  }
  return{start:shiftDays(asOf,-6),end:asOf};
}

export function transactionsForPeriod(rows:Tx[],period:OverviewPeriod,asOf=new Date().toISOString().slice(0,10),options:PeriodOptions={}):Tx[]{
  const{start,end}=periodBounds(period,asOf,options);
  return rows.filter(row=>row.date>=start&&row.date<=end);
}
