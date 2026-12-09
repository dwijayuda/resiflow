import {defineConfig} from '@playwright/test';
const staging=process.env.R0_STATIC_HTTPS==='1',legacy=process.env.R0_LEGACY_HARNESS==='1';
const baseURL=staging?'https://127.0.0.1:4174':'http://127.0.0.1:4173';
export default defineConfig({
 testDir:'tests/browser',testMatch:legacy?'**/r0.spec.mjs':'**/*.spec.mjs',testIgnore:legacy?[]:'**/r0.spec.mjs',timeout:180000,workers:1,retries:0,
 reporter:[['list'],['html',{open:'never'}]],
 use:{browserName:(process.env.R2_BROWSER_ENGINE||'chromium') as 'chromium'|'firefox'|'webkit',baseURL,ignoreHTTPSErrors:staging,trace:'retain-on-failure',acceptDownloads:true},
 webServer:{command:staging?'python3 scripts/staging-server.py':legacy?'python3 -m http.server 4173 --bind 127.0.0.1 --directory dist-legacy-test':'npm run preview -- --port 4173 --strictPort',url:baseURL,reuseExistingServer:false,ignoreHTTPSErrors:staging,timeout:30000}
});
