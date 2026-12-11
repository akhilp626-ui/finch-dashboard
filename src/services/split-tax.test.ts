import {describe,expect,it} from 'vitest';
import {allocateGstShares,distributeSplitAmount} from './split-tax';

describe('group split GST',()=>{
  it('defaults to cents-exact equal base shares',()=>expect(distributeSplitAmount(500,3)).toEqual([166.67,166.67,166.66]));
  it('allocates five percent GST across shares and reconciles the inclusive total',()=>{
    const shares=allocateGstShares(500,5,[166.67,166.67,166.66]);
    expect(shares).toEqual([{baseAmount:166.67,gstAmount:8.33,amount:175},{baseAmount:166.67,gstAmount:8.33,amount:175},{baseAmount:166.66,gstAmount:8.34,amount:175}]);
    expect(shares.reduce((sum,share)=>sum+share.amount,0)).toBe(525);
  });
  it('reconciles per-share GST rounding by assigning the residual to the last share',()=>{
    const shares=allocateGstShares(10,5,[3.33,3.33,3.34]);
    expect(shares.reduce((sum,share)=>sum+share.gstAmount,0)).toBe(0.5);
    expect(shares.at(-1)?.gstAmount).toBe(0.16);
  });
});
