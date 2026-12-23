/** The mock adapter and the canonical roster behind it (see roster.ts for what "canonical" means). */
export { createMockApi, type MockApi, type MockControl, type MockOptions } from "./adapter";
export { CANON, CITY_INSIGHT, CITY_STATS, NEIGHBORHOOD_INSIGHTS, NEIGHBORHOODS, VIOLATION_CATEGORIES } from "./city";
export { RESULT_TYPES, VIOLATION_TYPES, type ViolationType } from "./history";
export { CENTERS, CHAINS, CUISINE_GROUPS, roster, type CuisineGroupId, type RosterPlace } from "./roster";
export { DEMO_ADMIN, DEMO_USER } from "./seed";
export { DATA_AS_OF, MOCK_NOW_ISO, mockNowMs } from "./time";
