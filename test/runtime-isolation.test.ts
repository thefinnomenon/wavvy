import { describe, expect, it } from "vitest";

import {
  allowsRemoteMediaStorage,
  assertNonProductionDatabaseIsLocal,
  databaseCacheNamespace,
  isLocalDatabaseUrl,
} from "@/lib/env/runtime-isolation";

describe("runtime service isolation", () => {
  it("enables remote media storage only in production", () => {
    expect(allowsRemoteMediaStorage("development")).toBe(false);
    expect(allowsRemoteMediaStorage("test")).toBe(false);
    expect(allowsRemoteMediaStorage(undefined)).toBe(false);
    expect(allowsRemoteMediaStorage("production")).toBe(true);
  });

  it("recognizes laptop and Docker-local Postgres hosts", () => {
    expect(isLocalDatabaseUrl("postgresql://user@localhost:5432/wavvy")).toBe(
      true,
    );
    expect(isLocalDatabaseUrl("postgresql://user@127.0.0.1:5432/wavvy")).toBe(
      true,
    );
    expect(
      isLocalDatabaseUrl("postgresql://user@host.docker.internal:5432/wavvy"),
    ).toBe(true);
    expect(
      isLocalDatabaseUrl("postgresql://user@db.example.com:5432/wavvy"),
    ).toBe(false);
  });

  it("refuses a remote database outside production", () => {
    expect(() =>
      assertNonProductionDatabaseIsLocal({
        databaseUrl: "postgresql://user@db.example.com:5432/wavvy",
        nodeEnv: "development",
      }),
    ).toThrow("Refusing to connect");

    expect(() =>
      assertNonProductionDatabaseIsLocal({
        databaseUrl: "postgresql://user@db.example.com:5432/wavvy",
        nodeEnv: "production",
      }),
    ).not.toThrow();
  });

  it("separates persistent data caches by database without credentials", () => {
    expect(
      databaseCacheNamespace({
        databaseUrl:
          "postgresql://secret-user:secret-password@localhost:5432/wavvy_dev?schema=public",
        nodeEnv: "development",
      }),
    ).toBe("development:localhost:5432:/wavvy_dev");
  });
});
