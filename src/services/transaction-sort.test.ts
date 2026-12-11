import {describe,expect,it} from 'vitest';
import type {Tx} from '../types';
import {newestTransactionsFirst} from './transaction-sort';

const row=(id:string,date:string,createdAt?:string):Tx=>({id,date,type:'expense',amount:1,description:id,merchant:id,category:'Other',account:'Cash',payment:'Cash',reviewed:false,createdAt});
describe('transaction ordering',()=>{
  it('orders by transaction date and then latest entry time',()=>{
    expect(newestTransactionsFirst([
      row('older-entry','2026-12-09','2026-12-09T08:00:00Z'),
      row('previous-day','2026-12-08'),
      row('latest-entry','2026-12-09','2026-12-09T09:00:00Z'),
    ]).map(item=>item.id)).toEqual(['latest-entry','older-entry','previous-day']);
  });
  it('compares entry timestamps accurately across formats and offsets',()=>{
    expect(newestTransactionsFirst([
      row('no-ms','2026-12-09','2026-12-09T09:00:00Z'),
      row('with-ms','2026-12-09','2026-12-09T09:00:00.500Z'),
      row('offset-latest','2026-12-09','2026-12-09T14:35:00+05:30'),
      row('legacy-no-time','2026-12-09'),
    ]).map(item=>item.id)).toEqual(['offset-latest','with-ms','no-ms','legacy-no-time']);
  });
  it('does not mutate the source rows',()=>{
    const rows=[row('a','2026-12-08'),row('b','2026-12-09')];
    newestTransactionsFirst(rows);
    expect(rows[0].id).toBe('a');
  });
});
