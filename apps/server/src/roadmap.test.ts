import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff choose which statuses show on the roadmap and what the page says",
  () =>
    withDatabase(
      staffSession +
        `
    const call = async (method, path, body) => {
      const res = await app.request("/api" + path, {
        method,
        headers: method === "GET" ? {} : headers,
        body: body && JSON.stringify(body),
      });
      return { status: res.status, json: await res.json() };
    };
    const lanes = async () =>
      (await call("GET", "/workflow")).json.filter((s) => s.roadmap).map((s) => s.id);

    assert.deepEqual(await lanes(), ["planned", "in_progress", "complete"]);

    const review = await call("POST", "/workflow", {
      name: "In review", icon: "review", color: "#eab308", category: "open",
    });
    assert.equal(review.status, 201);
    assert.equal(review.json.roadmap, false);

    const shown = await call("PATCH", "/workflow/" + review.json.id, {
      name: "In review", icon: "review", color: "#eab308", roadmap: true,
      description: "  Being looked at  ",
    });
    assert.equal(shown.status, 200);
    assert.equal(shown.json.roadmap, true);
    assert.equal(shown.json.description, "Being looked at");

    const hidden = await call("PATCH", "/workflow/complete", {
      name: "Complete", icon: "default", color: "#10b981", roadmap: false,
    });
    assert.equal(hidden.json.roadmap, false);
    assert.deepEqual(await lanes(), ["planned", "in_progress", review.json.id]);

    const secret = await call("POST", "/workflow", {
      name: "Investigating", icon: "review", color: "#eab308", category: "planned",
      private: true, roadmap: true,
    });
    assert.equal(secret.json.roadmap, false);

    const tooLong = await call("PATCH", "/workflow/planned", {
      name: "Planned", icon: "default", color: "#0ea5e9", description: "x".repeat(81),
    });
    assert.equal(tooLong.status, 400);

    assert.deepEqual((await call("GET", "/workflow/roadmap")).json, {
      title: "Roadmap", intro: "See what the community is stepping towards.", custom: false,
    });
    const saved = await call("PUT", "/workflow/roadmap", { title: " What's next ", intro: "" });
    assert.deepEqual(saved.json, {
      title: "What's next", intro: "See what the community is stepping towards.", custom: true,
    });
    const guest = await app.request("/api/workflow/roadmap", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "x", intro: "y" }),
    });
    assert.equal(guest.status, 401);
  `,
    ),
  30000,
);
