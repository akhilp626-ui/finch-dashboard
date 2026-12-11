import {useState} from 'react';
import {ArrowDown,ArrowUp,Pencil,Plus,Trash2} from 'lucide-react';

export type ManualTile={id:string;title:string;amount:number;available?:number;spent?:number;transactions?:number;note?:string};
export type OverviewTileSummary={id:string;label:string;kind:'built-in'|'account'|'manual'};

export function orderOverviewTiles<T extends {id:string}>(tiles:T[],order:string[]):T[]{
  if(!order.length)return tiles;
  const rank=new Map(order.map((id,index)=>[id,index]));
  return [...tiles].sort((a,b)=>{
    const ra=rank.get(a.id),rb=rank.get(b.id);
    if(ra!==undefined&&rb!==undefined)return ra-rb;
    if(ra!==undefined)return -1;
    if(rb!==undefined)return 1;
    return 0;
  });
}

export function moveTileInOrder(ids:string[],id:string,direction:-1|1):string[]{
  const index=ids.indexOf(id),target=index+direction;
  if(index<0||target<0||target>=ids.length)return ids;
  const next=[...ids];
  [next[index],next[target]]=[next[target],next[index]];
  return next;
}

export function reorderTileToTarget(ids:string[],sourceId:string,targetId:string):string[]{
  const from=ids.indexOf(sourceId),to=ids.indexOf(targetId);
  if(from<0||to<0||from===to)return ids;
  const next=[...ids];
  const[moved]=next.splice(from,1);
  next.splice(to,0,moved);
  return next;
}

