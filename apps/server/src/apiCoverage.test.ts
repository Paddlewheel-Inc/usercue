import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "settings screens work with an API key that has their permission and refuse one without",
  () =>
    withDatabase(
      staffSession +
        `
    const makeKey = async (permissions) => {
      const res = await app.request("/api/settings/api-keys", { method: "POST", headers,
        body: JSON.stringify({ name: "Key " + permissions.length, permissions }) });
      assert.equal(res.status, 201, await res.clone().text());
      return { Authorization: "Bearer " + (await res.json()).key };
    };
    const full = await makeKey(["dashboard", "manage_settings", "manage_branding", "manage_maintenance"]);
    const limited = await makeKey(["dashboard"]);

    const routes = [
      ["/api/v1/auto-replies", true],
      ["/api/v1/links/manage", true],
      ["/api/v1/community/settings", true],
      ["/api/v1/settings/email-policy", true],
      ["/api/v1/settings/email-templates", true],
      ["/api/v1/settings/discord-embeds", true],
      ["/api/v1/settings/post-card", true],
      ["/api/v1/customize/branding", true],
      ["/api/v1/maintenance", true],
      ["/api/v1/icons", false],
      ["/api/v1/team-board", false],
      ["/api/v1/rules", false],
      ["/api/v1/automod", true],
    ];
    for (const [path, restricted] of routes) {
      assert.equal((await app.request(path)).status, 401, path + " without a key");
      const open = await app.request(path, { headers: full });
      assert.equal(open.status, 200, path + " with permission: " + (await open.clone().text()));
      assert.doesNotMatch(await open.text(), /_cipher|_hash|"password"|"secret"/, path);
      const shut = await app.request(path, { headers: limited });
      assert.equal(shut.status, restricted ? 403 : 200, path + " without permission");
    }
  `,
    ),
);
