import markup from '../../src/legacy-workspace.html?raw';
const root=document.getElementById('root');if(!root)throw Error('Missing harness root');root.innerHTML=markup;void import('../../src/app.mjs').catch(e=>{const el=document.getElementById('message');if(el){el.hidden=false;el.textContent=String(e);}throw e;});
