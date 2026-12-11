import type {Tx} from '../types';
import {indexSplitTransactions,settleShare} from '../services/split-settlement';
import {summarizePersonBalances} from '../services/personal-balances';

type Drill = (title:string, rows:Tx[])=>void;
export function OverviewReports({rows,money,onDrill}:{rows:Tx[];money:(amount:number)=>string;onDrill:Drill}){
  const groups=rows.filter(row=>row.splitGroupId&&row.splitShares?.length);
  const splitRows=indexSplitTransactions(rows);
  const personEntries=summarizePersonBalances(rows).filter(item=>item.iOwe>0||item.theyOwe>0);
  return <div className="overview-report-grid"><section className="panel overview-report"><div className="panel-heading"><div><h2>Person-wise balances</h2><p>Split shares and transactions mapped to a person</p></div></div>{personEntries.length?personEntries.map(item=><button className="overview-report-row overview-report-row-3" key={item.key} onClick={()=>onDrill(`${item.name} · balance transactions`,item.rows)}><span><b>{item.name}</b><small>{item.groupsCount?`${item.groupsCount} split groups`:'Personal transactions'}</small></span><span><b className="amount-owe-red">{money(item.iOwe)}</b><small>You owe</small></span><span><b className="amount-owed-green">{money(item.theyOwe)}</b><small>They owe you</small></span></button>):<p className="empty-report">No outstanding balances.</p>}</section>
  <section className="panel overview-report"><div className="panel-heading"><div><h2>Split-wise report</h2><p>Bill total, amount settled, and outstanding amount</p></div></div>{groups.length?groups.slice(0,50).map(group=>{const linked=splitRows.get(group.splitGroupId||group.id)||[group],due=(group.splitShares||[]).reduce((sum,share)=>sum+settleShare(group,share,linked).remaining,0);return <button className="overview-report-row" key={group.id} onClick={()=>onDrill(`${group.description} · split transactions`,linked)}><span><b>{group.description}</b><small>{group.date} · {group.splitShares?.length||0} people</small></span><span><b>{money(group.amount)}</b><small>{money(due)} still owed</small></span></button>}):<p className="empty-report">Create a group split to see bill-level details.</p>}</section></div>
}
