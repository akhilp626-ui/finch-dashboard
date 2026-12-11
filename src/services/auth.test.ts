// @vitest-environment jsdom
import {beforeEach,describe,expect,it} from 'vitest';
import {
  changeUserPassword,
  ensureDefaultUser,
  readActiveUser,
  registerUser,
  scopedStorageKey,
  signInUser,
  signOutUser,
} from './auth';

beforeEach(()=>{
  localStorage.clear();
});

describe('multi-user auth service',()=>{
  it('seeds Akhil with password 1234 bound to the existing finch-finance database and storage keys',async()=>{
    const users=await ensureDefaultUser();
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({id:'akhil',username:'Akhil',dbName:'finch-finance',isPrimary:true});

    await expect(signInUser('Akhil','wrong')).rejects.toThrow(/Incorrect password/i);
    const akhil=await signInUser('akhil','1234');
    expect(akhil.id).toBe('akhil');
    expect(readActiveUser()?.username).toBe('Akhil');
    expect(scopedStorageKey('finch-finance:github-sync')).toBe('finch-finance:github-sync');
  });

  it('creates isolated secondary users with separate database names and scoped storage keys, and allows password changes',async()=>{
    await ensureDefaultUser();
    const meera=await registerUser('Meera','5678');
    expect(meera.username).toBe('Meera');
    expect(meera.dbName).toContain('finch-finance-user-');
    expect(scopedStorageKey('finch-finance:github-sync')).toBe(`finch-finance:github-sync:${meera.id}`);

    await expect(registerUser('Akhil','9999')).rejects.toThrow(/already exists/i);

    await changeUserPassword(meera.id,'5678','9876');
    signOutUser();
    expect(readActiveUser()).toBeNull();

    await expect(signInUser('Meera','5678')).rejects.toThrow(/Incorrect password/i);
    const signedBackIn=await signInUser('Meera','9876');
    expect(signedBackIn.id).toBe(meera.id);
  });
});
