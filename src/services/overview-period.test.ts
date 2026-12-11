import {describe,expect,it} from 'vitest';
import type {Tx} from '../types';
import {transactionsForPeriod} from './overview-period';

const row=(id:string,date:string):Tx=>({id,date,type:'expense',amount:10,description:id,merchant:id,category:'Food',account:'Cash',payment:'Cash',reviewed:false});
const rows=[
  row('nov-mid','2026-11-15'),
  row('last-week','2026-12-02'),
  row('old-month','2026-11-30'),
  row('month-start','2026-12-01'),
  row('week-start','2026-12-03'),
  row('this-mon','2026-12-07'),
  row('yesterday','2026-12-08'),
  row('today','2026-12-09'),
  row('future','2026-12-10'),
];
describe('overview period filtering',()=>{
  it('includes transactions in the selected month up to today',()=>expect(transactionsForPeriod(rows,'This month','2026-12-09').map(x=>x.id)).toEqual(['last-week','month-start','week-start','this-mon','yesterday','today']));
  it('includes only transactions from today',()=>expect(transactionsForPeriod(rows,'Today','2026-12-09').map(x=>x.id)).toEqual(['today']));
  it('includes only transactions from yesterday',()=>expect(transactionsForPeriod(rows,'Yesterday','2026-12-09').map(x=>x.id)).toEqual(['yesterday']));
  it('filters This week and Last week using Monday start',()=>{
    expect(transactionsForPeriod(rows,'This week','2026-12-09',{weekStartsMonday:true}).map(x=>x.id)).toEqual(['this-mon','yesterday','today']);
    expect(transactionsForPeriod(rows,'Last week','2026-12-09',{weekStartsMonday:true}).map(x=>x.id)).toEqual(['last-week','old-month','month-start','week-start']);
  });
  it('filters Last month and Custom date ranges',()=>{
    expect(transactionsForPeriod(rows,'Last month','2026-12-09').map(x=>x.id)).toEqual(['nov-mid','old-month']);
    expect(transactionsForPeriod(rows,'Custom','2026-12-09',{customStart:'2026-12-07',customEnd:'2026-12-08'}).map(x=>x.id)).toEqual(['this-mon','yesterday']);
  });
  it('includes the last seven days through today and excludes future rows',()=>expect(transactionsForPeriod(rows,'Last 7 days','2026-12-09').map(x=>x.id)).toEqual(['week-start','this-mon','yesterday','today']));
});
