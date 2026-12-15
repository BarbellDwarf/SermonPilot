import { test, expect } from "@playwright/test";

test("desktop details open first with title and speaker fields", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop only");
  await page.goto("/teaching/s-01");
  const details = page.getByRole("tabpanel", { name: "Details" });
  await expect(details).toBeVisible();
  await expect(details.getByRole("textbox", { name: "Title", exact: true })).toBeVisible();
  await expect(details.getByLabel("Speaker")).toBeVisible();
  await expect(details.getByRole("button", { name: "Save details" })).toBeVisible();
});

test("details stay editable at the 1024 boundary", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop only");
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto("/teaching/s-01");
  await expect(page.getByRole("tablist")).toBeVisible();
  const details = page.getByRole("tabpanel", { name: "Details" });
  await expect(details.getByRole("textbox", { name: "Title", exact: true })).toBeVisible();
  await expect(details.getByRole("button", { name: "Save details" })).toBeVisible();
});

test("keeps an unsaved details draft across the 1440 to 768 layout switch", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop only");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/teaching/s-01");
  const details = page.getByRole("tabpanel", { name: "Details" });
  await details.getByRole("textbox", { name: "Title", exact: true }).fill("Unsaved draft title");
  await details.getByRole("textbox", { name: "Speaker", exact: true }).fill("Unsaved draft speaker");

  await page.setViewportSize({ width: 768, height: 1024 });
  const accordion = page.getByTestId("workspace-accordion-details");
  await expect(accordion).toBeVisible();
  if (!(await accordion.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await accordion.locator("summary").click();
  }
  await expect(accordion.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Unsaved draft title");
  await expect(accordion.getByRole("textbox", { name: "Speaker", exact: true })).toHaveValue("Unsaved draft speaker");

  await page.setViewportSize({ width: 1440, height: 900 });
  const editable = page.getByRole("tabpanel", { name: "Details" });
  await expect(editable.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Unsaved draft title");
  await expect(editable.getByRole("textbox", { name: "Speaker", exact: true })).toHaveValue("Unsaved draft speaker");
});

test("tablet and mobile details are editable and send-back traps focus", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "desktop", "below 1024 only");
  await page.goto("/teaching/s-01");
  const details = page.getByTestId("workspace-accordion-details");
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await details.locator("summary").click();
  }
  await expect(details.getByRole("textbox", { name: "Title", exact: true })).toBeVisible();
  await expect(details.getByRole("textbox", { name: "Speaker", exact: true })).toHaveValue("Speaker A");
  const sendBack = page.getByTestId("approval-bar").getByRole("button", { name: "Send back with note" });
  await sendBack.click();
  const dialog = page.getByRole("dialog", { name: "Send back with note" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Note")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(sendBack).toBeFocused();
});