export function ManualOverviewTiles({tiles,onSave,money,renderCards=true,overviewTiles,onMoveOverviewTile}:{tiles:ManualTile[];onSave:(tiles:ManualTile[])=>Promise<void>;money:(amount:number)=>string;renderCards?:boolean;overviewTiles?:OverviewTileSummary[];onMoveOverviewTile?:(id:string,direction:-1|1)=>Promise<void>}){
  const[title,setTitle]=useState(''),[amount,setAmount]=useState(''),[available,setAvailable]=useState(''),[spent,setSpent]=useState(''),[transactions,setTransactions]=useState(''),[note,setNote]=useState(''),[editing,setEditing]=useState(''),[error,setError]=useState('');
  function reset(){setTitle('');setAmount('');setAvailable('');setSpent('');setTransactions('');setNote('');setEditing('');setError('')}
  async function submit(){
    const hasBalance=amount.trim()!==''&&Number.isFinite(Number(amount));
    const hasAvailable=available.trim()!==''&&Number.isFinite(Number(available));
    const spentNum=spent.trim()===''?0:Number(spent);
    if(!title.trim()||(!hasBalance&&!hasAvailable)||!Number.isFinite(spentNum)){setError('Enter a tile name and valid numeric amounts.');return}
    const availableNum=hasAvailable?Number(available):Number(amount);
    const balanceNum=hasBalance?Number(amount):availableNum-spentNum;
    const txCount=transactions.trim()===''?0:Math.max(0,Math.round(Number(transactions)||0));
    const tile:ManualTile={id:editing||crypto.randomUUID(),title:title.trim(),amount:balanceNum,available:availableNum,spent:spentNum,transactions:txCount,note:note.trim()||undefined};
    await onSave(editing?tiles.map(item=>item.id===editing?tile:item):[...tiles,tile]);
    reset();
  }
  async function move(index:number,direction:-1|1){
    const next=[...tiles],target=index+direction;
    if(target<0||target>=next.length)return;
    [next[index],next[target]]=[next[target],next[index]];
    await onSave(next);
  }
  return <>
    {renderCards&&tiles.length>0&&<div className="manual-tile-grid">{tiles.map(tile=>{const avail=tile.available??tile.amount,sp=tile.spent??0,tx=tile.transactions??0;return <article className="stat-card manual-stat-card" key={tile.id}><div className="stat-top"><span>{tile.title}</span><small>Manual</small></div><strong>{money(tile.amount)}</strong>{tile.note&&<small className="muted">{tile.note}</small>}<div className="tile-metrics"><span><small>Available</small><b>{money(avail)}</b></span><span><small>Spent</small><b>{money(sp)}</b></span><span><small>Txns</small><b>{tx}</b></span></div></article>})}</div>}
    <section className="panel manual-tiles-panel">
      <div><h2>Custom overview tiles</h2><p>Add, edit, delete, or move manual overview tiles. Use the arrows to change tile order.</p></div>
      <div className="planning-form">
        <label>Tile name<input aria-label="Custom tile name" value={title} onChange={e=>setTitle(e.target.value)} placeholder="Travel fund"/></label>
        <label>Balance amount<input aria-label="Custom tile amount" type="number" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00"/></label>
        <label>Available amount<input aria-label="Custom tile available" type="number" step="0.01" value={available} onChange={e=>setAvailable(e.target.value)} placeholder="Optional"/></label>
        <label>Spent amount<input aria-label="Custom tile spent" type="number" step="0.01" value={spent} onChange={e=>setSpent(e.target.value)} placeholder="0.00"/></label>
        <label>Transactions<input aria-label="Custom tile transactions" type="number" min="0" step="1" value={transactions} onChange={e=>setTransactions(e.target.value)} placeholder="0"/></label>
        <label>Subtitle (optional)<input aria-label="Custom tile subtitle" value={note} onChange={e=>setNote(e.target.value)} placeholder="Manual balance"/></label>
        <button className="btn primary" onClick={()=>void submit()}>{editing?<><Pencil size={15}/> Save tile</>:<><Plus size={15}/> Add tile</>}</button>
        {editing&&<button className="btn secondary" onClick={reset}>Cancel</button>}
      </div>
      {error&&<p className="split-error">{error}</p>}
      <div className="planning-list">{tiles.map((tile,index)=>{const avail=tile.available??tile.amount,sp=tile.spent??0,tx=tile.transactions??0;return <div className="planning-row" key={tile.id}><span><b>{tile.title}</b><small>Balance {money(tile.amount)} · Available {money(avail)} · Spent {money(sp)} · {tx} txns{tile.note?` · ${tile.note}`:''}</small></span><div className="manual-tile-actions"><button className="icon-btn" aria-label={`Move ${tile.title} up`} disabled={index===0} onClick={()=>void move(index,-1)}><ArrowUp size={15}/></button><button className="icon-btn" aria-label={`Move ${tile.title} down`} disabled={index===tiles.length-1} onClick={()=>void move(index,1)}><ArrowDown size={15}/></button><button className="icon-btn" aria-label={`Edit ${tile.title}`} onClick={()=>{setEditing(tile.id);setTitle(tile.title);setAmount(String(tile.amount));setAvailable(tile.available!==undefined?String(tile.available):'');setSpent(tile.spent!==undefined?String(tile.spent):'');setTransactions(tile.transactions!==undefined?String(tile.transactions):'');setNote(tile.note||'');setError('')}}><Pencil size={15}/></button><button className="icon-btn delete" aria-label={`Delete ${tile.title}`} onClick={()=>{if(editing===tile.id)reset();void onSave(tiles.filter(item=>item.id!==tile.id))}}><Trash2 size={15}/></button></div></div>})}{!tiles.length&&<p className="empty">No custom tiles yet.</p>}</div>
      {overviewTiles&&overviewTiles.length>1&&onMoveOverviewTile&&<div className="tile-order-section"><h3>Overview tile order</h3><p>Move any overview, account, or custom tile earlier or later on the Overview grid.</p><div className="planning-list">{overviewTiles.map((item,index)=><div className="planning-row" key={item.id}><span><b>{item.label}</b><small>{item.kind}</small></span><div className="manual-tile-actions"><button className="icon-btn" aria-label={`Move tile ${item.label} earlier`} disabled={index===0} onClick={()=>void onMoveOverviewTile(item.id,-1)}><ArrowUp size={15}/></button><button className="icon-btn" aria-label={`Move tile ${item.label} later`} disabled={index===overviewTiles.length-1} onClick={()=>void onMoveOverviewTile(item.id,1)}><ArrowDown size={15}/></button></div></div>)}</div></div>}
    </section>
  </>;
}
