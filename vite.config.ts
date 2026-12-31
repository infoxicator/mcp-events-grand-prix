import './server/load-env';
import {defineConfig} from 'vite';
import {brandingBuild,webOutput} from './scripts/branding-build';
import {unbranded} from './src/race/branding';
export default defineConfig({
 publicDir:unbranded?false:'public',
 plugins:[brandingBuild(true)],
 // Playwright can write HTML traces during a local race. A full page
 // reload for one of those files would throw away the driver's session.
 server:{watch:{ignored:['**/artifacts/**','**/test-results/**','**/worker-test-results/**']}},
 build:{outDir:webOutput},
});
