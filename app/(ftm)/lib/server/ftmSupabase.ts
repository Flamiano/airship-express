import "server-only";
import { createClient } from "@supabase/supabase-js";
import { existsSync } from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;

let ftmEnvLoaded = false;

function loadFtmEnv() {
  if (ftmEnvLoaded) return;
  ftmEnvLoaded = true;

  const cwd = process.cwd();
  const ftmRoot = path.basename(cwd) === "(ftm)" ? cwd : path.join(cwd, "app", "(ftm)");
  if (existsSync(path.join(ftmRoot, ".env"))) {
    const existingEnv = { ...process.env };
    // @next/env takes its forceReload argument fourth (the third is a logger).
    // Keep values already provided by the server while adding FTM-only values.
    loadEnvConfig(ftmRoot, process.env.NODE_ENV !== "production", console, true);
    for (const [name, value] of Object.entries(existingEnv)) {
      if (value) process.env[name] = value;
    }
  }
}

function cleanEnv(value?: string) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const quote = trimmed[0];
  if ((quote === '"' || quote === "'") && trimmed.at(-1) === quote) {
    return trimmed.slice(1, -1).trim() || undefined;
  }
  return trimmed;
}

function getRequiredUrl(name: string) {
  loadFtmEnv();
  const value = cleanEnv(process.env[name]);
  if (!value) throw new Error(`${name} is not configured.`);
  try {
    const url = new URL(value);
    const isLocalHttp = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.protocol !== "https:" && !isLocalHttp) {
      throw new Error();
    }
  } catch {
    throw new Error(`${name} must be a valid Supabase project URL.`);
  }
  return value;
}

function getOptionalKey(name: string, prefix: "sb_publishable_" | "sb_secret_") {
  loadFtmEnv();
  const key = cleanEnv(process.env[name]);
  if (!key) return undefined;
  const isLegacyAnonKey = prefix === "sb_publishable_" && (() => {
    const payload = key.split(".")[1];
    if (!payload) return false;
    try {
      const decoded = Buffer.from(payload, "base64url").toString("utf8");
      return JSON.parse(decoded).role === "anon";
    } catch {
      return false;
    }
  })();
  if (!key.startsWith(prefix) && !isLegacyAnonKey) {
    throw new Error(`${name} must use a Supabase ${prefix === "sb_secret_" ? "secret" : "publishable"} key.`);
  }
  return key;
}

export function createFtmAuthClient() {
  const key = getOptionalKey("FTM_SUPABASE_ANON_KEY", "sb_publishable_");
  if (!key) throw new Error("FTM_SUPABASE_ANON_KEY is not configured.");

  return createClient(getRequiredUrl("FTM_SUPABASE_URL"), key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
      experimental: { passkey: true },
    },
  });
}

export function getFtmAuthApiConfig() {
  const anonKey = getOptionalKey("FTM_SUPABASE_ANON_KEY", "sb_publishable_");
  if (!anonKey) throw new Error("FTM_SUPABASE_ANON_KEY is not configured.");
  return { url: getRequiredUrl("FTM_SUPABASE_URL"), anonKey };
}

/** A user-scoped FTM client so inventory operations continue to honor Supabase RLS. */
export function createFtmUserClient(accessToken: string) {
  const key = getOptionalKey("FTM_SUPABASE_ANON_KEY", "sb_publishable_");
  if (!key) throw new Error("FTM_SUPABASE_ANON_KEY is not configured.");
  return createClient(getRequiredUrl("FTM_SUPABASE_URL"), key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/** Connects FTM supply views to the separate Supply Chain project using its public key. */
export function createFtmSupplyChainClient() {
  loadFtmEnv();
  const url = cleanEnv(process.env.FTM_SUPPLYCHAIN_SUPABASE_URL);
  const key = cleanEnv(process.env.FTM_SUPPLYCHAIN_SUPABASE_ANON_KEY);
  if (!url) throw new Error("FTM_SUPPLYCHAIN_SUPABASE_URL is missing from the FTM server environment.");
  if (!key) throw new Error("FTM_SUPPLYCHAIN_SUPABASE_ANON_KEY is missing from the FTM server environment.");
  try {
    const parsed = new URL(url);
    const isLocalHttp = parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname);
    if (parsed.protocol !== "https:" && !isLocalHttp) throw new Error();
  } catch {
    throw new Error("FTM_SUPPLYCHAIN_SUPABASE_URL must be a valid Supabase project URL.");
  }
  const isPublishableKey = key.startsWith("sb_publishable_");
  const isLegacyAnonKey = (() => {
    const payload = key.split(".")[1];
    if (!payload) return false;
    try {
      const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      return claims.role === "anon";
    } catch { return false; }
  })();
  if (!isPublishableKey && !isLegacyAnonKey) throw new Error("FTM_SUPPLYCHAIN_SUPABASE_ANON_KEY must be a Supabase publishable or anon key.");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
}

export function createFtmServiceClient() {
  const key = getOptionalKey("FTM_SUPABASE_SERVICE_ROLE_KEY", "sb_secret_");
  if (!key) return null;

  return createClient(getRequiredUrl("FTM_SUPABASE_URL"), key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
      experimental: { passkey: true },
    },
  });
}

/** Uses the FTM database's own public.parcels table and service credentials. */
export function createFtmOwnedParcelClient() {
  return createFtmServiceClient();
}

export function createFtmParcelClient() {
  const parcelUrl = cleanEnv(process.env.FTM_PARCELS_SUPABASE_URL);
  const secretKey = getOptionalKey("FTM_PARCELS_SUPABASE_SERVICE_ROLE_KEY", "sb_secret_");
  const publishableKey = getOptionalKey("FTM_PARCELS_SUPABASE_ANON_KEY", "sb_publishable_");
  if (!parcelUrl && !secretKey && !publishableKey) return null;
  if (!parcelUrl) throw new Error("FTM_PARCELS_SUPABASE_URL is required when parcel API keys are configured.");
  const key = secretKey || publishableKey;
  if (!key) throw new Error("Configure an FTM_PARCELS_SUPABASE_SERVICE_ROLE_KEY or FTM_PARCELS_SUPABASE_ANON_KEY.");
  return createClient(getRequiredUrl("FTM_PARCELS_SUPABASE_URL"), key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

export function createFtmHrServiceClient() {
  const url = cleanEnv(process.env.FTM_HR_SUPABASE_URL);
  const key = getOptionalKey("FTM_HR_SUPABASE_SERVICE_ROLE_KEY", "sb_secret_");
  getOptionalKey("FTM_HR_SUPABASE_ANON_KEY", "sb_publishable_");
  if (!url && !key) return null;
  if (!url) throw new Error("FTM_HR_SUPABASE_URL is required when the HR secret key is configured.");
  if (!key) return null;
  return createClient(getRequiredUrl("FTM_HR_SUPABASE_URL"), key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}
