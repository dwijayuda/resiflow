import React, {useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import markup from './legacy-workspace.html?raw';
import WorkspacePanel from './workspace/WorkspacePanel';
// Transitional bridge: preserve recovered operator workflow during R0.
// The static, repository-owned markup is the only HTML inserted here.
function App(){useEffect(()=>{void import('./app.mjs').catch((error: unknown)=>{
 const status=document.getElementById('message');
 if(status){status.hidden=false;status.textContent='Aplikasi tidak siap: '+String(error);}
 });},[]);return <><WorkspacePanel/><div dangerouslySetInnerHTML={{__html:markup}}/></>;}
const root=document.getElementById('root');if(!root)throw Error('Missing application root');
createRoot(root).render(<App/>);
