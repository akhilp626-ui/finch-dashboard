export const USERS_STORAGE_KEY='finch-finance:users';
export const ACTIVE_USER_STORAGE_KEY='finch-finance:active-user';

export type UserAccount={
  id:string;
  username:string;
  passwordHash:string;
  salt:string;
  dbName:string;
  isPrimary?:boolean;
  createdAt:string;
};

function bytesToHex(bytes:Uint8Array):string{
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}

function randomSalt():string{
  const bytes=new Uint8Array(16);
  if(typeof globalThis.crypto?.getRandomValues==='function'){
    globalThis.crypto.getRandomValues(bytes);
  }else{
    for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(Math.random()*256);
  }
  return bytesToHex(bytes);
}

/** Pure-TS SHA-256 fallback used only when Web Crypto subtle is unavailable (e.g. non-localhost HTTP). */
function sha256Fallback(input:string):string{
  const k=new Uint32Array([
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
  ]);
  const h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const bytes=new TextEncoder().encode(input);
  const bitLen=bytes.length*8;
  const paddedLen=Math.ceil((bytes.length+9)/64)*64;
  const buf=new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length]=0x80;
  const view=new DataView(buf.buffer);
  view.setUint32(paddedLen-4,bitLen>>>0);
  view.setUint32(paddedLen-8,Math.floor(bitLen/0x100000000));
  const w=new Uint32Array(64);
  const rotr=(x:number,n:number)=>(x>>>n)|(x<<(32-n));
  for(let off=0;off<paddedLen;off+=64){
    for(let i=0;i<16;i++)w[i]=view.getUint32(off+i*4);
    for(let i=16;i<64;i++){
      const s0=rotr(w[i-15],7)^rotr(w[i-15],18)^(w[i-15]>>>3);
      const s1=rotr(w[i-2],17)^rotr(w[i-2],19)^(w[i-2]>>>10);
      w[i]=(w[i-16]+s0+w[i-7]+s1)>>>0;
    }
    let[a,b,c,d,e,f,g,hh]=h;
    for(let i=0;i<64;i++){
      const S1=rotr(e,6)^rotr(e,11)^rotr(e,25);
      const ch=(e&f)^((~e)&g);
      const temp1=(hh+S1+ch+k[i]+w[i])>>>0;
      const S0=rotr(a,2)^rotr(a,13)^rotr(a,22);
      const maj=(a&b)^(a&c)^(b&c);
      const temp2=(S0+maj)>>>0;
      hh=g;g=f;f=e;e=(d+temp1)>>>0;d=c;c=b;b=a;a=(temp1+temp2)>>>0;
    }
    h[0]=(h[0]+a)>>>0;h[1]=(h[1]+b)>>>0;h[2]=(h[2]+c)>>>0;h[3]=(h[3]+d)>>>0;
    h[4]=(h[4]+e)>>>0;h[5]=(h[5]+f)>>>0;h[6]=(h[6]+g)>>>0;h[7]=(h[7]+hh)>>>0;
  }
  return Array.from(h,n=>n.toString(16).padStart(8,'0')).join('');
}

export async function hashPassword(password:string,salt:string):Promise<string>{
  const payload=`${salt}:${password}`;
  if(typeof globalThis.crypto?.subtle?.digest==='function'){
    const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));
    return bytesToHex(new Uint8Array(digest));
  }
  return sha256Fallback(payload);
}

export function listUsers():UserAccount[]{
  try{
    if(typeof localStorage==='undefined')return[];
    const raw=localStorage.getItem(USERS_STORAGE_KEY);
    if(!raw)return[];
    const parsed=JSON.parse(raw);
    return Array.isArray(parsed)?parsed as UserAccount[]:[];
  }catch{
    return[];
  }
}

function saveUsers(users:UserAccount[]){
  try{
    if(typeof localStorage!=='undefined')localStorage.setItem(USERS_STORAGE_KEY,JSON.stringify(users));
  }catch{
    // Ignore storage quota errors cleanly.
  }
}

export function readActiveUserId():string{
  try{
    if(typeof localStorage==='undefined')return'';
    return localStorage.getItem(ACTIVE_USER_STORAGE_KEY)||'';
  }catch{
    return'';
  }
}

