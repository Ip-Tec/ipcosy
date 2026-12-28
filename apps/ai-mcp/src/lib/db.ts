import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../generated/prisma/client";
import { databaseConfig } from "./env";

const store = globalThis as unknown as { aiMcpDb?: PrismaClient };

/** Created on first use so `next build` does not need a database. */
export function db(): PrismaClient {
  store.aiMcpDb ??= new PrismaClient({ adapter: new PrismaMariaDb(databaseConfig()) });
  return store.aiMcpDb;
}

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
