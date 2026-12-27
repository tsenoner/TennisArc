// The page as it is served, on the real clock, with nothing put in the place of its data: it loads the
// draw it makes the default, selecting a match leaves the wheel where it is, and nothing is logged as an
// error. Against the local build this reads the seed in public/data. `pnpm e2e:prod` runs this file alone
// against https://tennisarc.vercel.app, which is how a release is checked: production is built for the
// live data host, so it is judged by how it behaves, not by its bundle's hash.
import { boxOf, expect, open, painted, pressArc, shoot, test } from "./support/app";
import { SCREENS, onScreen } from "./support/viewports";

const SIZES = { phone: SCREENS.phone, sideways: SCREENS.land, tablet: SCREENS.tab, desktop: SCREENS.desk };

for (const [size, screen] of Object.entries(SIZES)) {
  test.describe(size, () => {
    test.use({ ...onScreen(screen), draw: null });

    test("the default draw loads, and selecting a match leaves the wheel where it is", async ({ page }, info) => {
      await open(page, "/");
      await expect(page, "the page's title, once the default draw has loaded").toHaveTitle(/ \d{4} — TennisArc$/);
      expect(await page.locator("path.arc").count(), "arcs on the wheel").toBeGreaterThan(0);
      const before = await boxOf(page, ".chart");
      await shoot(page, info, `smoke-${size}-idle`);

      // a real press, where a finger or the pointer lands: the tap of a finger on the touch screens
      await pressArc(page, 'path.arc[data-id="r.0"]');
      await expect(page.locator(".match-card"), "match cards after a press on the arc of a semi-final (r.0)").toHaveCount(1);
      await painted(page);
      expect(await boxOf(page, ".chart"), "the wheel, with a match selected").toBe(before);
      await shoot(page, info, `smoke-${size}-match`);
    });
  });
}
