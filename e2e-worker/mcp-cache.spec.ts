import {readFile} from 'node:fs/promises';
import {test,expect} from '@playwright/test';

const v36Assets={
 'mcp-app.js':'mcp-app-DD77gtAB.js',
 'mcp-app.css':'mcp-app-BxZuZIqj.css',
 'event-log-view.js':'event-log-view-BHOzNunB.js',
};
const legacy=(file:string)=>new URL('../compat/mcp/assets/'+file,import.meta.url);

test('a cached v36 MCP widget loads its original models and paints Silverstone',async({page,request,baseURL})=>{
 const assetErrors:string[]=[];
 page.on('response',response=>{
  if(response.url().includes('/mcp/assets/')&&!response.ok())assetErrors.push(response.status()+' '+response.url());
 });
 await page.route('http://127.0.0.1:8799/config',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,json:{...await response.json(),testStrategy:false}});
 });
 // Replay the cached HTML on the existing SDK sandbox. The v36 markup is
 // identical to the new template apart from its fingerprinted asset URLs.
 await page.route(baseURL+'/mcp',async route=>{
  if(route.request().method()!=='POST'||route.request().postDataJSON().method!=='resources/read'){
   await route.continue();return;
  }
  const response=await route.fetch();
  const body=await response.text();
  const packet=JSON.parse(body.split('\n').find(line=>line.startsWith('data: '))?.slice(6)??body) as {
   result:{contents:{text:string}[]};
  };
  const content=packet.result.contents[0];
  content.text=content.text.replace(/\/(mcp-app|event-log-view)-[\w-]{8}\.(js|css)"/g,(path,stem,extension)=>{
   const cached=v36Assets[(stem+'.'+extension) as keyof typeof v36Assets];
   return cached?'/'+cached+'"':path;
  });
  await route.fulfill({response,contentType:'application/json',body:JSON.stringify(packet)});
 });
 // A browser can keep its immutable JS and CSS after the MCP host caches the HTML.
 // Model requests still reach the newly deployed Worker.
 const cached=Object.values(v36Assets);
 await page.route('**/mcp/assets/*',async route=>{
  const file=new URL(route.request().url()).pathname.split('/').at(-1)!;
  if(!cached.includes(file)){await route.continue();return;}
  await route.fulfill({body:await readFile(legacy(file)),contentType:file.endsWith('.css')?'text/css':'text/javascript',
   headers:{'Access-Control-Allow-Origin':'*','Cross-Origin-Resource-Policy':'cross-origin'}});
 });
 await page.goto('http://127.0.0.1:8799/?player=both&autoplay=1&circuit=silverstone');
 const app=page.frameLocator('#app-frame').frameLocator('iframe'),feed=app.locator('#viewport');
 await expect(feed).toHaveAttribute('data-feed-view',/^(3d|map)$/,{timeout:25_000});
 expect(assetErrors).toEqual([]);
 await expect(feed).toHaveAttribute('data-feed-view','3d');
 await expect(feed.locator('canvas[aria-label="Live 3D Silverstone circuit"]')).toBeVisible();

 // Also cover clients that cached just the HTML and need the original JS entry.
 const script=await request.get('/mcp/assets/'+v36Assets['mcp-app.js'],{headers:{Origin:'null'}});
 expect(script.ok()).toBe(true);
 expect(script.headers()['access-control-allow-origin']).toBe('*');
 expect((await script.body()).equals(await readFile(legacy(v36Assets['mcp-app.js'])))).toBe(true);
});
