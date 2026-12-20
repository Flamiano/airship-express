import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { X509Certificate } from 'node:crypto';
const ftmRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const config={...parseEnv(fs.readFileSync(path.join(ftmRoot,'../../.env.local'),'utf8')),...parseEnv(fs.readFileSync(path.join(ftmRoot,'.env'),'utf8')),...process.env};
let connection;
try { connection=new URL(config.FTM_DATABASE_URL); } catch { throw new Error('Set FTM_DATABASE_URL to the FTM PostgreSQL connection string.'); }
if(!['postgres:','postgresql:'].includes(connection.protocol)||!connection.username||!connection.password)throw new Error('FTM_DATABASE_URL must contain PostgreSQL credentials, not the Supabase HTTPS API URL.');
const projectRef=new URL(config.FTM_SUPABASE_URL).hostname.split('.')[0];
if(!['localhost','127.0.0.1',`db.${projectRef}.supabase.co`].includes(connection.hostname)&&!decodeURIComponent(connection.username).endsWith('.'+projectRef))throw new Error('The PostgreSQL connection must belong to the configured FTM Supabase project.');
let ssl;
if(!['localhost','127.0.0.1'].includes(connection.hostname)){
 const caPath=path.join(ftmRoot,'supabase/certs/prod-ca-2021.crt');
 if(!fs.existsSync(caPath)){
  const response=await fetch('https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt');
  if(!response.ok)throw new Error('Unable to download the published Supabase database CA certificate.');
  const pem=await response.text(),certificate=new X509Certificate(pem);
  if(!certificate.ca)throw new Error('The Supabase CA download is not a CA certificate.');
  fs.mkdirSync(path.dirname(caPath),{recursive:true});fs.writeFileSync(caPath,pem);
 }
 ssl={rejectUnauthorized:true,ca:fs.readFileSync(caPath,'utf8')};
 // pg connection-string SSL parameters otherwise replace the explicit CA options.
 for(const name of ['sslmode','sslrootcert','sslcert','sslkey'])connection.searchParams.delete(name);
}
const client=new pg.Client({connectionString:connection.toString(),ssl,connectionTimeoutMillis:15000});
try {
 await client.connect();
 await client.query("select pg_advisory_lock(hashtext('ftm_delivery_portal_migrations'))");
 for(const file of ['20261214_delivery_request_portal.sql','20261215_department_portal_isolation.sql']){
  await client.query(fs.readFileSync(path.join(ftmRoot,'supabase/migrations',file),'utf8'));
  console.log('Applied',file);
 }
 const policies=await client.query("select tablename,policyname from pg_policies where schemaname='public' and policyname like 'ftm_%' and (policyname like '%department_requests%' or policyname like '%portal_protect%') order by policyname");
 console.log('Verified portal policies:',policies.rows.map(r=>r.policyname).join(', '));
} catch(error){await client.query('ROLLBACK').catch(()=>{});console.error(error.message);process.exitCode=1;} finally {await client.end();}
