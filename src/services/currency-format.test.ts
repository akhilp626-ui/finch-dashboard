import {describe,expect,it} from 'vitest';
import {formatCurrency} from './currency-format';

describe('currency formatting',()=>{
  it('keeps fractional amounts to paise/cents instead of rounding to whole units',()=>{
    expect(formatCurrency(123.45,'INR')).toContain('123.45');
    expect(formatCurrency(123.456,'INR')).toContain('123.46');
  });
});
