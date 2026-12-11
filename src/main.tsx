import React from 'react';
import {createRoot} from 'react-dom/client';
import {AuthGate} from './components/AuthGate';
import './style.css';

class AppErrorBoundary extends React.Component<{children:React.ReactNode},{error:Error|null}>{
  state:{error:Error|null}={error:null};
  static getDerivedStateFromError(error:Error){return{error}}
  render(){
    if(this.state.error){
      return <main style={{padding:24,fontFamily:'sans-serif'}}><h2>Dashboard failed to render</h2><pre style={{whiteSpace:'pre-wrap',color:'#b91c1c'}}>{this.state.error.stack||this.state.error.message}</pre></main>;
    }
    return this.props.children;
  }
}

const rootEl=document.getElementById('root')!;
if(typeof window!=='undefined'&&'serviceWorker' in navigator&&!navigator.webdriver){
  const hadController=Boolean(navigator.serviceWorker.controller);
  let reloaded=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(hadController&&!reloaded){reloaded=true;window.location.reload()}
  });
  window.addEventListener('load',()=>{
    navigator.serviceWorker.register('./sw.js').then(reg=>reg.update().catch(()=>{})).catch(()=>{});
  });
}
createRoot(rootEl).render(<React.StrictMode><AppErrorBoundary><AuthGate/></AppErrorBoundary></React.StrictMode>);
