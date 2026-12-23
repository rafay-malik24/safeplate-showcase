/** Per-page-layer context: each stack entry renders inside one (see NavStage). */
import { createContext, useContext, type RefObject } from "react";
import type { TabId, ZoomOrigin } from "./state";

export interface LayerInfo {
  id: number;
  /** the top (visible, interactive) layer */
  active: boolean;
  /** another page sits under this one in the stack (Back pops to it): show a Back button on the phone */
  pushed: boolean;
  /** the tab this page lives in (inherited from the page it was pushed from) */
  tab: TabId;
  /** set when the page was opened by a card-photo zoom */
  zoom: ZoomOrigin | null;
  /** the layer's own scroller (each page keeps its own scroll position) */
  scroller: RefObject<HTMLDivElement | null>;
  /** default skeleton kind for this route (routes.ts) */
  skeleton: string;
  /** a screen's own document title for this layer (null = the route's title) */
  setTitle: (title: string | null) => void;
}

const fallbackRef = { current: null };
export const LayerContext = createContext<LayerInfo>({
  id: 0, active: true, pushed: false, tab: "home", zoom: null, scroller: fallbackRef, skeleton: "feed",
  setTitle: (t) => { if (t) document.title = t; },
});
export const useLayer = () => useContext(LayerContext);
