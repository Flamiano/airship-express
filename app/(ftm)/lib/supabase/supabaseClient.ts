import { getCachedSupabaseClient } from "./supabaseClientFactory";

function requiredPublicEnv(name: string, value: string | undefined) {
  const cleaned = value?.trim().replace(/^(['"])(.*)\1$/, "$2").trim();
  if (!cleaned) throw new Error(`${name} is required to initialize the FTM browser client.`);
  return cleaned;
}

export const supabaseUrl = requiredPublicEnv(
  "NEXT_PUBLIC_FTM_SUPABASE_URL",
  process.env.NEXT_PUBLIC_FTM_SUPABASE_URL,
);

const supabasePublishableKey = requiredPublicEnv(
  "NEXT_PUBLIC_FTM_SUPABASE_ANON_KEY",
  process.env.NEXT_PUBLIC_FTM_SUPABASE_ANON_KEY,
);

if (!supabasePublishableKey.startsWith("sb_publishable_")) {
  throw new Error("NEXT_PUBLIC_FTM_SUPABASE_ANON_KEY must be a Supabase publishable key.");
}

export const supabase = getCachedSupabaseClient(supabaseUrl, supabasePublishableKey);
