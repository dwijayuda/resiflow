import {createRoot} from 'react-dom/client';
import WorkspacePanel from './workspace/WorkspacePanel';
import OfflineStatus from './product/OfflineStatus';
import CommercialApp from './commercial/CommercialApp';
function App(){return <><a className="r6-skip" href="#r6-main">Lewati ke workspace</a><header className="r6-header"><div className="brand"><span className="logo" aria-hidden="true">RF</span><div><h1>ResiFlow</h1><p>Workspace resi lokal · Tidak ada unggahan</p></div></div></header><main id="r6-main" tabIndex={-1} className="r6-main"><OfflineStatus/><WorkspacePanel/></main><footer className="foot">ResiFlow · Simpan cadangan .resiflow secara berkala.</footer></>;}
const root=document.getElementById('root');if(!root)throw Error('Missing application root');createRoot(root).render(import.meta.env.MODE==='commercial'?<CommercialApp/>:<App/>);
