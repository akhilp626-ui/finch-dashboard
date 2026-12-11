import {buildBackupSnapshot,restoreBackupSnapshot,type BackupSnapshot} from './auto-backup';
import {db} from './db';
import {readActiveUserId,scopedStorageKey} from './auth';

export const GITHUB_SYNC_STORAGE_KEY='finch-finance:github-sync';

export type GitHubSyncConfig={
  owner:string;
  repo:string;
  branch:string;
  filePath:string;
  token:string;
  enabled:boolean;
  lastSha:string;
  lastSyncedAt:string;
  pendingChanges:boolean;
  lastError:string;
};

export type GitHubRepoInfo={
  fullName:string;
  isPrivate:boolean;
  defaultBranch:string;
};

function defaultGitHubConfig():GitHubSyncConfig{
  const activeId=readActiveUserId();
  return{
    owner:!activeId||activeId==='akhil'?'akhilp626-ui':'',
    repo:'finch-finance-data',
    branch:'main',
    filePath:'finance-backup.json',
    token:'',
    enabled:false,
    lastSha:'',
    lastSyncedAt:'',
    pendingChanges:false,
    lastError:'',
  };
}

export function readGitHubSyncConfig():GitHubSyncConfig{
  const base=defaultGitHubConfig();
  try{
    if(typeof localStorage==='undefined')return base;
    const raw=localStorage.getItem(scopedStorageKey(GITHUB_SYNC_STORAGE_KEY));
    if(!raw)return base;
    return{...base,...(JSON.parse(raw) as Partial<GitHubSyncConfig>)};
  }catch{
    return base;
  }
}

export function saveGitHubSyncConfig(patch:Partial<GitHubSyncConfig>):GitHubSyncConfig{
  const merged={...readGitHubSyncConfig(),...patch};
  const next:GitHubSyncConfig={
    ...merged,
    owner:merged.owner.trim(),
    repo:merged.repo.trim(),
    branch:merged.branch.trim()||'main',
    filePath:merged.filePath.trim().replace(/^\/+/,'')||'finance-backup.json',
    token:merged.token.trim(),
  };
  try{
    if(typeof localStorage!=='undefined')localStorage.setItem(scopedStorageKey(GITHUB_SYNC_STORAGE_KEY),JSON.stringify(next));
  }catch{
    // Ignore storage quota errors so sync metadata never blocks UI state.
  }
  return next;
}

export function encodeBase64Utf8(text:string):string{
  const bytes=new TextEncoder().encode(text);
  let binary='';
  for(let offset=0;offset<bytes.length;offset+=0x8000){
    binary+=String.fromCharCode(...bytes.subarray(offset,offset+0x8000));
  }
  return btoa(binary);
}

