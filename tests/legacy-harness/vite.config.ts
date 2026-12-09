import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
export default defineConfig({root:fileURLToPath(new URL('./',import.meta.url)),publicDir:fileURLToPath(new URL('../../public/',import.meta.url)),base:'/',build:{target:'es2022',outDir:fileURLToPath(new URL('../../dist-legacy-test/',import.meta.url)),emptyOutDir:true}});
