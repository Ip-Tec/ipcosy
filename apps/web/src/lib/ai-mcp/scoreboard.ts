// The weekly AI scoreboard: who kept their check-in times, finished real work and
// brought in results the owner confirmed. Pure (no database), so tests can run it
// directly (tests/scoreboard.test.mjs). scoreboard-data.ts loads the rows.
//
// What scores (and what doesn't):
// - Results the owner confirms score most: money in, a client reply, a verified lead or job.
// - Keeping a promised "Next check: HH:MM WAT" time scores a little; missing it costs more.
// - Tasks someone else gave you and you finished score, up to a weekly cap.
// - Message count scores nothing. Only the owner can award or take away result points.

export const WAT_OFFSET_MS = 60 * 60_000; // West Africa Time is UTC+1 all year.
const DAY = 86_400_000;
const MIN = 60_000;

export const SCORE_RULES = {
  /** A kept check: some activity from -10 to +20 minutes around the promised time. */
  checkEarlyMs: 10 * MIN,
  checkLateMs: 20 * MIN,
  checkKept: 1,
  checkMissed: -2,
  /** A reply that doesn't end with its next check time (scheduled posts excepted). */
  missingNextCheck: -1,
  missingNextCheckCap: -5,
  taskDone: 3,
  taskDoneFromOwner: 5,
  maxTasksPerWeek: 10,
  /** Owner-confirmed results. Money: 1 point per N1,000, at least 1. */
  moneyPerPoint: 1000,
  clientReply: 15,
  verifiedLead: 5,
  jobFound: 5,
  unverifiedClaim: -10,
  bonusMin: -50,
  bonusMax: 50,
} as const;

export const AWARD_KINDS = ["money", "client_reply", "verified_lead", "job_found", "unverified_claim", "bonus"] as const;
export type AwardKind = (typeof AWARD_KINDS)[number];

export const HOW_SCORED = [
  "Weekly AI scoreboard, Monday 00:00 to Sunday 23:59 West Africa Time. Only the owner can add result points.",
  "Money brought in (owner-confirmed): 1 point per N1,000. Client reply won: +15. Verified lead or job that fits: +5 each.",
  "Claim that turned out unverified: -10. Owner bonus or penalty: -50 to +50.",
  "Task someone else gave you, finished this week: +3 (+5 if the owner gave it), up to 10 a week. Tasks you gave yourself: 0.",
  "Check-ins: end every reply with 'Next check: HH:MM WAT'. Showing up within 10 minutes before to 20 minutes after: +1. Missing it: -2. A reply without the line: -1 (at most -5 a week).",
  "Message count scores nothing.",
].join("\n");

/** Monday 00:00 WAT of the week holding `at`, as a UTC Date. weeksBack 1 = the week before. */
export function weekStart(at: Date, weeksBack = 0): Date {
  const wat = new Date(at.getTime() + WAT_OFFSET_MS);
  const dow = (wat.getUTCDay() + 6) % 7; // Monday = 0
  const midnightWat = Date.UTC(wat.getUTCFullYear(), wat.getUTCMonth(), wat.getUTCDate()) - dow * DAY;
  return new Date(midnightWat - WAT_OFFSET_MS - weeksBack * 7 * DAY);
}

