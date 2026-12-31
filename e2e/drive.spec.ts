import {test, expect} from '@playwright/test';

test.describe('Local-First Drive Mode with On-Demand Room Promotion', () => {
 test('runs solo drive locally with zero server calls, switches to Jev/Autopilot, then promotes on-demand for a joined Strategy Engineer', async ({page, context}) => {
  const errors: string[] = [];
  let roomPosts = 0;
  let wsOpens = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (req) => { if (req.url().includes('/api/rooms') && req.method() === 'POST') roomPosts++; });
  page.on('websocket', () => { wsOpens++; });

  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/?drive&circuit=monza&engineer');

  await expect(page.locator('#drive-lobby')).toBeVisible();
  await expect(page.locator('#lobby-pad-badge')).toBeHidden();
  await expect(page.locator('#lobby-driver-seg button[data-dmode="human"]')).toHaveClass(/selected/);
  await expect(page.locator('#lobby-eng-seg button[data-emode="mock"]')).toHaveClass(/selected/);

  const startBtn = page.locator('#drive-start-btn');
  await expect(startBtn).toBeEnabled({timeout: 15_000});
  expect(roomPosts).toBe(0);
  expect(wsOpens).toBe(0);

  if (process.env.CAPTURE_DRIVE_SHOTS) {
   await page.screenshot({path: 'test-results/drive-lobby.png'});
  }

  // Start the local race
  await page.getByRole('navigation',{name:'Setup steps'}).getByRole('button',{name:'Race',exact:true}).click();
  await startBtn.click();
  await expect(page.locator('#drive-lobby')).toBeHidden();
  await expect(page.locator('#drive-hud')).toBeVisible();
  await expect(page.locator('#drive-conn-pill')).toBeHidden();

  // Wait for 5-second lights sequence to complete and racing to start
  await expect.poll(
   () => page.evaluate(() => (window as unknown as {__raceState?: {race: {phase: string}}}).__raceState?.race.phase),
   {timeout: 15_000},
  ).toBe('racing');
  const radio = page.getByRole('region', {name: 'Race radio'});
  // The manual start is quiet. Request a stop to bring up the engineer HUD.
  await expect(radio).toBeHidden();
  const pit = page.locator('#drive-pit-btn');
  await pit.click();
  await expect(radio.getByRole('heading', {name: 'Hamilton'})).toBeVisible();
  await expect(radio.locator('canvas.radio-wave')).toBeVisible();
  await expect(radio.locator('.radio-speaker')).toHaveText('Engineer · Simulated');
  await pit.click();
  await expect(pit).not.toHaveClass(/\bactive\b/);

  const localRoom=await page.evaluate(()=>(window as Window&{__raceState?:{room:string}}).__raceState?.room);
  await page.getByRole('button',{name:/^Menu/}).click();
  const menu=page.getByRole('dialog',{name:'Cockpit menu'});
  const [watch]=await Promise.all([context.waitForEvent('page'),menu.getByRole('link',{name:/World Feed/}).click()]);
  try{
   await watch.waitForURL(url=>url.searchParams.has('watch')&&url.searchParams.get('circuit')==='monza');
   expect(new URL(watch.url()).searchParams.has('room')).toBe(false);
   expect(await page.evaluate(()=>(window as Window&{__raceState?:{room:string}}).__raceState?.room)).toBe(localRoom);
   await expect(page.locator('#drive-conn-pill')).toBeHidden();
  }finally{await watch.close();}
  await menu.getByRole('button',{name:'Close menu'}).click();

  // 1) Drive manually with W + D (0ms local physics)
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1600);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(500);
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');

  const manualSnap = await page.evaluate(() => {
   const s = (window as unknown as {__raceState: {race: {cars: {a: {speed: number; distance: number}}}; driverMode?: {a: string}}}).__raceState;
   return {speed: s.race.cars.a.speed, dist: s.race.cars.a.distance, mode: s.driverMode?.a};
  });
  expect(manualSnap.mode).toBe('human');
  expect(manualSnap.speed).toBeGreaterThan(15);

  if (process.env.CAPTURE_DRIVE_SHOTS) {
   await page.screenshot({path: 'test-results/drive-manual.png'});
  }

  // 2) Switch live to Jev (AI)
  await page.locator('#drive-menu-btn').click();
  await page.locator('#drive-mode-switcher button[data-dmode="jev"]').click();
  await page.getByRole('button',{name:'Close menu'}).click();
  await expect.poll(
   () => page.evaluate(() => (window as unknown as {__raceState?: {driverMode?: {a: string}; intents: {a: number}}}).__raceState?.driverMode?.a),
  ).toBe('jev');
  await expect.poll(
   () => page.evaluate(() => (window as unknown as {__raceState?: {intents: {a: number}}}).__raceState?.intents.a ?? 0),
   {timeout: 8000},
  ).toBeGreaterThan(0);

  if (process.env.CAPTURE_DRIVE_SHOTS) {
   await page.screenshot({path: 'test-results/drive-jev.png'});
  }

  // 3) Switch live to Autopilot (still 0 server calls / 0 WS)
  await page.locator('#drive-menu-btn').click();
  await page.locator('#drive-mode-switcher button[data-dmode="autopilot"]').click();
  await page.getByRole('button',{name:'Close menu'}).click();
  await expect.poll(
   () => page.evaluate(() => (window as unknown as {__raceState?: {driverMode?: {a: string}}}).__raceState?.driverMode?.a),
  ).toBe('autopilot');
  await expect.poll(
   () => page.evaluate(() => (window as unknown as {__raceState?: {race: {cars: {a: {intent: {reply: string}}}}}}).__raceState?.race.cars.a.intent.reply ?? ''),
   {timeout: 8000},
  ).toContain('Autopilot');
  expect(roomPosts).toBe(0);
  expect(wsOpens).toBe(0);

  // 4) Choose a joined engineer to promote the race to an online room.
  await page.locator('#drive-menu-btn').click();
  await page.locator('#drive-eng-pill').click();
  await page.locator('#mfd-engineer-menu').click();
  await page.locator('#pause-eng-seg [data-emode="joined"]').click();
  await page.getByRole('button',{name:'Close menu'}).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('room'), {timeout: 10_000}).toBeTruthy();
  await expect.poll(
   () => page.evaluate(() => (window as unknown as {__driveDebug: {getMode: () => {local: boolean; engineerMode: string}}}).__driveDebug.getMode()),
   {timeout: 10_000},
  ).toMatchObject({local: false, engineerMode: 'joined'});
  expect(roomPosts).toBe(1);
  expect(wsOpens).toBe(1);

  // Wait for promoted online room to enter racing
  await expect.poll(
   () => page.evaluate(() => (window as unknown as {__raceState?: {race: {phase: string}}}).__raceState?.race.phase),
   {timeout: 15_000},
  ).toBe('racing');

  // Open a second tab as the Joined Strategy Engineer on the promoted room
  const engineerUrl = await page.evaluate(
   () => (window as unknown as {__driveDebug: {getMode: () => {engineerUrl: string}}}).__driveDebug.getMode().engineerUrl,
  );
  const engPage = await context.newPage();
  await engPage.setViewportSize({width: 1440, height: 900});
  await engPage.goto(engineerUrl);
  await expect(engPage.locator('#engineer-console')).toBeVisible({timeout: 15_000});
  await expect(engPage.locator('#eng-driver-badge')).toContainText('AUTOPILOT');

  // Driver cockpit should immediately see Strategy Engineer LIVE connected
  await expect(page.locator('#drive-eng-pill')).toHaveAttribute('data-state', 'connected', {timeout: 10_000});
  await expect(page.locator('#drive-eng-label')).toHaveText('Pit Wall');

  // Joined Strategy Engineer transmits "Box · Hard" order over live team radio
  await engPage.locator('#engineer-console button[data-preset="box-hard"]').click();

  if (process.env.CAPTURE_DRIVE_SHOTS) {
   await engPage.screenshot({path: 'test-results/engineer-pitwall.png'});
  }

  // Driver cockpit HUD receives the live Strategy Engineer radio call & the pit call card
  await expect(radio).toBeVisible({timeout: 8000});
  await expect(radio.locator('.radio-speaker')).toHaveText('Engineer · Live');
  await expect(radio.locator('.radio-transcript')).toContainText('Hard tyres');
  await expect(page.locator('#pit-card-title')).toContainText('Box this lap');

  if (process.env.CAPTURE_DRIVE_SHOTS) {
   await page.screenshot({path: 'test-results/drive-live-radio.png'});
  }

  // 5) Switch engineer back to Mocked Engineer
  await page.locator('#drive-menu-btn').click();
  await page.locator('#drive-eng-pill').click();
  await page.locator('#mfd-engineer-menu').click();
  await page.locator('#pause-eng-seg [data-emode="mock"]').click();
  await page.getByRole('button',{name:'Close menu'}).click();
  await expect.poll(
   () => page.evaluate(() => (window as unknown as {__raceState?: {engineerMode?: {a: string}}}).__raceState?.engineerMode?.a),
  ).toBe('mock');
  await expect(page.locator('#drive-eng-label')).toHaveText('Pit Wall');

  await engPage.close();
  expect(errors).toEqual([]);
 });
});

