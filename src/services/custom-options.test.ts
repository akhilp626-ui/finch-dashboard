import{describe,expect,it,vi}from'vitest';
import{createCustomOption,type CustomOptions}from'./custom-options';

describe('custom dropdown values',()=>{
  it('saves new values so the caller can keep them for future dropdowns',async()=>{
    let stored:CustomOptions={};
    const persist=vi.fn(async(value:CustomOptions)=>{stored=value});
    const result=await createCustomOption({},'category','Pets',persist);
    expect(result?.value).toBe('Pets');
    expect(stored.category).toEqual(['Pets']);
    expect(persist).toHaveBeenCalledTimes(1);
  });
  it('normalizes valid currency codes and rejects unsupported values before saving',async()=>{
    const persist=vi.fn(async()=>{});
    const valid=await createCustomOption({},'currency','cad',persist);
    expect(valid?.value).toBe('CAD');
    expect(await createCustomOption({},'currency','not-a-code',persist)).toBeNull();
    expect(persist).toHaveBeenCalledTimes(1);
  });
  it('reuses a value without adding a duplicate',async()=>{
    const persist=vi.fn(async()=>{});
    const result=await createCustomOption({person:['Asha']},'person','asha',persist);
    expect(result?.value).toBe('Asha');
    expect(result?.options.person).toEqual(['Asha']);
    expect(persist).not.toHaveBeenCalled();
  });
});