export function setActiveUserId(id:string){
  try{
    if(typeof localStorage==='undefined')return;
    if(id)localStorage.setItem(ACTIVE_USER_STORAGE_KEY,id);
    else localStorage.removeItem(ACTIVE_USER_STORAGE_KEY);
  }catch{
    // Ignore storage quota errors cleanly.
  }
}

export function readActiveUser():UserAccount|null{
  const id=readActiveUserId();
  if(!id)return null;
  return listUsers().find(u=>u.id===id)||null;
}

/** Returns user-scoped localStorage key; preserves original keys for the primary 'akhil' user. */
export function scopedStorageKey(baseKey:string):string{
  const id=readActiveUserId();
  if(!id||id==='akhil')return baseKey;
  return `${baseKey}:${id}`;
}

/** Seeds the primary Akhil account (password 1234) bound to the existing 'finch-finance' database. */
export async function ensureDefaultUser():Promise<UserAccount[]>{
  const existing=listUsers();
  if(existing.some(u=>u.id==='akhil'||u.username.trim().toLowerCase()==='akhil'))return existing;
  const salt=randomSalt();
  const akhil:UserAccount={
    id:'akhil',
    username:'Akhil',
    passwordHash:await hashPassword('1234',salt),
    salt,
    dbName:'finch-finance',
    isPrimary:true,
    createdAt:new Date().toISOString(),
  };
  const next=[akhil,...existing];
  saveUsers(next);
  return next;
}

export async function signInUser(username:string,password:string):Promise<UserAccount>{
  const trimmed=username.trim();
  if(!trimmed)throw new Error('Enter your username.');
  const users=await ensureDefaultUser();
  const match=users.find(u=>u.username.trim().toLowerCase()===trimmed.toLowerCase());
  if(!match)throw new Error('User not found. Check username or create a new user.');
  const hash=await hashPassword(password,match.salt);
  if(hash!==match.passwordHash)throw new Error('Incorrect password.');
  setActiveUserId(match.id);
  return match;
}

export function isAdminUser(user?:Pick<UserAccount,'id'|'isPrimary'>|null):boolean{
  return Boolean(user&&(user.id==='akhil'||user.isPrimary));
}

export async function registerUser(username:string,password:string,actor?:Pick<UserAccount,'id'|'isPrimary'>|null):Promise<UserAccount>{
  if(!isAdminUser(actor))throw new Error('Only Akhil can create new users.');
  const trimmed=username.trim();
  if(trimmed.length<2)throw new Error('Username must be at least 2 characters.');
  if(password.length<4)throw new Error('Password must be at least 4 characters.');
  const users=await ensureDefaultUser();
  if(users.some(u=>u.username.trim().toLowerCase()===trimmed.toLowerCase())){
    throw new Error(`Username "${trimmed}" already exists.`);
  }
  const slug=trimmed.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'user';
  const id=`${slug}-${Date.now().toString(36)}`;
  const salt=randomSalt();
  const user:UserAccount={
    id,
    username:trimmed,
    passwordHash:await hashPassword(password,salt),
    salt,
    dbName:`finch-finance-user-${id}`,
    createdAt:new Date().toISOString(),
  };
  saveUsers([...users,user]);
  return user;
}

export async function changeUserPassword(userId:string,currentPassword:string,newPassword:string):Promise<void>{
  if(newPassword.length<4)throw new Error('New password must be at least 4 characters.');
  const users=await ensureDefaultUser();
  const idx=users.findIndex(u=>u.id===userId);
  if(idx<0)throw new Error('Active user account not found.');
  const user=users[idx];
  const currentHash=await hashPassword(currentPassword,user.salt);
  if(currentHash!==user.passwordHash)throw new Error('Current password is incorrect.');
  const nextSalt=randomSalt();
  const updated:UserAccount={
    ...user,
    salt:nextSalt,
    passwordHash:await hashPassword(newPassword,nextSalt),
  };
  const copy=[...users];
  copy[idx]=updated;
  saveUsers(copy);
}

export function signOutUser(){
  setActiveUserId('');
}
