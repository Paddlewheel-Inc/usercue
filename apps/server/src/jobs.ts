import { announceChangelog } from "./announce";
import { runAutoArchive } from "./archive";
import { pruneAudit } from "./audit";
import { deliverAnnouncements } from "./deliveries";
import { runDigest } from "./digest";
import { syncAllDiscordMembers } from "./discordRoles";
import { runImapPoll } from "./imapPoll";
import { flushHeldEmails, pruneEmailSends } from "./mailpolicy";
import { pruneMonitorDays, runMonitors } from "./monitors";
import { jobOrigin } from "./origin";

const TICK_MS = 60_000;
const PRUNE_EVERY_MS = 60 * 60 * 1000;
const ARCHIVE_EVERY_MS = 15 * 60 * 1000;

let running = false;
let started = 0;
let lastTick = 0;
let lastPrune = 0;
let lastArchive = 0;

async function attempt(name: string, job: () => Promise<void>) {
  try {
    await job();
  } catch (error) {
    console.error(`${name} failed:`, error);
  }
}

async function tick() {
  if (running) return;
  running = true;
  try {
    await attempt("Changelog announcements", () => announceChangelog(jobOrigin()));
    await Promise.all([
      attempt("Announcement deliveries", deliverAnnouncements),
      attempt("Weekly digest", () => runDigest()),
      attempt("Held email summaries", flushHeldEmails),
      attempt("IMAP email in", () => runImapPoll()),
      attempt("Status monitors", runMonitors),
    ]);
    if (Date.now() - lastArchive >= ARCHIVE_EVERY_MS) {
      lastArchive = Date.now();
      await attempt("Auto archive", async () => {
        await runAutoArchive();
      });
    }
    if (Date.now() - lastPrune >= PRUNE_EVERY_MS) {
      lastPrune = Date.now();
      await attempt("Audit log cleanup", pruneAudit);
      await attempt("Email usage cleanup", pruneEmailSends);
      await attempt("Status history cleanup", pruneMonitorDays);
      void attempt("Discord role sync", async () => {
        await syncAllDiscordMembers();
      });
    }
  } finally {
    running = false;
    lastTick = Date.now();
  }
}

export function jobsHeartbeat() {
  return { started, lastTick, intervalMs: TICK_MS };
}

export function startJobs() {
  started = Date.now();
  setInterval(() => void tick(), TICK_MS).unref();
  void tick();
}
