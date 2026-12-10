import {expect,test} from '@playwright/test';

test('strategy screen displays each call and its consequence',async({page})=>{
 await page.setViewportSize({width:390,height:700});
 await page.goto('/?strategy');
 await expect(page.getByRole('heading',{name:'Strategy lab'})).toBeVisible();
 const scenario=page.getByRole('group',{name:'Scenario'});
 await expect(scenario.getByRole('button',{name:'Corner judgement'})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('img',{name:'Track distance × lateral offset'})).toBeVisible();
 const deadlines=page.getByRole('columnheader',{name:'Deadlines missed'});
 await expect(deadlines).toBeHidden();
 await expect(page.getByText('Completed runs',{exact:true})).toBeVisible();
 await page.getByText('Detailed splits',{exact:true}).click();
 await expect(deadlines).toBeVisible();
 const table=page.getByRole('region',{name:'Strategy comparison'});
 const frame=table.locator('..');
 await expect(frame).toHaveClass(/can-scroll-right/);
 await table.evaluate(scroll=>{scroll.scrollLeft=scroll.scrollWidth;});
 await expect(frame).not.toHaveClass(/can-scroll-right/);

 for(const [id,call,outcome] of [
  ['battery','Hold the boost for defence','Deployment'],
  ['fuel','Lift early in sector 2','Fuel at flag +0.12 kg'],
  ['fight','Let the faster car through','P4 · group gap'],
  ['tyres','Push for one lap','Next gap 0.25 s'],
  ['pit','Cover the rival’s stop','Stays on track this lap'],
  ['weather','Box for intermediates','Intermediates · 0 intermediate set'],
  ['team','Swap back. The pass did not happen.','Jev ahead · +0 team points'],
  ['pit-replay','The current pit exit puts us in traffic','2.70 s slower'],
 ]){
  const choice=scenario.locator(`[data-scenario="${id}"]`);
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed','true');
  if(id==='battery'||id==='pit-replay')await page.getByText('Detailed splits',{exact:true}).first().click();
  await expect(page.getByText(call,{exact:false}).first()).toBeVisible();
  await expect(page.getByText(outcome,{exact:false}).first()).toBeVisible();
  if(id==='battery')await expect(page.getByText('Fourth is out of range. Release the boost to attack second.',{exact:false})).toBeVisible();
  if(id==='fuel')await expect(page.getByText('The fuel margin is still negative.',{exact:false})).toBeVisible();
  if(id==='pit-replay')await expect(page.getByRole('columnheader',{name:'Before pit entry'}).first()).toBeVisible();
 }
});

test('live strategy presents provider results, escapes radio text and cancels when switching scenarios',async({page})=>{
 await page.route('**/api/strategy/models',route=>route.fulfill({json:{jev:'fixture-jev',chatgpt:'fixture-gpt'}}));
 await page.route('**/api/strategy/live?benchmark=battery',async route=>{
  const {batteryReplay,batteryState}=await import('../src/race/strategy-benchmarks');
  const variants=[1,8].map(closing=>({
   closing,responseMs:95,pairs:[[batteryReplay(batteryState(closing),17,'defend','<b>Hold defence</b>'),batteryReplay(batteryState(closing),17,'attack')]],
  }));
  await route.fulfill({json:{model:'fixture-gpt',variants}});
 });
 await page.goto('/?strategy');
 await page.locator('[data-scenario="battery"]').click();
 await page.getByRole('button',{name:'Run live ChatGPT benchmark'}).click();
 await expect(page.getByRole('status')).toHaveText('Live benchmark complete.');
 await expect(page.getByText('ChatGPT · fixture-gpt', {exact:false})).toBeVisible();
 await expect(page.getByText('<b>Hold defence</b>',{exact:true}).first()).toBeVisible();
 await expect(page.getByText('95 ms',{exact:true}).first()).toBeVisible();

 let started!:()=>void;
 const intercepted=new Promise<void>(resolve=>{started=resolve;});
 let release!:()=>void;
 const held=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/api/strategy/live?benchmark=corner',async route=>{
  started();
  await held;
  await route.fulfill({json:{model:'late-fixture',runs:[]}}).catch(()=>{});
 });
 await page.locator('[data-scenario="corner"]').click();
 await page.getByRole('button',{name:'Run live Jev benchmark'}).click();
 await intercepted;
 await expect(page.getByRole('button',{name:'Cancel benchmark'})).toBeVisible();
 await page.locator('[data-scenario="fuel"]').click();
 release();
 await expect(page.getByRole('heading',{name:'Fuel by sector'})).toBeVisible();
 await expect(page.getByRole('status')).toBeHidden();
});

test('live endpoint refuses provider calls in mock mode',async({request,baseURL})=>{
 const models=await request.get('/api/strategy/models');
 expect(await models.json()).toEqual({jev:null,chatgpt:null});
 const response=await request.post('/api/strategy/live?benchmark=battery',{headers:{Origin:baseURL!}});
 expect(response.status()).toBe(503);
});

test('the Spa strategy link opens the measured sector crossover',async({page})=>{
 await page.goto('/?strategy&circuit=spa-francorchamps');
 await expect(page.getByRole('button',{name:'Ardennes shower'})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('img',{name:'Sector wetness (%) over race time (s)'})).toBeVisible();
 await expect(page.getByRole('cell',{name:'intermediate',exact:true}).first()).toBeVisible();
 await expect(page.getByRole('cell',{name:'wet',exact:true})).toBeVisible();
});
