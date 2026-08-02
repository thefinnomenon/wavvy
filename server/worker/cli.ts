import { existsSync, readFileSync } from "node:fs";

loadDotEnv();
process.env.WAVVY_WORKER = "1";

void main();

async function main() {
  const { runWorkerCli } = await import("./process-submission");

  await runWorkerCli(process.argv.slice(2));
}

function loadDotEnv() {
  const environment = process.env.NODE_ENV ?? "development";
  const envFiles = [
    ...(environment === "production" ? [] : [`.env.${environment}.local`]),
    ".env.local",
    ".env",
  ];

  for (const envFile of envFiles) {
    loadEnvFile(envFile);
  }
}

function loadEnvFile(envFile: string) {
  if (!existsSync(envFile)) {
    return;
  }

  const contents = readFileSync(envFile, "utf8");

  for (const line of contents.split("\n")) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);

    if (!match) {
      continue;
    }

    const [, key, rawValue] = match;

    if (process.env[key] !== undefined) {
      continue;
    }

    process.env[key] = unquote(rawValue.trim());
  }
}

function unquote(value: string) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
}
