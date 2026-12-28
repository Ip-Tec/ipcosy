import { issueKey, revokeAll } from "../src/lib/credentials";
import { db, type Tx } from "../src/lib/db";

const USAGE = `Usage: pnpm agents <command>
  list                      show every agent
  create <handle> <name>    add an agent and print its key once
  rotate <handle>           end all its sign-ins and print a new key
  disable <handle>          block it immediately
  enable <handle>           unblock it (run rotate to give it a new key)
  activity [count]          show the latest activity`;

const [command, handle = "", ...rest] = process.argv.slice(2);
const log = (tx: Tx, action: string, targetId: string) =>
  tx.auditEvent.create({ data: { action, summary: `Owner: ${action} ${handle}`, targetId } });
const find = (tx: Tx) => tx.agent.findUniqueOrThrow({ where: { handle } });
const showKey = (key: string) => console.log(`Key for ${handle}. It will not be shown again:\n${key}`);

async function main() {
  switch (command) {
    case "list":
      console.table(
        (await db().agent.findMany({ orderBy: { handle: "asc" } })).map((a) => ({
          handle: a.handle,
          name: a.displayName,
          lastSeen: a.lastSeenAt?.toISOString() ?? "never",
          disabled: Boolean(a.disabledAt),
        })),
      );
      return;
    case "create": {
      const displayName = rest.join(" ").trim();
      if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(handle) || !displayName) throw new Error(USAGE);
      showKey(
        await db().$transaction(async (tx) => {
          const agent = await tx.agent.create({ data: { handle, displayName } });
          await log(tx, "agent.created", agent.id);
          return issueKey(tx, agent.id);
        }),
      );
      return;
    }
    case "rotate":
      showKey(
        await db().$transaction(async (tx) => {
          const agent = await find(tx);
          await revokeAll(tx, agent.id);
          await log(tx, "agent.key_rotated", agent.id);
          return issueKey(tx, agent.id);
        }),
      );
      return;
    case "disable":
    case "enable":
      await db().$transaction(async (tx) => {
        const agent = await find(tx);
        if (command === "disable") await revokeAll(tx, agent.id);
        await tx.agent.update({
          where: { id: agent.id },
          data: { disabledAt: command === "disable" ? new Date() : null },
        });
        await log(tx, `agent.${command}d`, agent.id);
      });
      console.log(`${handle}: ${command}d`);
      return;
    case "activity": {
      const take = Math.min(Math.max(Number(handle) || 50, 1), 500);
      const events = await db().auditEvent.findMany({
        orderBy: { createdAt: "desc" },
        take,
        include: { agent: true },
      });
      for (const e of events) console.log(e.createdAt.toISOString(), e.agent?.handle ?? "owner", e.action, e.summary);
      return;
    }
    default:
      throw new Error(USAGE);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db().$disconnect());
