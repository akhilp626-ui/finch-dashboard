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

  it('restricts user creation exclusively to Akhil and keeps each created user isolated',async()=>{
    await ensureDefaultUser();
    await expect(registerUser('Stranger','5678',null)).rejects.toThrow(/Only Akhil/i);

    const akhil=await signInUser('Akhil','1234');
    const meera=await registerUser('Meera','5678',akhil);
    expect(meera.username).toBe('Meera');
    expect(meera.dbName).toContain('finch-finance-user-');
    // Creating a secondary user keeps Akhil active until sign-out
    expect(readActiveUser()?.id).toBe('akhil');

    await expect(registerUser('Another','9999',meera)).rejects.toThrow(/Only Akhil/i);
    await expect(registerUser('Akhil','9999',akhil)).rejects.toThrow(/already exists/i);

    const signedInMeera=await signInUser('Meera','5678');
    expect(scopedStorageKey('finch-finance:github-sync')).toBe(`finch-finance:github-sync:${signedInMeera.id}`);

    await changeUserPassword(meera.id,'5678','9876');
    signOutUser();
    expect(readActiveUser()).toBeNull();

    await expect(signInUser('Meera','5678')).rejects.toThrow(/Incorrect password/i);
    const signedBackIn=await signInUser('Meera','9876');
    expect(signedBackIn.id).toBe(meera.id);
  });
});
