import {useEffect,useState,type FormEvent} from 'react';
import {Lock} from 'lucide-react';
import App from '../App';
import {ensureDefaultUser,listUsers,readActiveUser,signInUser,signOutUser,type UserAccount} from '../services/auth';
import {initDb,switchUserDatabase} from '../services/db';
import {consumeGitHubSetupFromHash} from '../services/github-sync';

/** Enforces user login and isolates IndexedDB + sync storage per user profile. */
export function AuthGate(){
  const[ready,setReady]=useState(false);
  const[activeUser,setActiveUser]=useState<UserAccount|null>(null);
  const[users,setUsers]=useState<UserAccount[]>([]);
  const[username,setUsername]=useState('Akhil');
  const[password,setPassword]=useState('');
  const[error,setError]=useState('');
  const[busy,setBusy]=useState(false);

  async function activateSession(user:UserAccount){
    switchUserDatabase(user.dbName);
    await initDb().catch(()=>{});
    setUsers(listUsers());
    setActiveUser(user);
    setPassword('');
    setError('');
  }

  useEffect(()=>{
    let alive=true;
    consumeGitHubSetupFromHash();
    void ensureDefaultUser().then(async seeded=>{
      if(!alive)return;
      setUsers(seeded);
      const saved=readActiveUser();
      if(saved){
        await activateSession(saved);
      }
      if(alive)setReady(true);
    });
    return()=>{alive=false};
  },[]);

  async function submit(event:FormEvent){
    event.preventDefault();
    setError('');
    setBusy(true);
    try{
      const loggedIn=await signInUser(username,password);
      await activateSession(loggedIn);
    }catch(err){
      setError(err instanceof Error?err.message:'Unable to sign in.');
    }finally{
      setBusy(false);
    }
  }

  function handleSignOut(){
    const lastUsername=activeUser?.username||'Akhil';
    signOutUser();
    setActiveUser(null);
    setUsername(lastUsername);
    setPassword('');
    setError('');
    setUsers(listUsers());
  }

  if(!ready){
    return <main className="auth-shell"><section className="auth-card"><div className="brand auth-brand"><span className="brand-mark">f</span><span>finch<span className="brand-dot">.</span><small>PERSONAL FINANCE</small></span></div><p className="muted">Loading workspace…</p></section></main>;
  }

  if(activeUser){
    return <App key={activeUser.id} currentUser={activeUser} onSignOut={handleSignOut} onUsersChange={()=>setUsers(listUsers())}/>;
  }

  return <main className="auth-shell">
    <section className="auth-card" aria-label="User sign in">
      <div className="brand auth-brand">
        <span className="brand-mark">f</span>
        <span>finch<span className="brand-dot">.</span><small>PERSONAL FINANCE</small></span>
      </div>
      <h1>Sign in to your dashboard</h1>
      <p className="subhead">Each user has an isolated ledger, accounts, and sync settings. Only Akhil can create new users.</p>

      {users.length>0&&<div className="auth-profiles" aria-label="Saved profiles">
        {users.map(user=><button key={user.id} type="button" className={`auth-profile-chip ${username.trim().toLowerCase()===user.username.toLowerCase()?'selected':''}`} onClick={()=>{setUsername(user.username);setError('')}}>
          <span className="avatar">{user.username[0]?.toUpperCase()||'U'}</span>
          <span>{user.username}</span>
        </button>)}
      </div>}

      <form className="auth-form" onSubmit={e=>void submit(e)}>
        <label>Username
          <input aria-label="Username" value={username} onChange={e=>setUsername(e.target.value)} placeholder="e.g. Akhil" autoComplete="username" required/>
        </label>
        <label>Password
          <input aria-label="Password" type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter password" autoComplete="current-password" required/>
        </label>
        {error&&<p className="auth-error" role="alert">{error}</p>}
        <button type="submit" className="btn primary auth-submit" disabled={busy}>
          <Lock size={15}/> Sign in
        </button>
      </form>
    </section>
  </main>;
}
