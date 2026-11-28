import { test, expect } from "@playwright/test";

test.describe("read-only teaching review below 1024", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name === "desktop", "mobile and tablet only");
  });

  test("keeps the plan read-only and the action bar above navigation", async ({ page }) => {
    await page.goto("/teaching/s-01");
    await expect(page.getByTestId("approve-primary")).toBeVisible();
    await expect(page.getByTestId("approval-bar").getByRole("button", { name: "Send back with note" })).toBeVisible();
    await expect(page.getByTestId("timeline")).toHaveCount(0);
    await expect(page.getByTestId("cut-toggle-start")).toHaveCount(0);
    await expect(page.getByTestId("cut-menu-interior-0")).toHaveCount(0);
    await expect(page.getByRole("tablist")).toHaveCount(0);
    await expect(page.getByTestId("workspace-accordion-details")).toBeVisible();

    const geometry = await page.getByTestId("approval-bar").evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const visible = (candidate: Element) => {
        const style = getComputedStyle(candidate);
        const bounds = candidate.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" && bounds.height > 0;
      };
      const primaryNav = [...document.querySelectorAll('nav[aria-label="Primary"]')].find(visible);
      const navRect = primaryNav?.getBoundingClientRect();
      return {
        width: window.innerWidth,
        position: getComputedStyle(element).position,
        bottom: rect.bottom,
        height: rect.height,
        viewportHeight: window.innerHeight,
        primaryNav: navRect ? { top: navRect.top, height: navRect.height } : null,
      };
    });
    expect(geometry.position).toBe("fixed");
    expect(geometry.bottom).toBeLessThanOrEqual(geometry.viewportHeight);
    if (geometry.width < 768) {
      expect(geometry.primaryNav).not.toBeNull();
      expect(geometry.primaryNav?.height ?? 0).toBeGreaterThan(0);
      expect(geometry.bottom).toBeLessThanOrEqual(geometry.primaryNav?.top ?? 0);
    } else {
      expect(geometry.primaryNav).toBeNull();
    }

    await page.setViewportSize({ width: 1024, height: 900 });
    await expect(page.getByTestId("timeline")).toBeVisible();
    await expect(page.getByRole("tablist")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("timeline")).toHaveCount(0);
    await expect(page.getByRole("tablist")).toHaveCount(0);
    await expect(page.getByTestId("workspace-accordion-details")).toBeVisible();
  });

  test("opens the one-line status as a named dialog and returns focus", async ({ page }) => {
    await page.goto("/teaching/s-01");
    const trigger = page.getByTestId("mobile-status-trigger");
    await expect(trigger).toContainText("%");
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Review status" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});
