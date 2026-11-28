import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LibrarySermon } from "../mock/data";
import { lifecycleOfSermon } from "../api/hooks";
import { lifecycleCounts, type LifecycleCounts } from "../utils/lifecycle";

const mocks = vi.hoisted(() => ({ sermons: vi.fn() }));

vi.mock("../api/hooks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/hooks")>();
  return { ...actual, useLibrarySermons: (...args: unknown[]) => mocks.sermons(...args) };
});

vi.mock("../api/client", () => ({
  isLive: false,
  api: {},
  filesApi: {},
  mediaApi: {},
  mediaStreamUrl: (id: string, kind: string) => `/api/media/${id}/${kind}`,
}));

import { Library } from "./Library";

function countsOf(items: LibrarySermon[]): LifecycleCounts {
  const counts = lifecycleCounts([]);
  for (const item of items) counts[lifecycleOfSermon(item)] += 1;
  counts.total = items.length;
  return counts;
}

const rows: LibrarySermon[] = [
  {
    id: "s-1",
    title: "Sample Teaching 1",
    speaker: "Speaker A",
    date: "2026-09-06",
    duration: "42:10",
    series: "Sample Series",
    status: "processed",
  },
  {
    id: "s-2",
    title: "Sample Teaching 2",
    speaker: "Speaker B",
    date: "2026-09-05",
    duration: "38:44",
    series: "Sample Series",
    status: "draft",
  },
  {
    id: "s-3",
    title: "Sample Teaching 3",
    speaker: "Speaker C",
    date: "2026-09-04",
    duration: "51:02",
    series: "Sample Series",
    status: "rendered",
  },
];

function libraryData(items: LibrarySermon[] = rows) {
  return {
    items,
    isLoading: false,
    error: null as string | null,
    retry: vi.fn(),
    total: items.length,
    hasMore: false,
    isLoadingMore: false,
    loadMore: vi.fn(),
    counts: countsOf(items),
  };
}

function renderLibrary(entry = "/library") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="/library"
          element={
            <>
              <Library />
              <LocationProbe />
            </>
          }
        />
        <Route path="/teaching/:id" element={<p>teaching detail</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location-search">{location.search}</output>;
}

beforeEach(() => {
  mocks.sermons.mockReturnValue(libraryData());
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:sample"),
  });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});

describe("Library rows", () => {
  it("renders one compact row per teaching with no per-row preview buttons", () => {
    renderLibrary();

    expect(screen.getAllByTestId(/^library-row-/)).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
    expect(screen.getAllByRole("link", { name: /^Open Sample Teaching/ })).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: /^Actions for Sample Teaching/ })).toHaveLength(3);
    expect(screen.getByText("Speaker A · Sep 6, 2026")).toBeTruthy();
  });

  it("renders only the loaded page, not every matching row, at scale", () => {
    const page = Array.from({ length: 50 }, (_, i) => ({
      ...rows[0],
      id: `s-page-${i}`,
      title: `Teaching ${i}`,
    }));
    mocks.sermons.mockReturnValue({
      ...libraryData(page),
      total: 10000,
      hasMore: true,
    });
    const { container } = renderLibrary();

    expect(screen.getAllByTestId(/^library-row-/)).toHaveLength(50);
    expect(screen.getByText("50 of 50 loaded")).toBeTruthy();
    expect(container.querySelectorAll("*").length).toBeLessThan(2000);
  });

  it("opens the teaching from a row click", async () => {
    const user = userEvent.setup();
    renderLibrary();

    await user.click(screen.getByRole("link", { name: /^Open Sample Teaching 1/ }));
    expect(screen.getByText("teaching detail")).toBeTruthy();
  });

  it("renders markup in a title as text, never as DOM", () => {
    const hostile = '<script>window.__pwned = 1</script><img src=x onerror="alert(1)">';
    mocks.sermons.mockReturnValue(
      libraryData([{ ...rows[0], id: "s-hostile", title: hostile }]),
    );
    const { container } = renderLibrary();

    expect(screen.getByText(hostile)).toBeTruthy();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it("keeps open and preview inside the row overflow menu", async () => {
    const user = userEvent.setup();
    renderLibrary();

    await user.click(screen.getByTestId("library-actions-s-1"));
    const menu = screen.getByRole("menu", { name: "Actions for Sample Teaching 1" });
    expect(within(menu).getByRole("menuitem", { name: "Open teaching" })).toBeTruthy();

    await user.click(within(menu).getByRole("menuitem", { name: "Preview" }));
    expect(screen.getByText("Preview available in the live console.")).toBeTruthy();

    await user.click(screen.getByTestId("library-actions-s-1"));
    await user.click(screen.getByRole("menuitem", { name: "Hide preview" }));
    expect(screen.queryByText("Preview available in the live console.")).toBeNull();
  });
});

