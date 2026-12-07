import './server/load-env';
import {defineConfig} from 'vite';
import {brandingBuild,webOutput} from './scripts/branding-build';
import {unbranded} from './src/race/branding';
export default defineConfig({
 publicDir:unbranded?false:'public',
 plugins:[brandingBuild(true)],
 build:{outDir:webOutput},
});
