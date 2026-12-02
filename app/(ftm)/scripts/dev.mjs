import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, "..", "..", "..");
const ftmRoot = path.join(projectRoot, "app", "(ftm)");
const envFile = path.join(ftmRoot, ".env");

if (!existsSync(envFile)) {
  console.error("FTM development requires app/(ftm)/.env.");
  process.exit(1);
}

const inheritedEnv = { ...process.env };
loadEnvConfig(ftmRoot, true);

const childEnv = { ...inheritedEnv };
for (const [name, value] of Object.entries(process.env)) {
  if (
    /^(FTM_|NEXT_PUBLIC_FTM_)/.test(name) ||
    name === "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY"
  ) {
    childEnv[name] = value;
  }
}

for (const name of Object.keys(childEnv)) {
  const parts = name.split("_");
  const isGenericSupabaseVariable =
    parts[0] === "SUPABASE" ||
    (parts[0] === "NEXT" && parts[1] === "PUBLIC" && parts[2] === "SUPABASE");
  const isGenericDatabaseUrl = parts[0] === "DATABASE" && parts[1] === "URL";
  if (isGenericSupabaseVariable || isGenericDatabaseUrl) delete childEnv[name];
}

const hasPublicUrl = Boolean(childEnv.NEXT_PUBLIC_FTM_SUPABASE_URL);
const hasPublicPublishableKey = childEnv.NEXT_PUBLIC_FTM_SUPABASE_ANON_KEY?.startsWith("sb_publishable_");
if (!hasPublicUrl || !hasPublicPublishableKey) {
  console.error(
    "FTM development requires NEXT_PUBLIC_FTM_SUPABASE_URL and a sb_publishable_ key in app/(ftm)/.env."
  );
  process.exit(1);
}

const nextCli = path.join(projectRoot, "node_modules", "next", "dist", "bin", "next");
const nextArguments = ["dev", ...process.argv.slice(2)];
if (!nextArguments.includes("--port") && !nextArguments.includes("-p")) {
  nextArguments.push("--port", "3000");
}
const nextProcess = spawn(
  process.execPath,
  [nextCli, ...nextArguments],
  { cwd: projectRoot, env: childEnv, stdio: "inherit" }
);

nextProcess.on("error", (error) => {
  console.error("Unable to start the FTM development server:", error);
  process.exitCode = 1;
});

nextProcess.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
