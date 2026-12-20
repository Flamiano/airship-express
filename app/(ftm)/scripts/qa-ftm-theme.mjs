import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {parseEnv} from 'node:util';
import {createClient} from '@supabase/supabase-js';
import puppeteer from 'puppeteer';
const option=(key)=>process.argv.find(arg=>arg.startsWith('--'+key+'='))?.slice(key.length+3);
const focused=process.argv.includes('--focused')||process.env.FTM_REVIEW_FOCUSED==='1';
const report=option('report')||(focused?'focused-results':'results');
const credentials=JSON.parse(fs.readFileSync(0,'utf8'));
const env={...parseEnv(fs.readFileSync('.env.local','utf8')),...parseEnv(fs.readFileSync('app/(ftm)/.env','utf8'))};
const auth=createClient(env.FTM_SUPABASE_URL,env.FTM_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
const signed=await auth.auth.signInWithPassword(credentials);assert.ifError(signed.error);
const session=signed.data.session;
const profile=await auth.from('users').select('role').eq('id',session.user.id).single();assert.ifError(profile.error);
const role=profile.data.role.trim();
const output=path.resolve('app/(ftm)/docs/theme-review');fs.mkdirSync(output,{recursive:true});
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,acceptInsecureCerts:true,args:['--no-sandbox','--ignore-certificate-errors','--host-resolver-rules=MAP ftm.localhost 127.0.0.1']});
const page=await browser.newPage();const results=[],errors=[];let route='';
const watch=(target,currentRoute)=>target.on('pageerror',error=>errors.push({route:currentRoute||route,error:error.message}));watch(page);
// This visual harness supplies an authenticated review session and simulates the
// completed client verification step. It does not exercise OTP/passkey security.
const prepare=(target)=>target.evaluateOnNewDocument(({session,role,url})=>{
 localStorage.setItem('airship-express-auth-'+url,JSON.stringify(session));
 for(const key of ['role','appRole','userRole'])localStorage.setItem(key,role);
 localStorage.setItem('email',session.user.email||'');localStorage.setItem('displayName',session.user.user_metadata.full_name||'FTM Reviewer');
 sessionStorage.setItem('ftm-passkey-verified-user',session.user.id);
}, {session,role,url:env.FTM_SUPABASE_URL});
await prepare(page);
const base='https://ftm.localhost:3000';
const routes=(option('routes')||process.env.FTM_REVIEW_ROUTES||'/dashboard,/vrds/dashboard,/vrds/missions,/vrds/supply-operations,/vrds/parcels,/vrds/route-planning,/fvm,/fvm/inventory,/fvm/analytics,/fvm/maintenance,/fvm/supplies,/driver/overview,/driver/performance,/driver/safety,/driver/leaderboard,/fuel,/fuel/consumption,/fuel/efficiency,/fuel/refueling-log,/fuel/receipts,/fuel/photo-log,/fuel/proof-pickup,/fuel/destination-gallery,/fuel/parcel-history,/cost,/alerts,/supply-operations,/vrds/incoming-requests,/vrds/history,/history,/account/profile,/account/settings,/users,/unauthorized,/ftmAuth').split(',');
const screenshot=async(name,target=page)=>target.screenshot({path:path.join(output,name+'.png')});
const measure=(target=page)=>target.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,background:getComputedStyle(document.querySelector('.ftm-portal-theme')).backgroundColor,heading:document.querySelector('h1')?.textContent||document.querySelector('h2')?.textContent||'',main:!!document.querySelector('main'),navbar:!!document.querySelector('.ftm-topbar'),leaflet:!!document.querySelector('.leaflet-container')}));
try{
 const pending=[...routes];
 const inspect=async(currentRoute)=>{
  const target=await browser.newPage();watch(target,currentRoute);await prepare(target);
  try{
   await target.setViewport({width:1440,height:1000});
   const response=await target.goto(base+currentRoute,{waitUntil:'domcontentloaded',timeout:180000});
   await target.waitForSelector('.ftm-portal-theme',{timeout:60000});
   await target.waitForNetworkIdle({idleTime:600,timeout:12000}).catch(()=>{});
   const slug=currentRoute.replaceAll('/','-').slice(1)||'home';
   const desktop=await measure(target);await screenshot(slug+'-desktop',target);
   await target.setViewport({width:390,height:844});await target.evaluate(()=>window.scrollTo(0,0));
   const mobile=await measure(target);await screenshot(slug+'-mobile',target);
   const row={route:currentRoute,status:response.status(),path:new URL(target.url()).pathname,desktop,mobile,pass:response.status()<400&&desktop.scroll<=desktop.width&&mobile.scroll<=mobile.width};results.push(row);
   console.log(JSON.stringify({route:currentRoute,status:row.status,path:row.path,desktopOverflow:desktop.scroll-desktop.width,mobileOverflow:mobile.scroll-mobile.width,heading:desktop.heading,pass:row.pass}));
  }catch(error){errors.push({route:currentRoute,error:error.message});console.log(JSON.stringify({route:currentRoute,error:error.message,url:target.url()}));await screenshot(currentRoute.replaceAll('/','-').slice(1)+'-failure',target).catch(()=>{});}
  finally{await Promise.race([target.close().catch(()=>{}),new Promise(resolve=>setTimeout(resolve,5000).unref())]);fs.writeFileSync(path.join(output,report+'.json'),JSON.stringify({at:new Date().toISOString(),role,results,errors},null,2));}
 };
 const worker=async()=>{while(pending.length)await inspect(pending.shift());};
 await Promise.all(Array.from({length:Math.min(Number(option('workers')||1),routes.length)},()=>worker()));
 if(process.argv.includes('--dialog-only')){
  route='/vrds/missions?tab=assignment';await page.setViewport({width:1440,height:1000});await page.goto(base+route,{waitUntil:'networkidle2',timeout:180000});
  await page.waitForSelector('button[aria-label^="View details for"]',{timeout:60000});await page.click('button[aria-label^="View details for"]');
  await page.waitForSelector('.ftm-modal-solid');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.ftm-modal-solid')).backgroundColor),'rgb(240, 243, 248)');
  await screenshot('booking-dialog-light');await page.setViewport({width:390,height:844});await screenshot('booking-dialog-mobile');
  assert((await measure()).scroll<=390,'Booking dialog overflows mobile');console.log('Booking dialog uses the shared theme and fits mobile.');
 }
 if(focused){
 // Shared navigation interactions are read-only.
 route='/dashboard';await page.setViewport({width:1440,height:1000});await page.goto(base+route,{waitUntil:'networkidle2',timeout:300000});
 const collapse=await page.$('button[aria-label="Collapse sidebar"]');if(collapse){await collapse.click();await page.waitForSelector('.ftm-sidebar[data-collapsed="true"]');await screenshot('sidebar-collapsed');await page.click('button[aria-label="Expand sidebar"]');}
 await page.setViewport({width:390,height:844});await page.click('button[aria-label="Open menu"]');await page.waitForSelector('[role="dialog"][aria-label="Menu"]');await screenshot('mobile-menu');await page.click('.ftm-mobile-sidebar button[aria-label="Close menu"]');await page.waitForSelector('[role="dialog"][aria-label="Menu"]',{hidden:true});
 if(focused){
  await page.setViewport({width:1440,height:1000});
  await page.click('button[aria-label="Toggle dark mode"]');
  await page.waitForFunction(()=>document.documentElement.classList.contains('dark'));
  await screenshot('dashboard-dark');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.ftm-portal-theme')).backgroundColor),'rgb(15, 17, 26)');
  const mapTab=await page.evaluateHandle(()=>Array.from(document.querySelectorAll('button')).find(b=>b.innerText==='Live Map'&&b.getBoundingClientRect().width>0));await mapTab.asElement().click();
  await page.waitForSelector('#ftm-live-map .leaflet-container',{timeout:60000});
  await screenshot('dashboard-map-dark');
  const map=await page.$('#ftm-live-map .leaflet-container');const mapBounds=await map.boundingBox();assert(mapBounds.height>250);assert(mapBounds.y+mapBounds.height<=1002,'Dashboard map exceeds focused viewport');
  await page.click('button[aria-label="Toggle dark mode"]');await screenshot('dashboard-map-light');
  for(const width of [320,768,1024,1440]){await page.setViewport({width,height:1000});const size=await measure();assert(size.scroll<=size.width,'Dashboard overflow at '+width);}
  await page.setViewport({width:1440,height:1000});
  route='/vrds/missions?tab=assignment';await page.goto(base+route,{waitUntil:'networkidle2',timeout:300000});
  const details=await page.$('button[aria-label^="View details for"]');
  if(details){await details.click();await page.waitForSelector('button[aria-label="Close details modal"]');await screenshot('booking-dialog-light');await page.setViewport({width:390,height:844});await screenshot('booking-dialog-mobile');const size=await measure();assert(size.scroll<=size.width,'Booking dialog overflows mobile');await page.click('button[aria-label="Close details modal"]');}
  await page.setViewport({width:1440,height:1000});
  for(route of ['/fvm/inventory','/fuel','/vrds/route-planning']){
   await page.goto(base+route,{waitUntil:'networkidle2',timeout:300000});await page.click('button[aria-label="Toggle dark mode"]');await page.waitForFunction(()=>document.documentElement.classList.contains('dark'));await screenshot(route.replaceAll('/','-').slice(1)+'-dark');await page.click('button[aria-label="Toggle dark mode"]');
  }
 }
 console.log(JSON.stringify({navigation:'collapse, mobile menu, and requested focused checks passed',errors}));
 }
}catch(error){console.log(JSON.stringify({failedRoute:route,error:error.message}));errors.push({route,error:error.message});await screenshot('failure').catch(()=>{});}
finally{fs.writeFileSync(path.join(output,report+'.json'),JSON.stringify({at:new Date().toISOString(),role,results,errors},null,2));await Promise.race([browser.close().catch(error=>console.log(JSON.stringify({browserCleanup:error.code||error.name}))),new Promise(resolve=>setTimeout(()=>{browser.process()?.kill();resolve();},15000).unref())]);await auth.auth.stopAutoRefresh();await Promise.race([auth.auth.signOut({scope:'local'}),new Promise(resolve=>setTimeout(resolve,10000).unref())]);}
if(errors.length||results.some(row=>!row.pass))process.exitCode=1;
