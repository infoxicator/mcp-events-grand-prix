import {expect,test} from '@playwright/test';

test('Spa deep links select the same venue in Drive, Watch, Solo and the circuit tour',async({page})=>{
 const circuit='spa-francorchamps';
 await page.goto('/?drive&circuit='+circuit);
 await expect(page.getByRole('group',{name:'Circuit'}).getByRole('button',{name:'Spa-Francorchamps Day'})).toHaveClass(/selected/);
 await expect(page.locator('body')).toHaveAttribute('data-circuit',circuit);
 for(const route of ['watch','solo']){
  await page.goto('/?'+route+'&circuit='+circuit);
  await expect(page.locator('body')).toHaveAttribute('data-circuit',circuit);
  await expect(page.locator('#grand-prix-name')).toHaveText('BELGIAN GRAND PRIX');
 }
 await page.goto('/?track&circuit='+circuit);
 await expect(page.getByRole('heading',{name:'Spa-Francorchamps'})).toBeVisible();
 await page.getByRole('link',{name:'Back to cameras'}).click();
 await expect(page.locator('body')).toHaveAttribute('data-circuit',circuit);
});

test('the home configurator starts a five-lap Spa race with the selected driving mode',async({page})=>{
 await page.goto('/');
 const lobby=page.locator('#drive-lobby');
 await lobby.getByRole('button',{name:'Spa-Francorchamps Day'}).click();
 await lobby.getByRole('button',{name:'5 laps',exact:true}).click();
 const next=lobby.getByRole('button',{name:'Next',exact:true});
 await next.click();
 await lobby.getByRole('button',{name:'Autopilot',exact:true}).click();
 await lobby.getByRole('button',{name:'Back',exact:true}).click();
 await expect(lobby.getByRole('button',{name:'Spa-Francorchamps Day'})).toHaveAttribute('aria-pressed','true');
 await expect(lobby.getByRole('button',{name:'5 laps',exact:true})).toHaveAttribute('aria-pressed','true');
 await next.click();
 await expect(lobby.getByRole('button',{name:'Autopilot',exact:true})).toHaveAttribute('aria-pressed','true');
 await next.click();
 await lobby.getByRole('button',{name:'Start race · 5 laps'}).click();
 await expect(lobby).toBeHidden();
 await expect(page.locator('body')).toHaveAttribute('data-circuit','spa-francorchamps');
 await expect(page.locator('body')).toHaveAttribute('data-phase',/lights|racing/);
 await expect(page.locator('#mfd-driver-val')).toHaveText(/autopilot/i);
});