export function decodeBase64Utf8(encoded:string):string{
  const clean=encoded.replace(/[\r\n\s]+/g,'');
  const binary=atob(clean);
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function assertGitHubConfig(config:GitHubSyncConfig){
  if(!config.owner||!config.repo||!config.token){
    throw new Error('Enter GitHub username, private repo name, and Personal Access Token.');
  }
}

function ghHeaders(token:string,withJson=false):Record<string,string>{
  return{
    Accept:'application/vnd.github+json',
    Authorization:`Bearer ${token.trim()}`,
    'X-GitHub-Api-Version':'2022-11-28',
    ...(withJson?{'Content-Type':'application/json'}:{}),
  };
}

function contentsUrl(config:GitHubSyncConfig):string{
  const encodedPath=config.filePath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`;
}

async function fetchGitHubJson<T>(url:string,init?:RequestInit):Promise<T>{
  const res=await fetch(url,{cache:'no-store',...init});
  const data=await res.json().catch(()=>({})) as T&{message?:string};
  if(!res.ok){
    const err=new Error(data.message||`GitHub API error ${res.status}`) as Error&{status?:number};
    err.status=res.status;
    throw err;
  }
  return data;
}

/** Verifies GitHub token access and repository privacy metadata. */
export async function testGitHubConnection(override?:Partial<GitHubSyncConfig>):Promise<GitHubRepoInfo>{
  const config=override?saveGitHubSyncConfig(override):readGitHubSyncConfig();
  assertGitHubConfig(config);
  const repo=await fetchGitHubJson<{full_name:string;private:boolean;default_branch:string}>(
    `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`,
    {method:'GET',headers:ghHeaders(config.token)},
  );
  return{fullName:repo.full_name,isPrivate:repo.private,defaultBranch:repo.default_branch};
}

async function fetchRemoteFile(config:GitHubSyncConfig):Promise<{sha:string;content:string}|null>{
  const res=await fetch(`${contentsUrl(config)}?ref=${encodeURIComponent(config.branch)}`,{
    method:'GET',
    cache:'no-store',
    headers:ghHeaders(config.token),
  });
  if(res.status===404)return null;
  const data=await res.json().catch(()=>({})) as {sha?:string;content?:string;message?:string};
  if(!res.ok)throw new Error(data.message||`GitHub API error ${res.status}`);
  if(!data.sha||typeof data.content!=='string')throw new Error('Unexpected GitHub file response.');
  return{sha:data.sha,content:data.content};
}

let inFlightPush:Promise<GitHubSyncConfig>|null=null;

/** Pushes the current IndexedDB backup snapshot to the configured private GitHub repository. */
export async function pushToGitHub(override?:Partial<GitHubSyncConfig>,options?:{force?:boolean}):Promise<GitHubSyncConfig>{
  if(ghTimer){clearTimeout(ghTimer);ghTimer=null}
  if(inFlightPush)await inFlightPush.catch(()=>{});
  const run=(async():Promise<GitHubSyncConfig>=>{
    const config=override?saveGitHubSyncConfig(override):readGitHubSyncConfig();
    assertGitHubConfig(config);
    const[transactions,accounts,settings]=await Promise.all([
      db.transactions.toArray(),
      db.accounts.toArray(),
      db.settings.toArray(),
    ]);
    const snapshot=buildBackupSnapshot(transactions,accounts,settings);
    const content=encodeBase64Utf8(JSON.stringify(snapshot,null,2));
    const remote=await fetchRemoteFile(config);
    if(remote&&!options?.force&&config.lastSha!==remote.sha){
      throw new Error('Remote GitHub data changed on another device. Pull from GitHub first or click Push to GitHub.');
    }
    const putWithSha=(sha?:string)=>fetchGitHubJson<{content:{sha:string}}>(contentsUrl(config),{
      method:'PUT',
      headers:ghHeaders(config.token,true),
      body:JSON.stringify({
        message:`Finch sync ${snapshot.updatedAt}`,
        content,
        branch:config.branch,
        ...(sha?{sha}:{}),
      }),
    });
    let result:{content:{sha:string}};
    try{
      result=await putWithSha(remote?.sha);
    }catch(error){
      const status=(error as {status?:number}).status;
      if(status===409){
        if(!options?.force){
          throw new Error('Remote GitHub data changed on another device. Pull from GitHub first or click Push to GitHub.');
        }
        const latestRemote=await fetchRemoteFile(config);
        result=await putWithSha(latestRemote?.sha);
      }else{
        throw error;
      }
    }
    return saveGitHubSyncConfig({
      ...config,
      lastSha:result.content.sha,
      lastSyncedAt:snapshot.updatedAt,
      pendingChanges:false,
      lastError:'',
    });
  })();
  inFlightPush=run;
  try{
    return await run;
  }finally{
    if(inFlightPush===run)inFlightPush=null;
  }
}

function parseSnapshot(rawContent:string):BackupSnapshot{
  const parsed=JSON.parse(decodeBase64Utf8(rawContent)) as Partial<BackupSnapshot>;
  if(parsed.version!==1||!Array.isArray(parsed.transactions)||!Array.isArray(parsed.accounts)||!Array.isArray(parsed.settings)){
    throw new Error('Invalid Finch backup JSON in GitHub repository.');
  }
  return parsed as BackupSnapshot;
}

/** Pulls the latest backup snapshot from the private GitHub repository and restores IndexedDB. */
export async function pullFromGitHub(override?:Partial<GitHubSyncConfig>):Promise<{config:GitHubSyncConfig;snapshot:BackupSnapshot}>{
  const config=override?saveGitHubSyncConfig(override):readGitHubSyncConfig();
  assertGitHubConfig(config);
  const remote=await fetchRemoteFile(config);
  if(!remote)throw new Error('No backup file found in GitHub repo yet. Push from a device first.');
  const snapshot=parseSnapshot(remote.content);
  await restoreBackupSnapshot(snapshot);
  const updated=saveGitHubSyncConfig({
    ...config,
    lastSha:remote.sha,
    lastSyncedAt:new Date().toISOString(),
    pendingChanges:false,
    lastError:'',
  });
  return{config:updated,snapshot};
}

/** Pulls from GitHub only when auto-sync is enabled, no local push is pending, and the remote SHA changed. */
export async function pullFromGitHubIfNewer(override?:Partial<GitHubSyncConfig>):Promise<{updated:boolean;config:GitHubSyncConfig;snapshot?:BackupSnapshot}>{
  const config=override?saveGitHubSyncConfig(override):readGitHubSyncConfig();
  if(!config.enabled||config.pendingChanges||!config.owner||!config.repo||!config.token){
    return{updated:false,config};
  }
  const remote=await fetchRemoteFile(config);
  if(!remote||remote.sha===config.lastSha)return{updated:false,config};
  const snapshot=parseSnapshot(remote.content);
  await restoreBackupSnapshot(snapshot);
  const next=saveGitHubSyncConfig({
    ...config,
    lastSha:remote.sha,
    lastSyncedAt:new Date().toISOString(),
    pendingChanges:false,
    lastError:'',
  });
  return{updated:true,config:next,snapshot};
}

let ghTimer:ReturnType<typeof setTimeout>|null=null;
let ghRunning=false;
let ghQueuedAgain=false;

/** Debounces an offline-first background push to GitHub after local edits. */
export function scheduleGitHubSync(onComplete?:(config:GitHubSyncConfig)=>void){
  const existing=readGitHubSyncConfig();
  if(!existing.enabled||!existing.owner||!existing.repo||!existing.token)return;
  const current=saveGitHubSyncConfig({pendingChanges:true});
  onComplete?.(current);
  if(ghTimer)clearTimeout(ghTimer);
  ghTimer=setTimeout(()=>{
    ghTimer=null;
    if(ghRunning){ghQueuedAgain=true;return}
    ghRunning=true;
    void pushToGitHub(undefined,{force:false})
      .then(updated=>{onComplete?.(updated)})
      .catch(error=>{
        const failed=saveGitHubSyncConfig({
          pendingChanges:true,
          lastError:error instanceof Error?error.message:'GitHub sync failed',
        });
        onComplete?.(failed);
      })
      .finally(()=>{
        ghRunning=false;
        if(ghQueuedAgain){
          ghQueuedAgain=false;
          scheduleGitHubSync(onComplete);
        }
      });
  },800);
}

const GH_SETUP_PREFIX='#gh-setup=';

/** Builds a device-transfer URL hash link keeping the PAT client-side in the URL fragment only. */
export function buildGitHubSetupLink(baseHref?:string):string{
  const config=readGitHubSyncConfig();
  assertGitHubConfig(config);
  const payload=encodeBase64Utf8(JSON.stringify({
    owner:config.owner,
    repo:config.repo,
    branch:config.branch,
    filePath:config.filePath,
    token:config.token,
  }));
  const rawBase=baseHref||(typeof window!=='undefined'?`${window.location.origin}${window.location.pathname}`:'https://akhilp626-ui.github.io/finch-dashboard/');
  const cleanBase=rawBase.split('#')[0].split('?')[0];
  return `${cleanBase}${GH_SETUP_PREFIX}${encodeURIComponent(payload)}`;
}

/** Reads and strips a one-tap #gh-setup= configuration hash when opening a setup link on a new device. */
export function consumeGitHubSetupFromHash():GitHubSyncConfig|null{
  try{
    if(typeof window==='undefined'||!window.location.hash.startsWith(GH_SETUP_PREFIX))return null;
    const encoded=decodeURIComponent(window.location.hash.slice(GH_SETUP_PREFIX.length));
    const parsed=JSON.parse(decodeBase64Utf8(encoded)) as Partial<GitHubSyncConfig>;
    if(!parsed.owner||!parsed.repo||!parsed.token)return null;
    const saved=saveGitHubSyncConfig({
      owner:parsed.owner,
      repo:parsed.repo,
      branch:parsed.branch||'main',
      filePath:parsed.filePath||'finance-backup.json',
      token:parsed.token,
      enabled:true,
      lastSha:'',
      pendingChanges:false,
      lastError:'',
    });
    window.history.replaceState({},'',window.location.pathname+window.location.search);
    return saved;
  }catch{
    return null;
  }
}
