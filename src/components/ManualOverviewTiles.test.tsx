// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {ManualOverviewTiles,moveTileInOrder,orderOverviewTiles,reorderTileToTarget,type ManualTile} from './ManualOverviewTiles';

afterEach(()=>cleanup());

describe('manual overview tiles and ordering',()=>{
  it('orders and moves tile ids without mutating the source list',()=>{
    const items=[{id:'a'},{id:'b'},{id:'c'}];
    expect(orderOverviewTiles(items,['c','a']).map(item=>item.id)).toEqual(['c','a','b']);
    expect(moveTileInOrder(['a','b','c'],'b',-1)).toEqual(['b','a','c']);
    expect(reorderTileToTarget(['a','b','c'],'c','a')).toEqual(['c','a','b']);
  });

  it('adds, edits, moves, and deletes manual tiles',async()=>{
    let tiles:ManualTile[]=[];
    const onSave=vi.fn(async(next:ManualTile[])=>{tiles=next});
    const money=(n:number)=>`₹${n}`;
    const {rerender}=render(<ManualOverviewTiles tiles={tiles} onSave={onSave} money={money}/>);

    fireEvent.change(screen.getByLabelText('Custom tile name'),{target:{value:'Emergency cash'}});
    fireEvent.change(screen.getByLabelText('Custom tile amount'),{target:{value:'5000'}});
    fireEvent.change(screen.getByLabelText('Custom tile subtitle'),{target:{value:'At home'}});
    fireEvent.click(screen.getByRole('button',{name:/Add tile/}));
    await waitFor(()=>expect(tiles).toHaveLength(1));
    expect(tiles[0]).toMatchObject({title:'Emergency cash',amount:5000,note:'At home'});

    rerender(<ManualOverviewTiles tiles={tiles} onSave={onSave} money={money}/>);
    fireEvent.change(screen.getByLabelText('Custom tile name'),{target:{value:'Travel jar'}});
    fireEvent.change(screen.getByLabelText('Custom tile amount'),{target:{value:'2000'}});
    fireEvent.click(screen.getByRole('button',{name:/Add tile/}));
    await waitFor(()=>expect(tiles).toHaveLength(2));

    rerender(<ManualOverviewTiles tiles={tiles} onSave={onSave} money={money}/>);
    fireEvent.click(screen.getByRole('button',{name:'Move Travel jar up'}));
    await waitFor(()=>expect(tiles.map(t=>t.title)).toEqual(['Travel jar','Emergency cash']));

    rerender(<ManualOverviewTiles tiles={tiles} onSave={onSave} money={money}/>);
    fireEvent.click(screen.getByRole('button',{name:'Edit Travel jar'}));
    fireEvent.change(screen.getByLabelText('Custom tile amount'),{target:{value:'2500'}});
    fireEvent.click(screen.getByRole('button',{name:/Save tile/}));
    await waitFor(()=>expect(tiles[0].amount).toBe(2500));

    rerender(<ManualOverviewTiles tiles={tiles} onSave={onSave} money={money}/>);
    fireEvent.click(screen.getByRole('button',{name:'Delete Emergency cash'}));
    await waitFor(()=>expect(tiles).toHaveLength(1));
    expect(tiles[0].title).toBe('Travel jar');
  });
});
