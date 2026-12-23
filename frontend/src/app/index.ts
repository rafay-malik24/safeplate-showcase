/** What screen builders import from the shell. See docs/DESIGN_SYSTEM.md "APIs for screen builders". */
export { Screen, Credit, type ScreenProps } from "./Screen";
export { ZoomLink, useZoomNavigate, useZoomSeed, captureZoom, type ZoomLinkProps } from "./zoom";
export { MobileHeader, BackButton, PushedBack, LocationChip, Brand, NAV, TABS, type MobileHeaderProps } from "./chrome";
export { useNav, type NavApi } from "./nav/NavStage";
export { useLayer, type LayerInfo } from "./nav/layer";
export type { TabId, ZoomOrigin } from "./nav/state";
export { usePreferences, useReduceMotion, type ThemePref } from "./preferences";
export { useArea, AREA_CHOICES, HERE } from "./area";
export { useUnreadAlerts, useUnreadAlertsSetter, UnreadAlertsProvider } from "./badges";
export { MS, EASE_IOS, EASE_OUT } from "./motion";
export { SCREENS, TAB_ROOT, docTitle } from "./routes";
export { useAnnounce } from "../lib/announce";
export { useIsDesktop } from "../lib/useMedia";
