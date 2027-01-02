import { join } from "node:path";
import { env } from "./env";

export function uploadsDir(): string {
  return join(env.dataDir, "uploads");
}
