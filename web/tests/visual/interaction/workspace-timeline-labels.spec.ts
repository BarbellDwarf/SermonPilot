import { expect, test } from "@playwright/test";

test("timeline time labels stay clear of the trim handles", async ({ page }) => {
  await page.goto("/teaching/s-01");
  await expect(page.getByTestId("timeline")).toBeVisible();

  const result = await page.evaluate(() => {
    const timeline = document.querySelector('[data-testid="timeline"]');
    if (!timeline) return { labels: 0, handles: 0, overlaps: [] as string[] };

    const labels = [...timeline.querySelectorAll("span")]
      .filter((element) => {
        if (element.closest("button") || element.closest(".sr-only")) return false;
        return /^\d{1,2}:\d{2}/.test((element.textContent ?? "").trim());
      })
      .map((element) => ({
        text: (element.textContent ?? "").trim(),
        rect: element.getBoundingClientRect(),
      }));

    const handles = [...timeline.querySelectorAll('[data-testid^="timeline-handle-"], [data-testid^="timeline-detail-handle-"]')]
      .map((element) => ({
        id: element.getAttribute("data-testid"),
        rect: element.getBoundingClientRect(),
      }));

    const overlaps: string[] = [];
    for (const label of labels) {
      for (const handle of handles) {
        const width = Math.min(label.rect.right, handle.rect.right) - Math.max(label.rect.left, handle.rect.left);
        const height = Math.min(label.rect.bottom, handle.rect.bottom) - Math.max(label.rect.top, handle.rect.top);
        if (width > 0 && height > 0) overlaps.push(`${label.text} x ${handle.id}`);
      }
    }
    return { labels: labels.length, handles: handles.length, overlaps };
  });

  expect(result.labels).toBeGreaterThan(0);
  expect(result.handles).toBeGreaterThan(0);
  expect(result.overlaps).toEqual([]);
});
