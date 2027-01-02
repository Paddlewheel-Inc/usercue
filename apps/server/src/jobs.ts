import { announceChangelog } from "./announce";
import { runAutoArchive } from "./archive";
import { pruneAudit } from "./audit";
import { deliverChangelogEmails } from "./changelogSubscribers";
import { deliverAnnouncements } from "./deliveries";
import { runDigest } from "./digest";
import { syncAllDiscordMembers } from "./discordRoles";
import { sweepGuestUploads } from "./guestUploads";
import { runImapPoll } from "./imapPoll";
import { flushHeldEmails, pruneEmailSends } from "./mailpolicy";
import { jobOrigin } from "./origin";
import { pruneSessions } from "./session";

const TICK_MS = 60_000;
const PRUNE_EVERY_MS = 60 * 60 * 1000;
const ARCHIVE_EVERY_MS = 15 * 60 * 1000;

let running = false;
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
      attempt("Changelog emails", deliverChangelogEmails),
      attempt("Weekly digest", () => runDigest()),
      attempt("Held email summaries", flushHeldEmails),
      attempt("IMAP email in", () => runImapPoll()),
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
      await attempt("Expired session cleanup", () => pruneSessions());
      await attempt("Guest upload cleanup", sweepGuestUploads);
      void attempt("Discord role sync", async () => {
        await syncAllDiscordMembers();
      });
    }
  } finally {
    running = false;
  }
}

export function startJobs() {
  setInterval(() => void tick(), TICK_MS).unref();
  void tick();
}