describe("Library toolbar", () => {
  it("keeps search, status, and sort visible while moving export and clear into the overflow", async () => {
    const user = userEvent.setup();
    renderLibrary();

    expect(screen.getByLabelText("Search teachings")).toBeTruthy();
    expect(screen.getByLabelText("Filter by status")).toBeTruthy();
    expect(screen.getByLabelText("Sort teachings")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();

    await user.type(screen.getByLabelText("Search teachings"), "Sample Teaching 1");
    await user.selectOptions(screen.getByLabelText("Filter by status"), "published");
    await user.click(screen.getByTestId("library-toolbar-menu"));
    const menu = screen.getByRole("menu", { name: "Library actions" });
    expect(within(menu).getByRole("menuitem", { name: "Export CSV" })).toBeTruthy();

    await user.click(within(menu).getByRole("menuitem", { name: "Clear filters" }));
    expect((screen.getByLabelText("Search teachings") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Filter by status") as HTMLSelectElement).value).toBe("all");
  });

  it("exports the visible rows from the toolbar overflow", async () => {
    const user = userEvent.setup();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderLibrary();

    await user.click(screen.getByTestId("library-toolbar-menu"));
    await user.click(screen.getByRole("menuitem", { name: "Export CSV" }));

    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:sample");
    click.mockRestore();
  });
});

describe("Library lifecycle", () => {
  const cases: [string, LibrarySermon, string][] = [
    ["needs_review", { ...rows[0], id: "s-needs", status: "rendered", edit_status: "pending_review" }, "Needs review"],
    ["ready", { ...rows[0], id: "s-ready", status: "rendered", edit_status: "rendered" }, "Ready to publish"],
    ["processing", { ...rows[0], id: "s-processing", status: "draft", edit_status: "applied" }, "Processing"],
    ["failed", { ...rows[0], id: "s-failed", status: "failed", edit_status: "failed" }, "Failed"],
    ["draft", { ...rows[0], id: "s-draft", status: "draft", edit_status: "draft" }, "Draft"],
    ["published", { ...rows[0], id: "s-published", status: "processed", edit_status: "uploaded" }, "Published"],
  ];

  it("filters by each of the six lifecycle states and shows that label", async () => {
    const user = userEvent.setup();
    mocks.sermons.mockReturnValue(libraryData(cases.map(([, item]) => item)));
    renderLibrary();

    expect(screen.getAllByTestId(/^library-row-/)).toHaveLength(6);
    expect(screen.getByRole("option", { name: "All (6)" })).toBeTruthy();

    for (const [state, item, label] of cases) {
      await user.selectOptions(screen.getByLabelText("Filter by status"), state);
      expect(screen.getAllByTestId(/^library-row-/)).toHaveLength(1);
      const row = screen.getByTestId(`library-row-${item.id}`);
      expect(within(row).getByText(label)).toBeTruthy();
      expect(screen.getByRole("option", { name: `${state === "draft" ? "Drafts" : label} (1)` })).toBeTruthy();
    }
  });
});

describe("Library URL state", () => {
  it("restores search, lifecycle and sort from the URL", () => {
    renderLibrary("/library?q=Sample%202&state=failed&sort=title");

    expect((screen.getByLabelText("Search teachings") as HTMLInputElement).value).toBe("Sample 2");
    expect((screen.getByLabelText("Filter by status") as HTMLSelectElement).value).toBe("failed");
    expect((screen.getByLabelText("Sort teachings") as HTMLSelectElement).value).toBe("title");
    expect(mocks.sermons).toHaveBeenLastCalledWith("Sample 2", "title", "failed");
  });

  it("writes search, lifecycle and sort back to the URL and clears them", async () => {
    const user = userEvent.setup();
    renderLibrary();

    await user.type(screen.getByLabelText("Search teachings"), "Sample");
    await user.selectOptions(screen.getByLabelText("Filter by status"), "failed");
    await user.selectOptions(screen.getByLabelText("Sort teachings"), "title");
    expect(mocks.sermons).toHaveBeenLastCalledWith("Sample", "title", "failed");
    const search = screen.getByTestId("location-search").textContent ?? "";
    expect(search).toContain("q=Sample");
    expect(search).toContain("state=failed");
    expect(search).toContain("sort=title");

    await user.click(screen.getByTestId("library-toolbar-menu"));
    await user.click(screen.getByRole("menuitem", { name: "Clear filters" }));
    expect(screen.getByTestId("location-search").textContent).toBe("");
  });

  it("ignores unknown URL values and falls back to the defaults", () => {
    renderLibrary("/library?state=mystery&sort=nope");

    expect((screen.getByLabelText("Filter by status") as HTMLSelectElement).value).toBe("all");
    expect((screen.getByLabelText("Sort teachings") as HTMLSelectElement).value).toBe("date");
  });

  it("opens the mobile filter sheet and applies its values", async () => {
    const user = userEvent.setup();
    renderLibrary();
    const sheet = screen.getByTestId("library-filters-sheet") as HTMLDialogElement;
    expect(sheet.open).toBe(false);

    await user.click(screen.getByTestId("library-filters-trigger"));
    expect(sheet.open).toBe(true);

    await user.selectOptions(screen.getByLabelText("Lifecycle"), "failed");
    expect(screen.getByTestId("location-search").textContent).toContain("state=failed");
    await user.click(within(sheet).getByRole("button", { name: "Close Filters" }));
    expect(sheet.open).toBe(false);
  });
});

describe("Library edge cases", () => {
  it("keeps long or missing values inside one ellipsized row", () => {
    const title =
      "A long teaching title that keeps going well past a hundred characters so the row has to clamp it cleanly without growing";
    const speaker = "A".repeat(40);
    mocks.sermons.mockReturnValue(
      libraryData([
        {
          ...rows[0],
          id: "s-edge",
          title,
          speaker,
          date: "",
          series: "",
          duration: "0:00",
        },
      ]),
    );
    const { container } = renderLibrary();
    const row = screen.getByTestId("library-row-s-edge");

    expect(screen.getByTitle(title)).toBeTruthy();
    expect(within(row).getByText("No series")).toBeTruthy();
    expect(within(row).getByText("0s")).toBeTruthy();
    expect(within(row).getByText(/· —/)).toBeTruthy();
    expect(row.querySelector(".truncate")).toBeTruthy();
    expect(row.querySelector(".line-clamp-2")).toBeNull();
    expect(container.querySelectorAll("p.truncate").length).toBe(0);
  });
});
