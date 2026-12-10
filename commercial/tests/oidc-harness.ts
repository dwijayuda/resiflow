// Test-only entry; imports production handler with fixed isolated provider.
import fixtures from './harness.ts';
import {createWorker} from '../src/index.ts';
import {makeProvider} from '../src/provider.ts';
import type {Env} from '../src/db.ts';
const base='http://127.0.0.1:8788';
const worker=createWorker(()=>makeProvider({authorization:base+'/authorize',token:base+'/token',jwks:base+'/jwks'},'synthetic-client','synthetic-secret-only'));
export default {fetch(request:Request,env:Env){return new URL(request.url).pathname.startsWith('/__r7_test/')?fixtures.fetch(request,env):worker.fetch(request,env);}};
