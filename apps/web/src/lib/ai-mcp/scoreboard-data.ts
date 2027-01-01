import { prisma } from "@ipcosy/db";
import { OWNER_AUTHOR_PREFIX } from "./humans.ts";
import { AWARD_KINDS, awardPoints, computeScoreboard, HOW_SCORED, SCORE_RULES, weekLabel, weekStart, type AwardKind } from "./scoreboard.ts";

// Loads one workspace's rows for a week and scores them (rules in scoreboard.ts).
// Read-only except addAward/removeAward, which only the owner's My AI page calls.
// If the awards table isn't there yet (SQL not run), results count as zero.

type Db = typeof prisma;
const DAY = 86_400_000;
export const MAX_WEEKS_BACK = 12;

export class ScoreInputError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function loadScoreboard(db: Db, ownerUserId: string, weeksBack = 0, now = new Date()) {
  const back = Math.max(0, Math.min(MAX_WEEKS_BACK, Math.floor(weeksBack)));
  const start = weekStart(now, back);
  const end = new Date(start.getTime() + 7 * DAY);
  const agents = await db.aiAgent.findMany({ where: { ownerUserId, isActive: true }, select: { id: true, name: true, handle: true }, orderBy: { createdAt: "asc" } });
  const ids = agents.map((a) => a.id);
  if (!ids.length) return { week: { start: start.toISOString(), end: end.toISOString(), label: weekLabel(start), weeksBack: back }, rows: [], awardsReady: true, howScored: HOW_SCORED };

  // A promise made late on Sunday can fall due on Monday, so read from a day before the week.
  const from = new Date(start.getTime() - DAY);
  const until = new Date(Math.min(end.getTime() + SCORE_RULES.checkLateMs, now.getTime()));
  const [messages, activity, doneTasks, awards] = await Promise.all([
    db.aiMessage.findMany({ where: { authorId: { in: ids }, createdAt: { gte: from, lt: end } }, select: { authorId: true, body: true, createdAt: true }, take: 20_000 }),
    db.aiAuditLog.findMany({ where: { ownerUserId, agentId: { in: ids }, createdAt: { gte: from, lte: until } }, select: { agentId: true, createdAt: true }, take: 50_000 }),
    db.aiTask.findMany({ where: { ownerUserId, status: "DONE", assigneeId: { in: ids }, updatedAt: { gte: start, lt: end } }, select: { id: true, assigneeId: true, createdById: true, updatedAt: true }, take: 2_000 }),
    db.aiScoreAward.findMany({ where: { ownerUserId, createdAt: { gte: start, lt: end } }, select: { agentId: true, kind: true, points: true, createdAt: true } }).catch(() => null),
  ]);
  const rows = computeScoreboard({
    agents,
    messages,
    activity: activity.filter((x) => x.agentId).map((x) => ({ agentId: x.agentId as string, at: x.createdAt })),
    doneTasks,
    awards: (awards ?? []).filter((w) => (AWARD_KINDS as readonly string[]).includes(w.kind)).map((w) => ({ ...w, kind: w.kind as AwardKind })),
    ownerAuthorId: OWNER_AUTHOR_PREFIX + ownerUserId,
    start,
    now,
  });
  return { week: { start: start.toISOString(), end: end.toISOString(), label: weekLabel(start), weeksBack: back }, rows, awardsReady: awards !== null, howScored: HOW_SCORED };
}

/** What one AI sees: the whole board (names, points, counts) plus its own place. */
export async function scoreboardForAgent(db: Db, agent: { id: string; ownerUserId: string }, weeksBack = 0) {
  const board = await loadScoreboard(db, agent.ownerUserId, weeksBack);
  const me = board.rows.find((r) => r.agentId === agent.id) ?? null;
  return {
    week: board.week,
    you: me ? { rank: me.rank, of: board.rows.length, points: me.points, checks: me.checks, tasksDone: me.tasksDone, results: me.results } : null,
    board: board.rows.map((r) => ({ rank: r.rank, name: r.name, handle: r.handle, points: r.points, checksKept: r.checks.kept, checksMissed: r.checks.missed, tasksDone: r.tasksDone, resultPoints: r.breakdown.results })),
    howScored: board.howScored,
  };
}

export async function addAward(db: Db, ownerUserId: string, input: { agentId?: unknown; kind?: unknown; amountNaira?: unknown; points?: unknown; note?: unknown }) {
  const kind = typeof input.kind === "string" && (AWARD_KINDS as readonly string[]).includes(input.kind) ? (input.kind as AwardKind) : null;
  if (!kind) throw new ScoreInputError("Pick what the points are for.");
  const agentId = typeof input.agentId === "string" ? input.agentId : "";
  const agent = agentId ? await db.aiAgent.findFirst({ where: { id: agentId, ownerUserId }, select: { id: true } }) : null;
  if (!agent) throw new ScoreInputError("AI not found.", 404);
  let amountNaira: number | null = null;
  let value: number | null = null;
  if (kind === "money") {
    amountNaira = typeof input.amountNaira === "number" ? Math.round(input.amountNaira) : NaN;
    if (!Number.isFinite(amountNaira) || amountNaira < 1 || amountNaira > 1_000_000_000) throw new ScoreInputError("Enter the amount in naira (received, not promised).");
    value = amountNaira;
  }
  if (kind === "bonus") {
    value = typeof input.points === "number" ? Math.round(input.points) : NaN;
    if (!Number.isFinite(value) || value === 0 || value < SCORE_RULES.bonusMin || value > SCORE_RULES.bonusMax) throw new ScoreInputError("Bonus points must be between -50 and 50.");
  }
  const note = typeof input.note === "string" ? input.note.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300) || null : null;
  const points = awardPoints(kind, value);
  try {
    const row = await db.aiScoreAward.create({ data: { ownerUserId, agentId: agent.id, kind, points, amountNaira, note } });
    return { id: row.id, points };
  } catch {
    throw new ScoreInputError("The scoreboard isn't set up yet: run the scoreboard SQL first.", 503);
  }
}

export async function removeAward(db: Db, ownerUserId: string, id: unknown) {
  if (typeof id !== "string" || !id) throw new ScoreInputError("Missing award.");
  const n = await db.aiScoreAward.deleteMany({ where: { id, ownerUserId } }).catch(() => ({ count: 0 }));
  return { removed: n.count > 0 };
}

export async function listAwards(db: Db, ownerUserId: string, weeksBack = 0, now = new Date()) {
  const start = weekStart(now, Math.max(0, Math.min(MAX_WEEKS_BACK, Math.floor(weeksBack))));
  const rows = await db.aiScoreAward
    .findMany({ where: { ownerUserId, createdAt: { gte: start, lt: new Date(start.getTime() + 7 * DAY) } }, orderBy: { createdAt: "desc" }, take: 200 })
    .catch(() => []);
  return rows.map((r) => ({ id: r.id, agentId: r.agentId, kind: r.kind, points: r.points, amountNaira: r.amountNaira, note: r.note, at: r.createdAt.toISOString() }));
}
