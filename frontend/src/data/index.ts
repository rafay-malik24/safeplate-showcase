/** The data layer's public surface for app/, ui/ and screens/. */
export { DataProvider, createQueryClient } from "./DataProvider";
export * from "./hooks";
export { DEMO_ORIGIN, googleSignInUrl, SessionProvider, useGeolocation, useSession, type GeoStatus, type Geolocation, type Origin, type SessionValue } from "./session";
export { ApiError, isApiError, isUnauthorized, type ApiErrorCode, type ArgsOf, type BodyOf, type ParamsOf, type QueryOf, type SafePlateApi } from "./api";
export { getApi, getMockControl, setApi } from "./client";
export * from "./places";
export { CUISINE_MEDIA, heroMediaId, mediaIdFromPhotoUrl, mediaSources, placeMediaId, placePhoto, type PhotoSources } from "./photos";
export { LATEST_CATEGORIES, RESULT_CODES, resultCode, type ResultCode } from "./results";
export { DEMO_ADMIN, DEMO_USER, VIOLATION_TYPES, type ViolationType } from "./mock";
export { dataNowMs } from "./clock";
