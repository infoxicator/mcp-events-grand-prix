import './server/load-env';
import {brandingBuild,mcpHostOutput} from './scripts/branding-build';
import { defineConfig } from 'vite';
export default defineConfig({base:'./',plugins:[brandingBuild()],publicDir:false,build:{outDir:mcpHostOutput,emptyOutDir:true,rollupOptions:{input:['mcp-host.html','mcp-sandbox.html']}}});
