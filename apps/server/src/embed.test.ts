import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("only the embed pages can be framed", () =>
  withDatabase(`
    import { app } from "./apps/server/src/app";
    const frameHeader = async (path) => (await app.request(path)).headers.get("x-frame-options");
    assert.equal(await frameHeader("/embed/feedback"), null);
    assert.equal(await frameHeader("/embed/roadmap/"), null);
    assert.equal(await frameHeader("/embed/changelog"), null);
    assert.equal(await frameHeader("/embed/admin"), "SAMEORIGIN");
    assert.equal(await frameHeader("/embed"), "SAMEORIGIN");
    assert.equal(await frameHeader("/admin"), "SAMEORIGIN");
  `),
);
