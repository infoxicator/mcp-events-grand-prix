import {expect,test} from '@playwright/test';

test('race setup switches the local renderer and preserves a device preference across visits',async({page})=>{
 await page.setViewportSize({width:1280,height:800});
 const errors:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('console',msg=>{
  if(/Shader Error|GL_INVALID|WebGL: INVALID|Circuit asset failed|Trackside scenery unavailable/i.test(msg.text()))errors.push(msg.text());
 });
 const group=page.getByRole('group',{name:'Graphics',exact:true});
 const auto=group.getByRole('button',{name:'Auto',exact:true}),high=group.getByRole('button',{name:'High',exact:true});
 const canvas=page.locator('#drive-viewport > canvas[aria-label^="Live 3D"]');
 const width=()=>canvas.evaluate(element=>(element as HTMLCanvasElement).width);
 await page.goto('/?drive&circuit=monza&shaderDebug');
 await expect(auto).toHaveAttribute('aria-pressed','true');
 await expect(canvas).toHaveCount(1);
 const native=await width();
 await high.click();
 await expect(high).toHaveAttribute('aria-pressed','true');
 await expect(canvas).toHaveCount(1);
 await expect.poll(width).toBeGreaterThan(native);
 await page.reload();
 await expect(high).toHaveAttribute('aria-pressed','true');
 await expect(canvas).toHaveCount(1);
 await expect.poll(width).toBeGreaterThan(native);
 await page.goto('/?drive&quality=auto');
 await expect(auto).toHaveAttribute('aria-pressed','true');
 await page.goto('/?drive&circuit=las-vegas&shaderDebug');
 await expect(high).toHaveAttribute('aria-pressed','true');
 await auto.click();
 await expect(auto).toHaveAttribute('aria-pressed','true');
 await expect(canvas).toHaveCount(1);
 await expect.poll(width).toBe(native);
 await page.reload();
 await expect(auto).toHaveAttribute('aria-pressed','true');
 expect(errors).toEqual([]);
});
