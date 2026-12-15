import { expect, test } from "@playwright/test";

test("a teaching without an edit plan shows the media and a manual edit fallback", async ({ page }) => {
  await page.goto("/teaching/s-05");
  await expect(page.getByTestId("completed-player")).toBeVisible();
  await expect(page.getByRole("button", { name: "Manual edit" })).toBeVisible();
});
