import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Standalone Node callers can load an FTM-owned local file. Existing process
// values remain authoritative, matching Next.js environment precedence.
const ftmEnvPath = path.resolve(__dirname, '../../../../.env.local');
if (fs.existsSync(ftmEnvPath)) process.loadEnvFile(ftmEnvPath);

let supabase = null;
let serviceSupabase = null;
let parcelsSupabase = null;
let hrSupabase = null;
let authSupabase = null;

function cleanEnv(value) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const quote = trimmed[0];
  if ((quote === '"' || quote === "'") && trimmed.at(-1) === quote) {
    return trimmed.slice(1, -1).trim() || undefined;
  }
  return trimmed;
}

function createProjectClients(prefix, label) {
  const urlName = `${prefix}_SUPABASE_URL`;
  const secretName = `${prefix}_SUPABASE_SERVICE_ROLE_KEY`;
  const publishableName = `${prefix}_SUPABASE_ANON_KEY`;
  const url = cleanEnv(process.env[urlName]);
  const secretKey = cleanEnv(process.env[secretName]);
  const publishableKey = cleanEnv(process.env[publishableName]);

  if (!url && !secretKey && !publishableKey) return null;
  if (!url) throw new Error(`${urlName} is required when ${label} API keys are configured.`);
  if (!secretKey && !publishableKey) throw new Error(`${secretName} or ${publishableName} must be configured.`);
  if (secretKey && !secretKey.startsWith('sb_secret_')) {
    throw new Error(`${secretName} must use a Supabase secret key.`);
  }
  if (publishableKey && !publishableKey.startsWith('sb_publishable_')) {
    throw new Error(`${publishableName} must use a Supabase publishable key.`);
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error(`${urlName} must be a valid Supabase project URL.`);
  }
  const isLocalHttp = parsedUrl.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsedUrl.hostname);
  if (parsedUrl.protocol !== 'https:' && !isLocalHttp) {
    throw new Error(`${urlName} must use HTTPS except for localhost development.`);
  }

  const options = () => ({
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const service = secretKey ? createClient(url, secretKey, options()) : null;
  const publishable = publishableKey ? createClient(url, publishableKey, options()) : null;
  return {
    service,
    publishable,
    client: service || publishable,
  };
}

function createOptionalProjectClients(prefix, label) {
  try {
    return createProjectClients(prefix, label);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid project configuration.';
    console.error(`${label} Supabase client configuration failed: ${message}`);
    return null;
  }
}

const hasServiceRoleKey = () => Boolean(serviceSupabase);

const initSupabase = () => {
  const main = createProjectClients('FTM', 'Main FTM');
  serviceSupabase = main?.service || null;
  supabase = main?.client || null;
  authSupabase = supabase;

  parcelsSupabase = createOptionalProjectClients('FTM_PARCELS', 'FTM Parcels')?.client || null;
  hrSupabase = createOptionalProjectClients('FTM_HR', 'FTM HR')?.client || null;

  if (!supabase) console.warn('Main FTM Supabase is not configured.');
  if (!parcelsSupabase) console.warn('FTM Parcels Supabase is not configured; parcel integrations are unavailable.');
  if (!hrSupabase) console.warn('FTM HR Supabase is not configured; HR bridge integrations are unavailable.');

  return supabase;
};

const getSupabase = () => supabase;
const getServiceSupabase = () => (hasServiceRoleKey() ? serviceSupabase : null);
const getHrSupabase = () => hrSupabase;
const getAuthSupabase = () => authSupabase;
const getParcelsSupabase = () => parcelsSupabase;

export { initSupabase, getSupabase, getServiceSupabase, getHrSupabase, getAuthSupabase, getParcelsSupabase };
