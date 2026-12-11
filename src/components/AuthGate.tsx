import {useEffect,useState,type FormEvent} from 'react';
import {Lock,LogIn,UserPlus} from 'lucide-react';
import App from '../App';
import {ensureDefaultUser,listUsers,readActiveUser,registerUser,signInUser,signOutUser,type UserAccount} from '../services/auth';
import {initDb,switchUserDatabase} from '../services/db';

/** Enforces local user login/registration and isolates IndexedDB + sync storage per user profile. */
export function AuthGate(){
  const[ready,setReady]=useState(false);
  const[activeUser,setActiveUser]=useState<UserAccount|null>(null);
  const[users,setUsers]=useState<UserAccount[]>([]);
  const[mode,setMode]=useState<'signin'|'signup'>('signin');
  const[username,setUsername]=useState('Akhil');
  const[password,setPassword]=useState('');
  const[confirmPassword,setConfirmPassword]=useState('');
  const[error,setError]=useState('');
  const[busy,setBusy]=useState(false);

  async function activateSession(user:UserAccount){
    switchUserDatabase(user.dbName);
    await initDb().catch(()=>{});
    setUsers(listUsers());
    setActiveUser(user);
    setPassword('');
    setConfirmPassword('');
    setError('');
  }

  useEffect(()=>{
    let alive=true;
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
      if(mode==='signup'){
        if(password!==confirmPassword)throw new Error('Passwords do not match.');
        const created=await registerUser(username,password);
        await activateSession(created);
      }else{
        const loggedIn=await signInUser(username,password);
        await activateSession(loggedIn);
      }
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
    setMode('signin');
    setUsername(lastUsername);
    setPassword('');
    setConfirmPassword('');
    setError('');
    setUsers(listUsers());
  }

  if(!ready){
    return <main className="auth-shell"><section className="auth-card"><div className="brand auth-brand"><span className="brand-mark">f</span><span>finch<span className="brand-dot">.</span><small>PERSONAL FINANCE</small></span></div><p className="muted">Loading workspace…</p></section></main>;
  }

  if(activeUser){
    return <App key={activeUser.id} currentUser={activeUser} onSignOut={handleSignOut}/>;
  }

  return <main className="auth-shell">
    <section className="auth-card" aria-label="User sign in">
      <div className="brand auth-brand">
        <span className="brand-mark">f</span>
        <span>finch<span className="brand-dot">.</span><small>PERSONAL FINANCE</small></span>
      </div>
      <h1>{mode==='signin'?'Sign in to your dashboard':'Create a new user profile'}</h1>
      <p className="subhead">{mode==='signin'?'Each user has an isolated ledger, accounts, and sync settings.':'Start a clean personal finance workspace separate from other users.'}</p>

      <div className="auth-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode==='signin'} className={mode==='signin'?'active':''} onClick={()=>{setMode('signin');setError('')}}><LogIn size={14}/> Sign in</button>
        <button type="button" role="tab" aria-selected={mode==='signup'} className={mode==='signup'?'active':''} onClick={()=>{setMode('signup');setUsername('');setPassword('');setConfirmPassword('');setError('')}}><UserPlus size={14}/> Create user</button>
      </div>

      {mode==='signin'&&users.length>0&&<div className="auth-profiles" aria-label="Saved profiles">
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
          <input aria-label="Password" type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder={mode==='signin'?'Enter password':'Minimum 4 characters'} autoComplete={mode==='signin'?'current-password':'new-password'} required/>
        </label>
        {mode==='signup'&&<label>Confirm password
          <input aria-label="Confirm password" type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Re-enter password" autoComplete="new-password" required/>
        </label>}
        {error&&<p className="auth-error" role="alert">{error}</p>}
        <button type="submit" className="btn primary auth-submit" disabled={busy}>
          <Lock size={15}/> {mode==='signin'?'Sign in':'Create user & open dashboard'}
        </button>
      </form>
    </section>
  </main>;
}
