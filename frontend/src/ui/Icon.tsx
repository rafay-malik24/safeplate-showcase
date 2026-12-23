/**
 * Icon: Tabler Icons (MIT, @tabler/icons-react) behind SafePlate's fixed concept names, the I2 map from
 * design-lab/type-icons.js (+ the app glyphs and filled nav twins from design-lab/qa/ui-icons.mjs).
 * Stroke 2, or 1.75 at ≤ 20 px. `filled` swaps in the filled twin (active tab / rail item) where one exists.
 * Decorative by default (aria-hidden); pass `label` when the icon stands alone and carries meaning.
 * Size comes from the `size` prop (width/height attributes); keep any CSS size equal to it so the stroke rule holds.
 */
import {
  createReactComponent,
  IconAdjustmentsHorizontal,
  IconAlertOctagon,
  IconAlertTriangle,
  IconArrowLeft,
  IconArrowRight,
  IconArrowsSort,
  IconBell,
  IconBellFilled,
  IconBookmark,
  IconBookmarkFilled,
  IconBuildingStore,
  IconCalendar,
  IconChartBar,
  IconCheck,
  IconChefHat,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconCircleCheck,
  IconClock,
  IconCopy,
  IconCurrentLocation,
  IconDatabase,
  IconDeviceDesktop,
  IconExternalLink,
  IconEye,
  IconEyeOff,
  IconFilter,
  IconHelpCircle,
  IconHistory,
  IconHome,
  IconHomeFilled,
  IconInfoCircle,
  IconLayoutSidebar,
  IconList,
  IconLock,
  IconLogin,
  IconLogout,
  IconMail,
  IconMap2,
  IconMapFilled,
  IconMapPin,
  IconMenu2,
  IconMinus,
  IconMoon,
  IconNavigation,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconShieldCheck,
  IconSun,
  IconToolsKitchen2,
  IconTrash,
  IconTrendingDown,
  IconTrendingUp,
  IconUser,
  IconUserFilled,
  IconWifiOff,
  IconX,
  IconZoomFilled,
  type TablerIcon,
} from "@tabler/icons-react";

/** Tabler has no filled chart-bar: SafePlate's own filled bars (ui/icons.js "chart.fill"), drawn with Tabler's factory. */
const IconChartBarSolid = createReactComponent("outline", "chart-bar-solid", "ChartBarSolid", [
  ["path", { d: "M3.8 20.2h16.4", key: "base" }],
  ["rect", { x: "5.6", y: "10.8", width: "3.2", height: "6.6", rx: ".8", fill: "currentColor", key: "a" }],
  ["rect", { x: "10.4", y: "5.4", width: "3.2", height: "12", rx: ".8", fill: "currentColor", key: "b" }],
  ["rect", { x: "15.2", y: "8.6", width: "3.2", height: "8.8", rx: ".8", fill: "currentColor", key: "c" }],
]);

/** concept → Tabler outline icon (I2 map: design-lab/type-icons.js; app glyphs: design-lab/qa/ui-icons.mjs) */
const ICONS = {
  // lab concepts (I2 map)
  pin: IconMapPin,
  locate: IconCurrentLocation,
  search: IconSearch,
  filter: IconFilter,
  map: IconMap2,
  list: IconList,
  bell: IconBell,
  follow: IconBookmark,
  kitchen: IconChefHat,
  utensils: IconToolsKitchen2,
  calendar: IconCalendar,
  clock: IconClock,
  chart: IconChartBar,
  shield: IconShieldCheck,
  info: IconInfoCircle,
  external: IconExternalLink,
  "arrow-right": IconArrowRight,
  menu: IconMenu2,
  close: IconX,
  pass: IconCircleCheck,
  conditional: IconAlertTriangle,
  fail: IconAlertOctagon,
  check: IconCheck,
  plus: IconPlus,
  minus: IconMinus,
  play: IconPlayerPlay,
  pause: IconPlayerPause,
  replay: IconRefresh,
  copy: IconCopy,
  store: IconBuildingStore,
  database: IconDatabase,
  // app glyphs (ui/icons.js)
  home: IconHome,
  user: IconUser,
  "chevron-right": IconChevronRight,
  "chevron-left": IconChevronLeft,
  "chevron-down": IconChevronDown,
  "chevron-up": IconChevronUp,
  sliders: IconAdjustmentsHorizontal,
  settings: IconSettings,
  logout: IconLogout,
  login: IconLogin,
  "trend-down": IconTrendingDown,
  "trend-up": IconTrendingUp,
  navigate: IconNavigation,
  mail: IconMail,
  lock: IconLock,
  history: IconHistory,
  eye: IconEye,
  "eye-off": IconEyeOff,
  sidebar: IconLayoutSidebar,
  // states + settings
  "arrow-left": IconArrowLeft,
  sort: IconArrowsSort,
  help: IconHelpCircle,
  offline: IconWifiOff,
  trash: IconTrash,
  sun: IconSun,
  moon: IconMoon,
  system: IconDeviceDesktop,
} satisfies Record<string, TablerIcon>;

/** filled twins for the navigation glyphs (active tab / rail item); the I2 nav map (search = Tabler "zoom" filled) */
const FILLED: Partial<Record<IconName, TablerIcon>> = {
  home: IconHomeFilled,
  map: IconMapFilled,
  search: IconZoomFilled,
  follow: IconBookmarkFilled,
  chart: IconChartBarSolid,
  user: IconUserFilled,
  bell: IconBellFilled,
};

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];
export const hasFilled = (name: IconName) => name in FILLED;

export interface IconProps {
  name: IconName;
  /** px; also picks the stroke (2, or 1.75 at ≤ 20 px). Default 24. */
  size?: number;
  /** the filled twin (active nav state) when the concept has one */
  filled?: boolean;
  /** accessible name; omit for decorative icons (the default) */
  label?: string;
  className?: string;
}

export function Icon({ name, size = 24, filled = false, label, className }: IconProps) {
  const Cmp = (filled && FILLED[name]) || ICONS[name];
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true as const };
  return <Cmp size={size} stroke={size <= 20 ? 1.75 : 2} className={className ? `uk-icon ${className}` : "uk-icon"} focusable="false" {...a11y} />;
}
