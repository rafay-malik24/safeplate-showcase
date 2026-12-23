/**
 * The data's "now", for relative times ("2 h ago", "Yesterday") on alerts and follows: the real clock with the
 * API; with the mock, its own clock (Nov 1, 2026, 9:30 AM in Boston, ticking with the session), so an alert the
 * mock created a minute ago reads "1 min ago".
 */
import { getMockControl } from "./client";
import { mockNowMs } from "./mock/time";

export const dataNowMs = (): number => (getMockControl() ? mockNowMs() : Date.now());
