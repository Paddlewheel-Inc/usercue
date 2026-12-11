import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("text responses are gzipped when asked", () =>
  withDatabase(`
    import { app } from "./apps/server/src/app";
    const plain = await app.request("/api/embed.js");
    assert.equal(plain.headers.get("content-encoding"), null);
    const script = await plain.text();

    const zipped = await app.request("/api/embed.js", { headers: { "Accept-Encoding": "gzip" } });
    assert.equal(zipped.headers.get("content-encoding"), "gzip");
    assert.match(zipped.headers.get("vary") ?? "", /accept-encoding/i);
    const bytes = new Uint8Array(await zipped.arrayBuffer());
    assert.ok(bytes.length < script.length / 2);
    assert.equal(new TextDecoder().decode(Bun.gunzipSync(bytes)), script);

    const me = await app.request("/api/auth/me", { headers: { "Accept-Encoding": "gzip" } });
    assert.equal(me.headers.get("content-encoding"), "gzip");
    const body = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await me.arrayBuffer()))));
    assert.equal(body.user, null);
  `),
);
