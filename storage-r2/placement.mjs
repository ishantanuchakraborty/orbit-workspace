// Fixed shape only: no human-readable names, raw paths or dot segments.
const placementRe = /^(?:clients\/[a-z0-9]{15}\/(?:(?:\d{4}-(?:0[1-9]|1[0-2])|undated)(?:\/cycles\/[a-z0-9]{15})?|(?:projects|shoots)\/[a-z0-9]{15})|unassigned(?:\/projects\/[a-z0-9]{15})?)$/i;
export const validPlacement = (value) => typeof value === "string" && placementRe.test(value) && !/[\r\n]/.test(value);
