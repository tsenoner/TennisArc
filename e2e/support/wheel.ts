// What every wheel is held to, wherever it is measured: on every screen (wheel.spec.ts), and after the
// screen has changed size under it (behaviour.spec.ts).
import { expect } from "@playwright/test";
import type { WheelReport } from "./probes";

/** How far the drawing may stop short of its box, in pixels: 2px on every side, the room kept for the
 *  outline of the selected match (view.ts), give or take half a pixel. At the top it may be 2px more: the
 *  wheel opens at 12 o'clock, so the highest point of its rim is not drawn. A zoomed section is laid out
 *  round the whole circle as well (layout.ts), so it is held to the same. */
export const SHORT = { least: 1.5, most: { left: 2.5, right: 2.5, bottom: 2.5, top: 4.5 } } as const;

/** The wheel is drawn in real pixels and fills its box. `where` is added to every message: ", at 844x390". */
export function fills(wheel: Pick<WheelReport, "px" | "scale" | "short">, screen: { width: number; height: number }, where = ""): void {
  // px-true: a size of 11 in the drawing is 11 pixels on the screen
  expect(wheel.scale, `screen pixels per unit of the drawing${where}`).toBeCloseTo(1, 2);
  // never under the 280px it needs to be read, and close to the shorter side of the screen
  expect(wheel.px, `the wheel's size${where}`).toBeGreaterThanOrEqual(Math.max(280, Math.floor(0.85 * Math.min(screen.width, screen.height))));
  // That was the box. The drawing itself has to reach it.
  for (const side of ["left", "right", "bottom", "top"] as const) {
    expect(wheel.short[side], `pixels the drawing stops short of its box, ${side}${where}`).toBeGreaterThanOrEqual(SHORT.least);
    expect(wheel.short[side], `pixels the drawing stops short of its box, ${side}${where}`).toBeLessThanOrEqual(SHORT.most[side]);
  }
}
