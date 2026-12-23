/**
 * Card-photo zoom into a detail page (design-lab/app-ui.js zoomParts / unzoomParts).
 *
 *   <article data-zoom-origin={licenseNo}>                 // the card (Back zooms into it again)
 *     <div data-zoom-photo>…photo…</div>                    // the rect the page grows from
 *     <ZoomLink to={`/r/${licenseNo}`} name={name}>{name}</ZoomLink>
 *   </article>
 *
 * PlaceCard / PlaceRow already do this. On the phone the shell scales the new page from the photo's rect to the
 * full screen (460 ms, iOS curve) and Back shrinks it into the same card (420 ms) when that card is still on
 * screen; otherwise it slides. Desktop uses the fade + rise. Reduced motion: instant.
 * The destination reads the tapped photo + name with useZoomSeed() (PageSkeleton kind="detail" does it itself).
 */
import { forwardRef, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { Link, useNavigate, type To } from "react-router";
import { useLayer } from "./nav/layer";
import { withSp, type ZoomOrigin } from "./nav/state";

/** measure the origin card's photo (or the card) and the decoded photo URL */
export function captureZoom(from: Element | null, id?: string, name?: string): ZoomOrigin | null {
  const origin = from?.closest<HTMLElement>("[data-zoom-origin]") ?? (from instanceof HTMLElement && from.hasAttribute("data-zoom-origin") ? from : null);
  if (!origin) return null;
  const photo = origin.querySelector<HTMLElement>("[data-zoom-photo]") ?? origin;
  const r = photo.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return null;
  const img = photo.querySelector("img");
  const decoded = img && img.complete && img.naturalWidth > 0;
  return {
    id: id ?? origin.dataset.zoomOrigin ?? "",
    rect: { x: r.left, y: r.top, w: r.width, h: r.height },
    src: decoded ? img.currentSrc || img.src : undefined,
    srcSet: decoded ? img.srcset || undefined : undefined,
    name,
  };
}

const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export interface ZoomLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  to: To;
  /** the origin card id; default: the closest [data-zoom-origin] value */
  zoomId?: string;
  /** shown in the destination's skeleton while it loads */
  name?: string;
  state?: unknown;
  children: ReactNode;
}

/** a router Link that records the tapped card's photo rect so the shell can zoom the next page out of it */
export const ZoomLink = forwardRef<HTMLAnchorElement, ZoomLinkProps>(function ZoomLink({ to, zoomId, name, state, onClick, children, ...rest }, ref) {
  const navigate = useNavigate();
  return (
    <Link
      ref={ref}
      to={to}
      state={state}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || !plain(e) || rest.target) return;
        const zoom = captureZoom(e.currentTarget, zoomId, name);
        if (!zoom) return; // no origin card: a plain push
        e.preventDefault();
        navigate(to, { state: withSp(state, { zoom }) });
      }}
      {...rest}
    >
      {children}
    </Link>
  );
});

/** programmatic version (a map preview card, a keyboard shortcut): zoomNavigate(to, originElement, { name }) */
export function useZoomNavigate() {
  const navigate = useNavigate();
  return (to: To, origin: Element | null, opts: { name?: string; id?: string; state?: unknown } = {}) => {
    const zoom = captureZoom(origin, opts.id, opts.name);
    navigate(to, { state: zoom ? withSp(opts.state, { zoom }) : opts.state });
  };
}

/** the tapped photo + name when this page was opened by a zoom (for the skeleton hero), else null */
export function useZoomSeed(): { id: string; src?: string; srcSet?: string; name?: string } | null {
  const { zoom } = useLayer();
  return zoom ? { id: zoom.id, src: zoom.src, srcSet: zoom.srcSet, name: zoom.name } : null;
}
