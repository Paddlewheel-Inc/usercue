export const hostedAvailabilityNavigation = /[?&]__usercue_status=1(?:&|$)/;

export function hostedAvailabilityURL(
  current: URL,
  response: Pick<Response, "status" | "headers">,
) {
  const state = response.headers.get("X-UserCue-State");
  if (
    response.status !== 503 ||
    (state !== "starting" && state !== "unavailable") ||
    current.searchParams.get("__usercue_status") === "1"
  ) {
    return null;
  }
  const target = new URL(current);
  target.searchParams.set("__usercue_status", "1");
  return target;
}
