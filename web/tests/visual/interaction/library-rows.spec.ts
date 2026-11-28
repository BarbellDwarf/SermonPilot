import { test, expect } from "@playwright/test";

test.describe("mobile library rows", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "mobile only");
  });

  for (const width of [390, 320]) {
    test(`row stays compact and keeps its targets at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/library");
      await page.waitForLoadState("networkidle");

      const row = page.getByTestId("library-row-s-01");
      await expect(row).toBeVisible();

      const metrics = await row.evaluate((element) => {
        const box = (candidate: Element | null) =>
          candidate ? candidate.getBoundingClientRect().height : 0;
        const grid = element.querySelector<HTMLElement>(":scope > div > div");
        const menu = element.querySelector<HTMLElement>('[data-testid="library-actions-s-01"]');
        const status = element.querySelector<HTMLElement>('[data-testid="library-status-s-01"]');
        const style = grid ? getComputedStyle(grid) : null;
        return {
          rowHeight: box(element),
          menuHeight: box(menu),
          statusHeight: box(status),
          padding:
            (style ? parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) : 0),
          minRow: style ? parseFloat(style.minHeight) : 0,
        };
      });

      // Two grid rows: the 44px menu demands the first, the status chip the second.
      const expected = metrics.menuHeight + metrics.statusHeight + metrics.padding;
      expect(metrics.menuHeight).toBeGreaterThanOrEqual(44);
      expect(metrics.statusHeight).toBeGreaterThan(0);
      expect(metrics.rowHeight).toBeGreaterThanOrEqual(metrics.minRow);
      expect(metrics.rowHeight).toBeGreaterThanOrEqual(expected - 1);
      expect(metrics.rowHeight).toBeLessThanOrEqual(expected + 2);

      const trigger = page.getByTestId("library-actions-s-01");
      const box = await trigger.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

      await expect(row.getByText("Needs review", { exact: true })).toBeVisible();
      await expect(row.getByText(/· 42m 10s/)).toBeVisible();
      await expect(row.locator('span[title="Sample Teaching 1"]')).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
