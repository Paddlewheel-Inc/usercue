import { initDb } from "./db";
import { rotateSecrets, UnreadableSecretsError } from "./savedSecrets";
import { currentKey, keyFromText, keySource } from "./secret";

const next = process.env.NEW_SECRET_KEY?.trim() ?? "";

if (!next) {
  console.error(
    "Set NEW_SECRET_KEY to the new key, for example: NEW_SECRET_KEY=$(openssl rand -hex 32) bun run rotate-key",
  );
  process.exit(1);
}

const from = currentKey();
const to = keyFromText(next);

if (to.equals(from)) {
  console.error(`NEW_SECRET_KEY is the same as the current key in ${keySource()}. Nothing to do.`);
  process.exit(1);
}

await initDb();

try {
  const groups = await rotateSecrets(from, to);
  const total = groups.reduce((sum, group) => sum + group.count, 0);
  console.log(
    `Re-encrypted ${total} saved ${total === 1 ? "secret" : "secrets"} with the new key.`,
  );
  for (const group of groups) console.log(`  ${group.name}: ${group.count}`);
  console.log(`
Next step: set SECRET_KEY to the value of NEW_SECRET_KEY and restart UserCue.
SECRET_KEY takes priority over DATA_DIR/.secret. Restart straight away: until then a
running app can't read saved secrets, and anything saved in Settings uses the old key.

Links signed with the old key stop working:
  - unsubscribe links in emails already sent
  - sign-ins through GitHub, Google, Discord, Roblox or Microsoft that are in progress
  - captcha challenges already shown on a page (people just try again)`);
  process.exit(0);
} catch (error) {
  if (error instanceof UnreadableSecretsError) {
    console.error(
      `Nothing was changed. These saved settings can't be read with the key in ${keySource()}:`,
    );
    for (const group of error.groups) console.error(`  ${group.text}`);
    console.error(
      "Restore the old key, or save those settings again in Settings, then run this again.",
    );
    process.exit(1);
  }
  throw error;
}
