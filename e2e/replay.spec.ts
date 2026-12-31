import {expect,test} from '@playwright/test';

test('historical race picker plays recorded telemetry and switches 2D and 3D views',async({page})=>{
 const errors:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto('/?replay=9590&view=telemetry');
 await expect(page.getByRole('heading',{name:'2024 Italian Grand Prix'})).toBeVisible();
 const map=page.getByRole('img',{name:'2D track map of recorded race positions'});
 await expect(map).toBeVisible();
 const grid=await map.evaluate(canvas=>(canvas as HTMLCanvasElement).toDataURL());
 await expect(page.locator('#replay-standings tr')).toHaveCount(20);
 const telemetry=page.getByRole('region',{name:'Driver telemetry'});
 const currentDriver=telemetry.getByRole('combobox',{name:'Driver telemetry'}).locator('option:checked');
 await expect(currentDriver).toHaveText('Charles Leclerc · Ferrari');
 await page.getByLabel('Lap',{exact:true}).selectOption('16');
 await expect(page.locator('#replay-lap')).toHaveText('Lap 16 / 53');
 expect(await map.evaluate(canvas=>(canvas as HTMLCanvasElement).toDataURL())).not.toBe(grid);
 await expect(page.locator('#replay-driver-speed')).toHaveText(/\d+ km\/h/);
 await page.getByRole('button',{name:'Lando Norris',exact:true}).click();
 await expect(currentDriver).toHaveText('Lando Norris · McLaren');
 await page.getByLabel('Playback speed').selectOption('64');
 await page.getByRole('button',{name:'Play',exact:true}).click();
 const start=await page.locator('#replay-elapsed').textContent();
 await expect(page.locator('#replay-elapsed')).not.toHaveText(start!);
 await page.getByRole('button',{name:'Pause',exact:true}).click();
 await page.getByRole('button',{name:'3D track',exact:true}).click();
 await expect(page.getByRole('button',{name:'3D track',exact:true})).toHaveAttribute('aria-pressed','true');
 const scene=page.getByRole('img',{name:'3D view of recorded race positions'});
 await expect(scene).toBeVisible();
 await expect.poll(()=>scene.evaluate(canvas=>(canvas as HTMLCanvasElement).width)).toBeGreaterThan(300);
 await expect(scene).toHaveAttribute('data-model','ready');
 const cameras=page.getByRole('group',{name:'3D replay camera'});
 const recordedTime=await page.locator('#replay-elapsed').textContent();
 for(const name of ['Follow','Chase','Overview']){
  const choice=cameras.getByRole('button',{name,exact:true});
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed','true');
  const marker=page.locator('.history-marker');
  if(name==='Chase')await expect(marker).toBeHidden();else await expect(marker).toBeVisible();
  await expect(page.locator('#replay-elapsed')).toHaveText(recordedTime!);
 }
 await expect(page.locator('.history-marker')).toHaveText('NOR');
 await page.getByRole('button',{name:'2D telemetry'}).click();
 await expect(cameras).toBeHidden();
 await expect(page.getByRole('img',{name:'3D view of recorded race positions'})).toHaveCount(0);
 await page.getByLabel('Race',{exact:true}).selectOption('9558');
 await expect(page.getByRole('heading',{name:'2024 British Grand Prix'})).toBeVisible();
 await expect(currentDriver).toHaveText('Lewis Hamilton · Mercedes');
 await page.getByLabel('Lap',{exact:true}).selectOption('30');
 await expect(page.locator('#replay-weather')).toContainText('Rain');
 await expect(page.getByRole('region',{name:'Model benchmark',includeHidden:true})).toBeHidden();
 await expect(page.getByRole('button',{name:'Copy prompt'})).toBeHidden();
 await expect(page).toHaveURL(/replay=9558&view=telemetry/);
 expect(errors).toEqual([]);
});

test('a replay benchmark link displays the model panel',async({page})=>{
 await page.route('**/api/replay-benchmarks/fixture/status',route=>route.fulfill({json:{
  race:'9590',driver:16,connected:true,time:0,total:2,done:false,results:[],
 }}));
 await page.goto('/?replay&benchmark=fixture');
 const benchmark=page.getByRole('region',{name:'Model benchmark'});
 await expect(benchmark.getByRole('heading',{name:'Model strategy benchmark'})).toBeVisible();
 await expect(benchmark.getByRole('button',{name:'Start benchmark'})).toBeEnabled();
});
