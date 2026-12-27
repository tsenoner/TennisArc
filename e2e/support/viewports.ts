// The screens the suite looks at: a width and height in CSS pixels, the device's pixel ratio, and whether it
// is touched or pointed at.
export interface Screen { width: number; height: number; dpr: number; touch: boolean; }

/** From the smallest phone still in use to a full-HD monitor. */
export const SCREENS = {
  se: { width: 320, height: 568, dpr: 2, touch: true },
  small: { width: 360, height: 640, dpr: 3, touch: true },
  phone: { width: 390, height: 844, dpr: 3, touch: true },
  land: { width: 844, height: 390, dpr: 3, touch: true },
  tab: { width: 820, height: 1180, dpr: 2, touch: true },
  // the same tablet held sideways: the one touch screen wide enough for the header's bar of years and slams
  tabland: { width: 1180, height: 820, dpr: 2, touch: true },
  lap: { width: 1280, height: 800, dpr: 1, touch: false },
  desk: { width: 1440, height: 900, dpr: 1, touch: false },
  wide: { width: 1920, height: 1080, dpr: 1, touch: false },
} as const satisfies Record<string, Screen>;
export type ScreenName = keyof typeof SCREENS;
export const ALL_SCREENS = Object.keys(SCREENS) as ScreenName[];

/** Where the side column is at its narrowest (300px) BESIDE the wheel: small phones held sideways, and small
 *  desktop windows. Narrower than the list on a 320px phone, which has the whole width. */
export const NARROW_SIDE = {
  "640x360": { width: 640, height: 360, dpr: 3, touch: true },
  "667x375": { width: 667, height: 375, dpr: 2, touch: true },
  "720x400": { width: 720, height: 400, dpr: 2, touch: true },
  "900x700": { width: 900, height: 700, dpr: 1, touch: false },
  "1000x720": { width: 1000, height: 720, dpr: 1, touch: false },
} as const satisfies Record<string, Screen>;

/** A screen as the options Playwright's `test.use` takes. */
export const onScreen = ({ width, height, dpr, touch }: Screen) =>
  ({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch });
