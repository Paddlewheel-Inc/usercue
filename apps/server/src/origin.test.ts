import { expect, test } from "bun:test";
import { Hono } from "hono";
import { env } from "./env";
import { publicOrigin } from "./oauth";
import { emailOrigin } from "./origin";

test("sign-in and email links use the configured workspace origin in production", async () => {
  const originalUrl = env.publicUrl;
  const originalProduction = env.production;
  const app = new Hono().get("/", (c) => c.json(emailOrigin(publicOrigin(c))));
  const request = async () => {
    const response = await app.request("http://localhost:3000/", {
      headers: { Origin: "https://reader.example", "X-Forwarded-Host": "proxy.example" },
    });
    return response.json();
  };

  try {
    env.publicUrl = "https://workspace.example/";
    env.production = true;
    expect(await request()).toBe("https://workspace.example");
    env.publicUrl = "";
    expect(await request()).toBeNull();
    env.production = false;
    expect(await request()).toBe("http://localhost:3000");
  } finally {
    env.publicUrl = originalUrl;
    env.production = originalProduction;
  }
});