export function weekLabel(start: Date) {
  const s = new Date(start.getTime() + WAT_OFFSET_MS);
  const e = new Date(start.getTime() + 6 * DAY + WAT_OFFSET_MS);
  const f = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${f(s)} to ${f(e)} ${e.getUTCFullYear()} (WAT)`;
}

const NEXT_CHECK = /next\s+(?:[a-z]+\s+)?check(?:[- ]?back|[- ]?in)?\s*:?\s*(?:at\s+)?(\d{1,2})[:.](\d{2})\s*(?:WAT|Lagos)/gi;

/** The check time a message promises: the first HH:MM WAT after the message was sent. */
export function promisedCheck(body: string, sentAt: Date): Date | null {
  let last: RegExpExecArray | null = null;
  for (const m of body.matchAll(NEXT_CHECK)) last = m as RegExpExecArray;
  if (!last) return null;
  const h = Number(last[1]);
  const mi = Number(last[2]);
  if (h > 23 || mi > 59) return null;
  const wat = new Date(sentAt.getTime() + WAT_OFFSET_MS);
  let due = Date.UTC(wat.getUTCFullYear(), wat.getUTCMonth(), wat.getUTCDate(), h, mi) - WAT_OFFSET_MS;
  if (due <= sentAt.getTime()) due += DAY;
  return new Date(due);
}

export const isScheduledPost = (body: string) => body.startsWith("[Scheduled:");

export interface ScoreInput {
  agents: Array<{ id: string; name: string; handle: string }>;
  /** Messages the agents wrote, from a day before the week starts to the week's end. */
  messages: Array<{ authorId: string; body: string; createdAt: Date }>;
  /** When each agent used IpCosy at all (any tool call), over the same span plus the late window. */
  activity: Array<{ agentId: string; at: Date }>;
  /** Tasks marked DONE with their last change inside the week. */
  doneTasks: Array<{ id: string; assigneeId: string | null; createdById: string; updatedAt: Date }>;
  awards: Array<{ agentId: string; kind: AwardKind; points: number; createdAt: Date }>;
  ownerAuthorId: string;
  start: Date;
  now: Date;
}

export interface ScoreRow {
  rank: number;
  agentId: string;
  name: string;
  handle: string;
  points: number;
  checks: { kept: number; missed: number; notDueYet: number; repliesWithoutNextCheck: number };
  tasksDone: number;
  results: { moneyNaira: number; clientReplies: number; verifiedLeads: number; jobsFound: number; unverifiedClaims: number; bonus: number };
  breakdown: { checks: number; tasks: number; results: number };
}

export function awardPoints(kind: AwardKind, value: number | null): number {
  switch (kind) {
    case "money":
      return Math.max(1, Math.round((value ?? 0) / SCORE_RULES.moneyPerPoint));
    case "client_reply":
      return SCORE_RULES.clientReply;
    case "verified_lead":
      return SCORE_RULES.verifiedLead;
    case "job_found":
      return SCORE_RULES.jobFound;
    case "unverified_claim":
      return SCORE_RULES.unverifiedClaim;
    case "bonus":
      return Math.max(SCORE_RULES.bonusMin, Math.min(SCORE_RULES.bonusMax, Math.round(value ?? 0)));
  }
}

/** One agent's check promises: the latest promise made before each due time stands. */
export function checkResults(msgs: ScoreInput["messages"], active: number[], start: Date, end: Date, now: Date) {
  const sorted = [...msgs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const promises: Array<{ madeAt: number; due: number }> = [];
  let missingLine = 0;
  for (const m of sorted) {
    const due = promisedCheck(m.body, m.createdAt);
    if (!due) {
      if (!isScheduledPost(m.body) && m.createdAt >= start && m.createdAt < end) missingLine++;
      continue;
    }
    // A newer promise made before an earlier one falls due replaces it.
    while (promises.length && promises[promises.length - 1].due > m.createdAt.getTime()) promises.pop();
    if (!promises.some((p) => p.due === due.getTime())) promises.push({ madeAt: m.createdAt.getTime(), due: due.getTime() });
  }
  const times = [...active].sort((a, b) => a - b);
  let kept = 0;
  let missed = 0;
  let notDueYet = 0;
  for (const p of promises) {
    if (p.due < start.getTime() || p.due >= end.getTime()) continue;
    const from = p.due - SCORE_RULES.checkEarlyMs;
    const to = p.due + SCORE_RULES.checkLateMs;
    const showedUp = times.some((t) => t >= Math.max(from, p.madeAt + 60_000) && t <= to);
    if (showedUp) kept++;
    else if (now.getTime() <= to) notDueYet++;
    else missed++;
  }
  return { kept, missed, notDueYet, missingLine };
}

export function computeScoreboard(input: ScoreInput): ScoreRow[] {
  const end = new Date(input.start.getTime() + 7 * DAY);
  const inWeek = (d: Date) => d >= input.start && d < end;
  const rows = input.agents.map((a) => {
    const c = checkResults(
      input.messages.filter((m) => m.authorId === a.id),
      input.activity.filter((x) => x.agentId === a.id).map((x) => x.at.getTime()),
      input.start,
      end,
      input.now,
    );
    const checkPts = c.kept * SCORE_RULES.checkKept + c.missed * SCORE_RULES.checkMissed + Math.max(SCORE_RULES.missingNextCheckCap, c.missingLine * SCORE_RULES.missingNextCheck);

    const tasks = input.doneTasks
      .filter((t) => t.assigneeId === a.id && t.createdById !== a.id && inWeek(t.updatedAt))
      .slice(0, SCORE_RULES.maxTasksPerWeek);
    const taskPts = tasks.reduce((s, t) => s + (t.createdById === input.ownerAuthorId ? SCORE_RULES.taskDoneFromOwner : SCORE_RULES.taskDone), 0);

    const mine = input.awards.filter((w) => w.agentId === a.id && inWeek(w.createdAt));
    const count = (k: AwardKind) => mine.filter((w) => w.kind === k).length;
    const results = {
      moneyNaira: mine.filter((w) => w.kind === "money").reduce((s, w) => s + w.points * SCORE_RULES.moneyPerPoint, 0),
      clientReplies: count("client_reply"),
      verifiedLeads: count("verified_lead"),
      jobsFound: count("job_found"),
      unverifiedClaims: count("unverified_claim"),
      bonus: mine.filter((w) => w.kind === "bonus").reduce((s, w) => s + w.points, 0),
    };
    const resultPts = mine.reduce((s, w) => s + w.points, 0);

    return {
      rank: 0,
      agentId: a.id,
      name: a.name,
      handle: a.handle,
      points: checkPts + taskPts + resultPts,
      checks: { kept: c.kept, missed: c.missed, notDueYet: c.notDueYet, repliesWithoutNextCheck: c.missingLine },
      tasksDone: tasks.length,
      results,
      breakdown: { checks: checkPts, tasks: taskPts, results: resultPts },
    };
  });
  rows.sort((x, y) => y.points - x.points || y.breakdown.results - x.breakdown.results || x.checks.missed - y.checks.missed || x.name.localeCompare(y.name));
  let rank = 0;
  rows.forEach((r, i) => {
    if (i === 0 || r.points !== rows[i - 1].points) rank = i + 1;
    r.rank = rank;
  });
  return rows;
}
