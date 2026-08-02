const LOCAL_DATABASE_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "[::1]",
  "host.docker.internal",
]);

export function allowsRemoteMediaStorage(
  nodeEnv = process.env.NODE_ENV,
): boolean {
  return nodeEnv === "production";
}

export function isLocalDatabaseUrl(databaseUrl: string): boolean {
  try {
    const hostname = new URL(databaseUrl).hostname.toLowerCase();
    return LOCAL_DATABASE_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

export function databaseCacheNamespace(input: {
  databaseUrl?: string;
  nodeEnv?: string;
}): string {
  const environment = input.nodeEnv ?? "development";

  if (!input.databaseUrl) {
    return `${environment}:no-database`;
  }

  try {
    const url = new URL(input.databaseUrl);
    return [
      environment,
      url.hostname.toLowerCase(),
      url.port || "default",
      url.pathname,
    ].join(":");
  } catch {
    return `${environment}:invalid-database-url`;
  }
}

export function assertNonProductionDatabaseIsLocal(input: {
  databaseUrl?: string;
  nodeEnv?: string;
}): void {
  if (
    !input.databaseUrl ||
    input.nodeEnv === "production" ||
    isLocalDatabaseUrl(input.databaseUrl)
  ) {
    return;
  }

  throw new Error(
    "Refusing to connect a non-production Wavvy runtime to a remote database. Use localhost Postgres for development and tests.",
  );
}
