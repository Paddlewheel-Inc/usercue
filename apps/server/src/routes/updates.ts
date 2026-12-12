import {
  UPDATE_HOUR,
  UPDATE_WINDOW_HOURS,
  type UpdatesResponse,
  windowMinutes,
} from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { type AppEnv, requireOwner, requirePermission } from "../middleware";
import { hasOwnerRole } from "../roles";
import {
  isTimeZone,
  pendingRequests,
  readUpdateStatus,
  runningVersion,
  updateMode,
  writeCheckRequest,
  writeScheduleRequest,
  writeUpdateRequest,
} from "../updates";
import { vValidator } from "../validator";

const ownersOnly = requireOwner("Only owners can update UserCue or change when it updates.");
const notManaged = "This server's updates aren't managed by the UserCue installer.";

export const updates = new Hono<AppEnv>()
  .get("/status", requirePermission("manage_settings"), async (c) => {
    const user = c.get("user");
    const mode = updateMode();
    const body: UpdatesResponse = {
      mode,
      canManage: Boolean(user && (await hasOwnerRole(user.roles))),
      running: runningVersion(),
      status: mode === "managed" ? readUpdateStatus() : null,
      pending: pendingRequests(),
    };
    return c.json(body);
  })

  .post(
    "/update",
    ownersOnly,
    vValidator("json", v.object({ version: v.pipe(v.string(), v.maxLength(40)) })),
    async (c) => {
      const { version } = c.req.valid("json");
      const status = updateMode() === "managed" ? readUpdateStatus() : null;
      if (!status) return c.json({ error: notManaged }, 409);
      if (!status.schedule.supported) {
        return c.json(
          {
            error:
              "This server isn't set up to update itself. Run the install command again on the server to update it.",
          },
          409,
        );
      }
      if (pendingRequests().update || status.state !== "idle") {
        return c.json({ error: "An update is already waiting or running." }, 409);
      }
      if (!status.latest || status.latest.version !== version) {
        return c.json({ error: "That version can't be installed from here." }, 400);
      }
      const id = writeUpdateRequest(version);
      if (!id) {
        return c.json({ error: "An update is already waiting or running." }, 409);
      }
      await recordAudit(c, "update.request", `Asked the server to update UserCue to ${version}`);
      return c.json({ ok: true, id });
    },
  )

  .post("/check", ownersOnly, async (c) => {
    const status = updateMode() === "managed" ? readUpdateStatus() : null;
    if (!status) return c.json({ error: notManaged }, 409);
    if (!status.schedule.supported) {
      return c.json(
        {
          error:
            "This server isn't set up to update itself, so it can't check for updates from here.",
        },
        409,
      );
    }
    const id = writeCheckRequest();
    if (!id) return c.json({ error: "The server is already checking for updates." }, 409);
    return c.json({ ok: true, id });
  })

  .put(
    "/schedule",
    ownersOnly,
    vValidator(
      "json",
      v.object({
        enabled: v.boolean(),
        start: v.pipe(v.string(), v.regex(UPDATE_HOUR)),
        end: v.pipe(v.string(), v.regex(UPDATE_HOUR)),
        timeZone: v.pipe(v.string(), v.maxLength(64)),
      }),
    ),
    async (c) => {
      const schedule = c.req.valid("json");
      if (updateMode() !== "managed") return c.json({ error: notManaged }, 409);
      const minutes = windowMinutes(schedule.start, schedule.end);
      if (minutes < UPDATE_WINDOW_HOURS.min * 60 || minutes > UPDATE_WINDOW_HOURS.max * 60) {
        return c.json({ error: "Choose a window of 1 to 12 hours." }, 400);
      }
      if (!isTimeZone(schedule.timeZone)) {
        return c.json({ error: "Choose a time zone from the list." }, 400);
      }
      const id = writeScheduleRequest(schedule);
      await recordAudit(
        c,
        "update.schedule",
        schedule.enabled
          ? `Set automatic updates to run between ${schedule.start} and ${schedule.end} (${schedule.timeZone})`
          : "Turned off automatic updates",
      );
      return c.json({ ok: true, id });
    },
  );
