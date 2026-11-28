import { test, expect } from "@playwright/test";

const editingActions = [
  "Render only",
  "Re-detect",
  "Regenerate description",
  "Push metadata",
  "Replace recording",
];

test.describe("read-only teaching actions below 1024", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name === "desktop", "below 1024 only");
  });

  test("hides editing-only actions and keeps the decision primary", async ({ page }) => {
    await page.goto("/teaching/s-01");
    await expect(page.getByTestId("approve-primary")).toBeVisible();
    await page.getByTestId("more-actions-trigger").click();
    const menu = page.getByTestId("more-actions");

    for (const name of editingActions) {
      await expect(menu.getByRole("menuitem", { name })).toHaveCount(0);
    }
    await expect(menu.getByRole("menuitem", { name: "Send back with note" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "History" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Delete" })).toBeVisible();
  });

  test("published records hide metadata mutations below 1024", async ({ page }) => {
    await page.goto("/teaching/s-03");
    await expect(page.getByTestId("sermon-completed")).toBeVisible();
    await page.getByTestId("more-actions-trigger").click();
    const menu = page.getByTestId("more-actions");

    for (const name of ["Edit teaching", "Regenerate description", "Push metadata", "Replace recording"]) {
      await expect(menu.getByRole("menuitem", { name })).toHaveCount(0);
    }
    await expect(menu.getByRole("menuitem", { name: "Delete" })).toBeVisible();
  });
});

test.describe("desktop teaching actions at 1440", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "desktop only");
  });

  test("keeps editing actions in the overflow menu", async ({ page }) => {
    await page.goto("/teaching/s-01");
    await page.getByTestId("more-actions-trigger").click();
    const menu = page.getByTestId("more-actions");
    for (const name of editingActions) {
      await expect(menu.getByRole("menuitem", { name })).toBeVisible();
    }
  });
});
