import {defineConfig} from '@playwright/test';

const visual = /(?:spa-review|circuit-review|reference-review|realism-v2)\.spec\.ts$/;
const mcp = /mcp(?:-[\w-]+)?\.spec\.ts$/;

export default defineConfig({
 testDir:'./e2e',
 timeout:120000,
 workers:1,
 retries:0,
 reporter:'list',
 projects:[
  {name:'web',testIgnore:[visual,mcp]},
  {name:'mcp',testMatch:mcp},
  {name:'visual',testMatch:visual},
 ],
 use:{
  baseURL:'http://127.0.0.1:5387',headless:true,
  channel:process.platform==='darwin'?'chromium':undefined,
  viewport:{width:1440,height:980},trace:'retain-on-failure',screenshot:'only-on-failure',
 },
 webServer:[
  {command:'npm start',url:'http://127.0.0.1:5387/health',reuseExistingServer:false,env:{PORT:'5387',NODE_OPTIONS:'--import=./e2e/fixtures/strategy-callback.mjs',JEV_MOCK:'1',ENGINEER_MOCK:'1',RACE_SPEED:'18'}},
  {command:'npm run mcp:host',url:'http://127.0.0.1:5388',reuseExistingServer:false,env:{PORT:'5387',MCP_HOST_PORT:'5388'}},
 ],
});
