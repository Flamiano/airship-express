import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {parseEnv} from 'node:util';
import {createClient} from '@supabase/supabase-js';
import puppeteer from 'puppeteer';
const credentials=JSON.parse(fs.readFileSync(0,'utf8'));
const env={...parseEnv(fs.readFileSync('.env.local','utf8')),...parseEnv(fs.readFileSync('app/(ftm)/.env','utf8'))};
const db=createClient(env.FTM_SUPABASE_URL,env.FTM_SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const sc=createClient(env.FTM_SUPPLYCHAIN_SUPABASE_URL,env.FTM_SUPPLYCHAIN_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const stamp='portal-catalog-qa-'+crypto.randomUUID().slice(0,8);
const output=path.resolve('app/(ftm)/docs/portal-catalog');fs.mkdirSync(output,{recursive:true});
const events=[],requests=new Set(),errors=[];let browser,page,selected=[],beforeStock=[];
const record=(check,details={})=>{events.push({check,...details});console.log(JSON.stringify({check,...details}));};
const clickText=async(text)=>{const handle=await page.evaluateHandle(text=>Array.from(document.querySelectorAll('button')).find(button=>button.innerText.includes(text)&&button.getBoundingClientRect().width>0),text);assert(handle.asElement(),'Missing '+text);await handle.asElement().click();await handle.dispose();};
const fill=async(label,value)=>{const id=await page.evaluate(label=>Array.from(document.querySelectorAll('label')).find(l=>l.innerText.includes(label))?.htmlFor,label);assert(id,'Missing label '+label);const input=await page.$(`[id="${id}"]`);assert(input);await input.click({clickCount:3});await input.type(value);};
try{
 browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,acceptInsecureCerts:true,args:['--no-sandbox','--ignore-certificate-errors','--host-resolver-rules=MAP ftm.localhost 127.0.0.1']});
 page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message));await page.setViewport({width:1440,height:1000});
 const base='https://ftm.localhost:3000';
 await page.goto(base+'/api/delivery-portal/catalog',{waitUntil:'domcontentloaded',timeout:180000});assert.equal(await page.evaluate(()=>JSON.parse(document.body.innerText).error?true:false),true);record('Catalog requires a department session');
 await page.goto(base+'/ftm/request-login',{waitUntil:'networkidle2',timeout:180000});await page.waitForSelector('#ftm-portal-email',{timeout:90000});await page.type('#ftm-portal-email',credentials.email);await page.type('#ftm-portal-password',credentials.password);const loginResponse=page.waitForResponse(response=>response.url().endsWith('/api/delivery-portal/auth')&&response.request().method()==='POST',{timeout:120000});await page.click('button[type="submit"]');const login=await loginResponse;assert.equal(login.status(),200,await login.text());record('Department sign-in passed');await page.goto(base+'/ftm/request-portal',{waitUntil:'domcontentloaded',timeout:300000});await page.waitForSelector('h1',{timeout:120000});
 const catalogResponse=page.waitForResponse(r=>r.url().includes('/api/delivery-portal/catalog')&&r.request().method()==='GET',{timeout:180000});await clickText('New Delivery Request');const response=await catalogResponse;const data=await response.json();assert.equal(response.status(),200,JSON.stringify(data));assert(data.items.length>=2,'Need two real catalog supplies to test selection');selected=data.items.slice(0,2);assert(data.items.every(item=>!('supplier' in item)&&!('purchase_price' in item)));record('Live Supply Chain catalog loaded',{count:data.items.length});
 await page.waitForSelector('select[aria-label="Supply for item 1"]');await page.waitForFunction(()=>document.querySelector('select[aria-label="Supply for item 1"]').options.length>2);
 await page.select('select[aria-label="Supply for item 1"]',selected[0].id);await clickText('Add Supply');await page.select('select[aria-label="Supply for item 2"]',selected[1].id);
 assert.equal(await page.evaluate(id=>Array.from(document.querySelector('select[aria-label="Supply for item 2"]').options).find(option=>option.value===id)?.disabled,selected[0].id),true);
 assert.deepEqual(await page.$$eval('input[id^="portal-field-18-"]',inputs=>inputs.map(input=>({value:input.value,readOnly:input.readOnly}))),selected.map(item=>({value:item.category,readOnly:true})));
 assert.deepEqual(await page.$$eval('select[id^="portal-field-20-"]',inputs=>inputs.map(input=>({value:input.value,disabled:input.disabled}))),selected.map(item=>({value:item.unit,disabled:true})));record('Two supplies selected with canonical categories and units; duplicates disabled');
 await page.type('input[type="search"]',selected[0].item_code||selected[0].item_name);assert.equal(await page.$eval('select[aria-label="Supply for item 2"]',input=>input.value),selected[1].id);await page.$eval('input[type="search"]',input=>input.select());await page.keyboard.press('Backspace');record('Catalog search preserves selected supplies');
 const second=await page.$('select[aria-label="Supply for item 2"]');await second.evaluate(select=>Array.from(select.closest('.space-y-3.rounded-xl').querySelectorAll('button')).find(button=>button.innerText.includes('Remove Item')).click());assert.equal((await page.$$('select[aria-label^="Supply for item"]')).length,1);await clickText('Add Supply');await page.select('select[aria-label="Supply for item 2"]',selected[1].id);record('Supplies can be removed and added again');
 const quantities=await page.$$('input[id^="portal-field-19-"]');for(let index=0;index<quantities.length;index++){await quantities[index].click({clickCount:3});await quantities[index].type(String(index+2));}
 await page.waitForFunction(()=>document.querySelector('aside')?.innerText.includes('5 units'));
 const cargo=await page.$('select[aria-label="Supply for item 1"]');await cargo.evaluate(select=>select.closest('section').scrollIntoView({block:'start'}));await page.screenshot({path:path.join(output,'supplies-desktop.png')});await page.setViewport({width:390,height:844});await page.screenshot({path:path.join(output,'supplies-mobile.png')});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);record('Multiple supply quantities and mobile layout verified');await page.setViewport({width:1440,height:1000});
 const stock=await sc.from('inventory_items').select('id,current_stock').in('id',selected.map(item=>item.id));assert.ifError(stock.error);beforeStock=stock.data;
 for(const [label,value] of [['Pickup Location / Warehouse','QA Catalog Warehouse'],['Complete Pickup Address','Manila, Philippines'],['Pickup Contact Person','QA Sender'],['Pickup Contact Number','09171234567']])await fill(label,value);
 for(const [placeholder,value] of [['Destination branch / office name *','QA Department Office'],['Complete delivery street address *','Pasig, Philippines'],['Recipient name *','QA Receiver'],['Recipient contact *','09171234568']])await page.type(`input[placeholder="${placeholder}"]`,value);
 await page.type('#portal-field-25',stamp);
 const savedResponse=page.waitForResponse(r=>r.url().endsWith('/api/delivery-portal/requests')&&r.request().method()==='POST',{timeout:180000});await page.click('button[type="submit"]');const saved=await savedResponse;const result=await saved.json();if(result.request?.id)requests.add(result.request.id);assert.equal(saved.status(),201,JSON.stringify(result));assert.equal(result.request.status,'pending_review');assert.equal(result.request.items.length,2);
 result.request.items.forEach((item,index)=>{assert.equal(item.sc_item_id,selected[index].id);assert.equal(item.sc_source_type,'inventory_item');assert.equal(item.item_name,selected[index].item_name);assert.equal(item.unit_of_measurement,selected[index].unit);assert.equal(item.quantity,index+2);});assert.equal(result.request.assigned_vehicle_id,null);assert.equal(result.request.assigned_driver_id,null);record('Browser submission persisted both Supply Chain references and quantities for FTM review');
 const after=await sc.from('inventory_items').select('id,current_stock').in('id',selected.map(item=>item.id));assert.ifError(after.error);assert.deepEqual(after.data,beforeStock);record('Supply Chain stock remains unchanged by transportation intake');
 assert.deepEqual(errors,[]);record('No browser runtime errors');
}catch(error){record('FAILED',{error:error.message,browserErrors:errors});if(page)await page.screenshot({path:path.join(output,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{
 const leftovers=await db.from('bookings').select('id').like('special_instructions','%'+stamp+'%');if(leftovers.error){record('Cleanup lookup failed',{error:leftovers.error.message});process.exitCode=1;}for(const row of leftovers.data||[])requests.add(row.id);
 for(const id of requests){const notice=await db.from('notifications').delete().like('title','%'+id+'%');const removed=await db.from('bookings').delete().eq('id',id);if(notice.error||removed.error){record('Cleanup failed',{id,error:notice.error?.message||removed.error?.message});process.exitCode=1;}}
 record('Temporary test requests and notifications cleaned up',{requests:requests.size});
 fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({at:new Date().toISOString(),events,errors},null,2));
 if(browser)await Promise.race([browser.close().catch(()=>{}),new Promise(resolve=>setTimeout(()=>{browser.process()?.kill();resolve();},15000).unref())]);
}
