import {test,expect} from '@playwright/test';
import {createSession} from '../../src/assistant/session.js';
// Component protocol tests only. These fixtures are never business/AI acceptance.
async function scriptedPreview(page){
 await page.route('**/api/assistant/status',r=>r.fulfill({json:{enabled:true,message:'组件测试替身，不是真实模型'}}));
 await page.route('**/api/assistant/plan',async r=>{
  const p=r.request().postDataJSON(),draft=createSession(p.plan,p.settings,p.candidates);
  await draft.execute('move_place',{placeId:'test-0',dayIndex:1,position:1});
  await r.fulfill({json:{plan:draft.plan,settings:draft.settings,validation:await draft.execute('validate_plan'),trace:[{tool:'move_place',ok:true}],summary:'组件测试草稿',modelUsed:true}});
 });
 await page.goto('/tests/fixtures/workbench.html');await page.locator('.assistant-journal summary').click();
 await page.getByLabel('你想怎样调整？').fill('组件测试');await page.getByRole('button',{name:'看看修改建议',exact:true}).click();
}
test('unconfigured assistant cannot request a model; comparison remains available',async({page})=>{
 await page.goto('/tests/fixtures/workbench.html');await page.locator('.assistant-journal summary').click();
 await expect(page.getByRole('button',{name:'看看修改建议',exact:true})).toHaveCount(0);
 await expect(page.getByRole('link',{name:'前往行程编辑'})).toBeVisible();
 await page.getByRole('button',{name:'计算当前日期对比',exact:true}).click();await expect(page.getByRole('table')).toBeVisible();
});
test('explicit component test response waits for confirmation',async({page})=>{
 await scriptedPreview(page);const before=await page.getByTestId('formal').innerText();
 await expect(page.getByRole('button',{name:'确认更新行程',exact:true})).toBeVisible();await expect(page.getByTestId('formal')).toHaveText(before);
 await page.getByRole('button',{name:'确认更新行程',exact:true}).click();await expect(page.getByTestId('formal')).not.toHaveText(before);
});
test('stale component preview cannot overwrite subsequent edits',async({page})=>{
 await scriptedPreview(page);const before=await page.getByTestId('formal').innerText();await page.getByTestId('external-edit').click();await page.getByRole('button',{name:'确认更新行程',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('重新生成');await expect(page.getByTestId('formal')).toHaveText(before);
});
test('actual result view cross-day editing, map data and undo',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',route=>route.request().url().includes('/assistant/status')?route.continue():route.fulfill({status:503,json:{error:'OFFLINE_BROWSER_FIXTURE'}}));
 await page.route('https://**/*',r=>r.abort());
 await page.goto('/tests/fixtures/workbench.html?full');
 await expect(page.locator('.trip-result')).toBeVisible();
 await expect(page.locator('.cover-frame img.local-cover')).toBeVisible();
 const timeline=await page.locator('.journey-timeline').innerText();
 await page.locator('.trip-days button').nth(1).click();
 await page.locator('.trip-days button').first().click();
 await expect.poll(()=>page.locator('.journey-timeline').innerText()).toBe(timeline);
 await page.getByText('导出当前行程',{exact:true}).click();
 for(const [label,extension,contents] of [
  ['日历 (.ics)','.ics','BEGIN:VEVENT'],
  ['地图停靠点 (.gpx)','.gpx','<rtept'],
  ['文字行程 (.md)','.md','甲博物馆'],
 ]){
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:label,exact:true}).click()]);
  expect(download.suggestedFilename()).toMatch(new RegExp(extension.replace('.','[.]')+'$'));
  const data=await download.createReadStream();
  const chunks=[];for await(const chunk of data)chunks.push(chunk);
  expect(Buffer.concat(chunks).toString('utf8')).toContain(contents);
 }
 await expect.poll(()=>page.locator('.journey-timeline').innerText()).toBe(timeline);
 const card=page.locator('.trip-event').filter({hasText:'甲博物馆'});
 await card.getByRole('combobox',{name:'移至日期',exact:true}).selectOption('1');
 await expect(page.locator('.trip-event').filter({hasText:'甲博物馆'})).toHaveCount(0);
 await page.locator('.trip-days button').nth(1).click();
 await expect(page.locator('.trip-event').filter({hasText:'甲博物馆'})).toBeVisible();
 const drag=page.locator('.trip-event').filter({hasText:'甲博物馆'}).getByRole('button',{name:'⠿ 拖动排序',exact:true});
 await drag.scrollIntoViewIfNeeded();
 const box=await drag.boundingBox();
 await page.mouse.move(box.x+20,box.y+20);await page.mouse.down();
 await page.mouse.move(box.x+35,box.y+20,{steps:5});
 const target=page.locator('.trip-event').filter({hasText:'乙博物馆'});
 await target.scrollIntoViewIfNeeded();const drop=await target.boundingBox();
 await page.mouse.move(drop.x+30,Math.max(30,drop.y+30),{steps:8});await page.mouse.up();
 await expect(page.locator('.trip-event:not(.support-event)').first()).toContainText('甲博物馆');
 await page.locator('.trip-event').filter({hasText:'甲博物馆'}).getByRole('button',{name:/锁定/}).click();
 await expect(page.locator('.trip-event').filter({hasText:'甲博物馆'}).getByRole('combobox',{name:'移至日期',exact:true})).toBeDisabled();
 await expect(page.locator('.global-pin[aria-label="1. 甲博物馆"]')).toHaveCount(1);
 await page.getByRole('button',{name:/↶/}).click();
 await expect(page.locator('.trip-event').filter({hasText:'甲博物馆'}).getByRole('combobox',{name:'移至日期',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:/↶/}).click();
 await expect(page.locator('.trip-event:not(.support-event)').first()).toContainText('乙博物馆');
 await expect(page.locator('.global-pin[aria-label="1. 乙博物馆"]')).toHaveCount(1);
 await page.locator('.trip-event').filter({hasText:'甲博物馆'}).getByRole('button',{name:'删除',exact:true}).click();
 await expect(page.locator('.trip-event').filter({hasText:'甲博物馆'})).toHaveCount(0);
 await expect(page.locator('.global-pin')).toHaveCount(1);
 await page.screenshot({path:'test-results/workbench-result.png',fullPage:true});
 expect(errors).toEqual([]);
});
test('original homepage loads without runtime errors',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');
 await expect(page.locator('#app')).toContainText('Pathly');
 await page.screenshot({path:'test-results/pathly-home.png',fullPage:true});
 expect(errors).toEqual([]);
});
