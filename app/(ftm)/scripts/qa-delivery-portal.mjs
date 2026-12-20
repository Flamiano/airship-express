import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import assert from 'node:assert/strict';
import { parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import puppeteer from 'puppeteer';
const env = {...parseEnv(fs.readFileSync('.env.local','utf8')), ...parseEnv(fs.readFileSync('app/(ftm)/.env','utf8'))};
const credentials = JSON.parse(fs.readFileSync(0,'utf8'));
const db = createClient(env.FTM_SUPABASE_URL,env.FTM_SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
const auth = createClient(env.FTM_SUPABASE_URL,env.FTM_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
const createdUsers=[], createdRequests=[], createdAttachments=[], events=[];
const stamp=crypto.randomUUID().slice(0,8);
const password=crypto.randomBytes(24).toString('base64url')+'Aa1!';
const reportDir=path.resolve('app/(ftm)/docs/portal-qa');fs.mkdirSync(reportDir,{recursive:true});
const record=(name,detail={})=>{events.push({name,...detail});console.log(name,JSON.stringify(detail));};
const base='https://ftm.localhost:3000';
function api(route,{method='GET',body,token,cookie,upload=false}={}) {return new Promise((resolve,reject)=>{const boundary='portal-qa-'+stamp;const bytes=upload?`--${boundary}\r\nContent-Disposition: form-data; name="payload"\r\n\r\n${JSON.stringify(body)}\r\n--${boundary}\r\nContent-Disposition: form-data; name="supporting_documents"; filename="qa-delivery.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\n% FTM QA attachment\n%%EOF\r\n--${boundary}--\r\n`:body?JSON.stringify(body):undefined;const req=https.request('https://127.0.0.1:3000'+route,{method,rejectUnauthorized:false,headers:{Host:'ftm.localhost:3000',...(bytes?{'Content-Type':upload?`multipart/form-data; boundary=${boundary}`:'application/json','Content-Length':Buffer.byteLength(bytes)}:{}),...(token?{Authorization:'Bearer '+token}:{}),...(cookie?{Cookie:cookie}:{})}},r=>{let data='';r.on('data',c=>data+=c);r.on('end',()=>{let json;try{json=JSON.parse(data)}catch{json={error:data.slice(0,250)}}resolve({status:r.statusCode,body:json,cookies:r.headers['set-cookie']||[]})})});req.setTimeout(120000,()=>req.destroy(new Error('Local request timed out: '+route)));req.on('error',reject);req.end(bytes)})}
let browser;
try {
 const signed=await auth.auth.signInWithPassword(credentials);assert.ifError(signed.error);const adminToken=signed.data.session.access_token;
 for(const name of ['Supply Chain','Warehousing','Operations','Administration','Finance','Human Resources','Fleet & Transportation']) {const current=await db.from('ftm_departments').select('id').eq('name',name).maybeSingle();assert.ifError(current.error);if(!current.data){const inserted=await db.from('ftm_departments').insert({name,code:({'Supply Chain':'SC','Warehousing':'WH','Operations':'OPS','Administration':'ADM','Finance':'FIN','Human Resources':'HR','Fleet & Transportation':'FTM'})[name],is_active:true});assert.ifError(inserted.error)}}
 const departments=await db.from('ftm_departments').select('id,name').in('name',['Operations','Administration']);assert.ifError(departments.error);
 const accounts=[];
 for(const department of departments.data){const email=`ftm-portal-qa-${stamp}-${accounts.length}@example.com`;const r=await db.auth.admin.createUser({email,password,email_confirm:true,app_metadata:{can_access_delivery_portal:true}});assert.ifError(r.error);createdUsers.push(r.data.user.id);const profile=await db.from('users').upsert({id:r.data.user.id,email,full_name:`Portal QA ${department.name}`,phone:'09171234567',role:'department_requester',department_id:department.id,is_active:true});assert.ifError(profile.error);accounts.push({email,password,department,userId:r.data.user.id})}
 record('Provisioned two isolated department accounts');
 browser=await puppeteer.launch({executablePath:process.env.FTM_QA_CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true,acceptInsecureCerts:true,args:['--no-sandbox','--ignore-certificate-errors','--host-resolver-rules=MAP ftm.localhost 127.0.0.1']});
 const sessions=[];
 for(const account of accounts){const context=await browser.createBrowserContext();const page=await context.newPage();page.on('pageerror',e=>record('Browser error',{error:e.message}));page.on('response',async r=>{if(r.url().includes('/api/delivery-portal/auth')&&r.status()>=400){const b=await r.json().catch(()=>({}));record('Auth response',{status:r.status(),error:b.error})}});await page.setViewport({width:1440,height:1000});await page.goto(base+'/ftm/request-login',{waitUntil:'networkidle2',timeout:120000});await page.screenshot({path:path.join(reportDir,`login-${sessions.length}.png`),fullPage:true});await page.waitForSelector('input[type="email"]',{timeout:60000});await page.screenshot({path:path.join(reportDir,`login-${sessions.length}.png`),fullPage:true});record('Login form ready',{department:account.department.name});await page.type('input[type="email"]',account.email);await page.type('input[type="password"]',account.password);await Promise.all([page.waitForFunction(()=>location.pathname.includes('/request-portal'),{timeout:90000}),page.click('button[type="submit"]')]);await page.waitForFunction(()=>document.body.innerText.includes('My Delivery Requests')||document.body.innerText.includes('New Delivery Request'),{timeout:90000});const cookies=await context.cookies();const cookie=cookies.map(c=>`${c.name}=${c.value}`).join('; ');assert(cookies.find(c=>c.name==='ftm_portal_access_token')?.httpOnly);sessions.push({account,page,context,cookie});record('Department browser sign-in passed',{department:account.department.name});}
 const future=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
 const payload=(i)=>({idempotency_key:`qa-${stamp}-${i}`,request_type:'company_supplies',requester_name:`QA ${i}`,requester_contact_number:'09171234567',request_priority:'High',requested_delivery_date:future,preferred_delivery_time:'Morning (8:00 AM - 12:00 PM)',purpose_of_transportation:`FTM portal verification ${stamp}`,pickup_location_name:'QA Pickup',pickup_complete_address:'Manila, Philippines',pickup_contact_person:'QA Sender',pickup_contact_number:'09171234567',delivery_destinations:[{name:'QA Destination',address:'Pasig, Philippines',recipient_name:'QA Receiver',recipient_contact_number:'09171234568'}],items:[{item_name:`QA sealed box ${stamp}`,quantity:2,unit_of_measurement:'boxes',total_weight_kg:5}],total_items_packages:2});
 for(let i=0;i<sessions.length;i++){
   const s=sessions[i];
   if(i===0){
     await s.page.evaluate(()=>Array.from(document.querySelectorAll('button')).find(b=>b.innerText.includes('New Delivery Request'))?.click());
     await s.page.waitForSelector('form');
     const fill=async(label,value)=>{const id=await s.page.evaluate(label=>Array.from(document.querySelectorAll('label')).find(l=>l.innerText.includes(label))?.htmlFor,label);assert(id,`Label missing: ${label}`);const el=await s.page.$(`[id="${id}"]`);await el.click({clickCount:3});await el.type(value);};
     for(const [label,value] of [['Pickup Location / Warehouse','QA Pickup'],['Complete Pickup Address','Manila, Philippines'],['Pickup Contact Person','QA Sender'],['Pickup Contact Number','09171234567']])await fill(label,value);
     await s.page.waitForSelector('select[aria-label="Supply for item 1"]');
     await s.page.waitForFunction(()=>Array.from(document.querySelector('select[aria-label="Supply for item 1"]').options).some(option=>option.value&&option.value!=='__custom__'),{timeout:60000});
     const firstSupply=await s.page.$eval('select[aria-label="Supply for item 1"]',select=>Array.from(select.options).find(option=>option.value&&option.value!=='__custom__').value);
     await s.page.select('select[aria-label="Supply for item 1"]',firstSupply);
     for(const [placeholder,value] of [['Destination branch / office name *','QA Destination'],['Complete delivery street address *','Pasig, Philippines'],['Recipient name *','QA Receiver'],['Recipient contact *','09171234568']]){const el=await s.page.$(`input[placeholder="${placeholder}"]`);assert(el,placeholder);await el.type(value);}
     await s.page.screenshot({path:path.join(reportDir,'delivery-form.png'),fullPage:true});
     const submitted=s.page.waitForResponse(r=>r.url().includes('/api/delivery-portal/requests')&&r.request().method()==='POST',{timeout:120000});await s.page.click('button[type="submit"]');const r=await submitted;const body=await r.json();assert.equal(r.status(),201,JSON.stringify(body));s.request=body.request;
   }else{
     const r=await api('/api/delivery-portal/requests',{method:'POST',cookie:s.cookie,body:payload(i),upload:true});assert.equal(r.status,201,JSON.stringify(r.body));s.request=r.body.request;
     const replay=await api('/api/delivery-portal/requests',{method:'POST',cookie:s.cookie,body:payload(i)});assert.equal(replay.body.request.id,s.request.id);
   }
   createdRequests.push(s.request.id);createdAttachments.push(...(s.request.attachments||[]).map(a=>a.storage_path));record('Submission persisted',{department:s.account.department.name,reference:s.request.id,through:i===0?'browser form':'API with idempotent retry'});
 }

 const [first,second]=sessions;
 const details=await api('/api/delivery-portal/requests/'+second.request.id,{cookie:second.cookie});assert.equal(details.status,200);assert.equal(details.body.request.attachments.length,1);const attachment=details.body.request.attachments[0];assert(attachment.signed_url);const signedFile=await fetch(attachment.signed_url);assert.equal(signedFile.status,200);const publicFile=await fetch(env.FTM_SUPABASE_URL+'/storage/v1/object/public/transportation-request-attachments/'+attachment.storage_path);assert.notEqual(publicFile.status,200);record('Private attachment upload and authorized signed download passed');
 const deny=await api('/api/delivery-portal/requests/'+first.request.id,{cookie:second.cookie});assert.equal(deny.status,403);const denyPatch=await api('/api/delivery-portal/requests/'+first.request.id,{method:'PATCH',cookie:second.cookie,body:{action:'cancel',reason:'Forbidden cross-department test'}});assert.equal(denyPatch.status,403);record('Cross-department reads and writes denied');
 const token=(await second.context.cookies()).find(c=>c.name==='ftm_portal_access_token').value;const restricted=createClient(env.FTM_SUPABASE_URL,env.FTM_SUPABASE_ANON_KEY,{global:{headers:{Authorization:'Bearer '+token}},auth:{persistSession:false}});const direct=await restricted.from('bookings').select('id').eq('id',first.request.id);if(direct.data?.length){record('BLOCKED: database isolation migration required');process.exitCode=1;}else record('Direct database isolation passed');
 const selfEdit=await restricted.from('users').update({department_id:first.account.department.id}).eq('id',second.account.userId).select('department_id');
 assert(!selfEdit.data?.length,'Requester changed department through direct database access');
 record('Requester department changes blocked at database');
 const firstToken=(await first.context.cookies()).find(c=>c.name==='ftm_portal_access_token').value;
 const otherStorage=createClient(env.FTM_SUPABASE_URL,env.FTM_SUPABASE_ANON_KEY,{global:{headers:{Authorization:'Bearer '+firstToken}},auth:{persistSession:false}});
 const deniedFile=await otherStorage.storage.from('transportation-request-attachments').download(attachment.storage_path);
 assert(deniedFile.error,'Another department downloaded a private attachment directly');
 record('Cross-department direct attachment access denied');
 const forged=await fetch(env.FTM_SUPABASE_URL+'/auth/v1/user',{method:'PUT',headers:{apikey:env.FTM_SUPABASE_ANON_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({data:{role:'admin',department_id:first.account.department.id}})});assert([200,400,403].includes(forged.status),'Unexpected metadata update response: '+forged.status);
 const staffDenied=await api('/api/transportation-requests?source=DEPARTMENT_PORTAL',{token});assert.equal(staffDenied.status,403);
 record('Editable role metadata cannot grant management API access');

 const management=await api('/api/transportation-requests?source=DEPARTMENT_PORTAL',{token:adminToken});assert.equal(management.status,200,JSON.stringify(management.body));assert(management.body.requests.some(r=>r.id===first.request.id));record('Both submissions available in FTM Incoming Delivery Requests');
 const clarification=await api('/api/transportation-requests/'+first.request.id,{method:'PATCH',token:adminToken,body:{action:'request_clarification',message:'Please confirm the pickup contact.'}});assert.equal(clarification.status,200,JSON.stringify(clarification.body));
 const reply=await api('/api/delivery-portal/requests/'+first.request.id,{method:'PATCH',cookie:first.cookie,body:{action:'respond_clarification',response:'The pickup contact and address are confirmed.'}});assert.equal(reply.status,200,JSON.stringify(reply.body));assert.equal(reply.body.request.status,'pending_review');
 const approved=await api('/api/transportation-requests/'+first.request.id,{method:'PATCH',token:adminToken,body:{action:'approve',remarks:'QA approved for scheduling, no dispatch.'}});assert.equal(approved.status,200,JSON.stringify(approved.body));assert.equal(approved.body.request.status,'approved');assert.equal(approved.body.request.assigned_vehicle_id,null);assert.equal(approved.body.request.assigned_driver_id,null);record('Clarification, requester response and approval passed without assignment');
 const rejected=await api('/api/transportation-requests/'+second.request.id,{method:'PATCH',token:adminToken,body:{action:'reject',remarks:'QA rejection reason retained for requester.'}});assert.equal(rejected.status,200,JSON.stringify(rejected.body));assert.equal(rejected.body.request.status,'rejected');
 for(const s of sessions){await s.page.waitForFunction((ref,status)=>Array.from(document.querySelectorAll('tr')).some(row=>row.innerText.includes(ref)&&row.innerText.includes(status)),{timeout:60000},s.request.id,s===first?'Approved':'Rejected');await s.page.screenshot({path:path.join(reportDir,`dashboard-${s.account.department.name}.png`),fullPage:true});await s.page.setViewport({width:390,height:844});await s.page.screenshot({path:path.join(reportDir,`mobile-${s.account.department.name}.png`),fullPage:true});const list=await api('/api/delivery-portal/requests?includeLocations=false',{cookie:s.cookie});assert.equal(list.status,200);assert(list.body.requests.some(r=>r.id===s.request.id));assert(!list.body.requests.some(r=>r.requester_user_id&&r.requester_user_id!==s.account.userId&&createdUsers.includes(r.requester_user_id)));}
 record('Requester dashboards receive management updates automatically');
 const renew=await api('/api/delivery-portal/auth',{method:'PATCH',cookie:first.cookie});assert.equal(renew.status,200,JSON.stringify(renew.body));record('HTTP-only session renewal passed');
 const logout=await api('/api/delivery-portal/auth',{method:'DELETE',cookie:second.cookie});assert.equal(logout.status,200);record('Portal sign-out passed');
} catch(error){if(browser)for(const [index,p] of (await browser.pages()).entries()){await p.screenshot({path:path.join(reportDir,`failure-${index}.png`),fullPage:true}).catch(()=>{});console.log('Browser URL',p.url());console.log((await p.evaluate(()=>document.body.innerText).catch(()=>'' )).slice(-1500));}record('FAILED',{error:error.message});process.exitCode=1;} finally {
 if(browser)await browser.close();
 const leftovers=await db.from('bookings').select('id,special_instructions').eq('booking_type','Department Delivery Request').like('special_instructions',`%${stamp}%`);
 for(const row of leftovers.data||[]){try{const request=JSON.parse(row.special_instructions).data;if(createdUsers.includes(request.requester_user_id)){if(!createdRequests.includes(row.id))createdRequests.push(row.id);createdAttachments.push(...(request.attachments||[]).map(a=>a.storage_path));}}catch{}}
 if(createdAttachments.length)await db.storage.from('transportation-request-attachments').remove(createdAttachments);
 for(const id of createdRequests){await db.from('notifications').delete().like('title',`%${id}%`);const r=await db.from('bookings').delete().eq('id',id);if(r.error)record('Cleanup request failed',{id,error:r.error.message});}
 for(const id of createdUsers){await db.from('notifications').delete().eq('user_id',id);await db.from('users').delete().eq('id',id);const r=await db.auth.admin.deleteUser(id);if(r.error)record('Cleanup account failed',{id,error:r.error.message});}
 record('Temporary test requests and accounts cleaned up');fs.writeFileSync(path.join(reportDir,'results.json'),JSON.stringify({at:new Date().toISOString(),events},null,2));
}