for(const engine of ['jev','luna'] as const)test(`Drive configures a session-only ${engine} key in an online room`,async({page,request})=>{
 const requests:{team:string;engine:string;controlStyle:string;provider?:string}[]=[];
 await page.route('**/api/rooms/*/driver-key',async route=>{
  const {team,engine,controlStyle,provider}=route.request().postDataJSON();
  requests.push({team,engine,controlStyle,provider});
  await route.continue();
 });
 await page.goto('/');
 const start=page.locator('#drive-start-btn');
 const next=page.getByRole('button',{name:'Next',exact:true});
 await page.getByRole('button',{name:'5 laps',exact:true}).click();
 await next.click();
 const assists=page.getByText('Driving assists',{exact:true});
 const keyboard=page.getByText('Keyboard controls',{exact:true});
 await expect(assists).toBeVisible();
 await expect(keyboard).toBeVisible();
 await page.getByRole('button',{name:'Autopilot',exact:true}).click();
 await expect(assists).toBeHidden();
 await expect(keyboard).toBeHidden();
 await page.getByRole('button',{name:engine==='jev'?'Jev System 1':'Luna',exact:true}).click();
 const provider=page.getByLabel('Provider',{exact:true});
 const mode=page.getByLabel('Driving mode',{exact:true});
 await expect(mode.locator('option')).toHaveText(['Tactical','Raw controls','Step-locked raw','Hybrid without traffic assist']);
 await expect(page.getByText('Session only · never stored')).toBeVisible();
 if(engine==='jev'){
  await expect(provider.locator('option')).toHaveText(['TypeSafe','OpenRouter','Vercel AI Gateway']);
  await provider.selectOption('openrouter');
 }else await expect(provider).toBeHidden();
 const key=page.locator('#lobby-driver-key');
 await next.click();
 await start.click();
 await expect(page.locator('#lobby-key-error')).toHaveText('Enter an API key to use this driver.');
 await expect(key).toBeFocused();
 expect(requests).toEqual([]);
 await key.fill('drive-test-fixture-key');
 await expect(key).toHaveAttribute('type','password');
 await page.getByRole('button',{name:'Show',exact:true}).click();
 await expect(key).toHaveAttribute('type','text');
 await page.getByRole('button',{name:'Hide',exact:true}).click();
 await mode.selectOption('step-locked');
 await next.click();
 await start.click();
 await expect(page.locator('#drive-lobby')).toBeHidden();
 await expect(key).toHaveValue('');
 expect(requests).toEqual([{team:'a',engine,controlStyle:'step-locked',provider:engine==='jev'?'openrouter':undefined}]);
 const room=new URL(page.url()).searchParams.get('room');
 const state=await request.get('/api/rooms/'+room+'/status').then(r=>r.json());
 expect(state.race.laps).toBe(5);
 expect(state.driverMode.a).toBe(engine);
 expect(state.aiControlStyle.a).toBe('step-locked');
 expect(JSON.stringify(state)).not.toContain('drive-test-fixture-key');
});
