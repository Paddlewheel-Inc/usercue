import { hostedAvailabilityNavigation } from "./hostedAvailability";

export const serverNavigations = [
  /^\/_usercue\//,
  hostedAvailabilityNavigation,
  /^\/api\//,
  /^\/uploads\//,
  /^\/embed\//,
  /^\/link-preview-template\.svg(?:\?|$)/,
  /^\/post\/\d+\.json(?:\?|$)/,
  /^\/sso(?:\/link)?\/?(?:\?|$)/,
];
