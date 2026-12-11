import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import './style.css';
import {initDb} from './services/db';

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
  window.addEventListener('load',()=>{navigator.serviceWorker.register('./sw.js').catch(()=>{})});
}
initDb()
  .catch((err:unknown)=>{console.error('Database initialization warning:',err)})
  .finally(()=>{
    createRoot(rootEl).render(<React.StrictMode><AppErrorBoundary><App/></AppErrorBoundary></React.StrictMode>);
  });
