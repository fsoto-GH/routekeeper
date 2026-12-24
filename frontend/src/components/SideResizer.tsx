import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import "./resizer.css";

const KEY = "routekeeper.side";
const VAR = "--rk-side-width";
const LEAST = 340;
const STEP = 24;
/** What the map keeps. */
const MAP_LEAST = 360;

const most = () => Math.max(LEAST, window.innerWidth - MAP_LEAST);
const fit = (width: number) => Math.round(Math.min(most(), Math.max(LEAST, width)));

function saved(): number | null {
  try {
    const width = Number(localStorage.getItem(KEY));
    return width >= LEAST ? width : null;
  } catch {
    return null;
  }
}

function keep(width: number | null): void {
  try {
    if (width === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(width));
  } catch {
    // Not remembered, which is harmless.
  }
}

const widthNow = (bar: HTMLElement | null) => bar?.previousElementSibling?.getBoundingClientRect().width ?? 0;

function announce(bar: HTMLElement | null): void {
  bar?.setAttribute("aria-valuenow", String(Math.round(widthNow(bar))));
  bar?.setAttribute("aria-valuemax", String(most()));
}

/** Straight to the style: the lists do not have to be drawn again for each step of a drag. */
function setWidth(bar: HTMLElement | null, width: number | null): void {
  const { style } = document.documentElement;
  if (width === null) style.removeProperty(VAR);
  else style.setProperty(VAR, `${width}px`);
  announce(bar);
}

/**
 * The edge between the list and the map. Drag it, or use the arrow keys; a double click
 * goes back to the width it had at first. Put it right after the list.
 */
export function SideResizer() {
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);

  const now = () => widthNow(bar.current);
  const set = (width: number | null) => setWidth(bar.current, width);

  useEffect(() => {
    setWidth(bar.current, saved()); // the style keeps it within a smaller window
    const tell = () => announce(bar.current);
    window.addEventListener("resize", tell);
    return () => window.removeEventListener("resize", tell);
  }, []);

  const start = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, width: now() };
  };
  const move = (e: PointerEvent) => {
    if (drag.current) set(fit(drag.current.width + e.clientX - drag.current.x));
  };
  const stop = (e: PointerEvent) => {
    if (drag.current && e.clientX !== drag.current.x) keep(fit(now()));
    drag.current = null;
  };
  const press = (e: KeyboardEvent) => {
    const to = { ArrowLeft: now() - STEP, ArrowRight: now() + STEP, Home: LEAST, End: most() }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    set(fit(to));
    keep(fit(to));
  };

  return (
    <div
      ref={bar}
      className="rk-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the list"
      aria-valuemin={LEAST}
      title="Drag to resize. Double-click to reset."
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={press}
      onDoubleClick={() => {
        set(null);
        keep(null);
      }}
    />
  );
}
