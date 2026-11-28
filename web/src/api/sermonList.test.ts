import { afterEach, describe, expect, it, vi } from "vitest";

function jsonResponse(body: unknown, status: number): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    clone() {
      return this;
    },
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("sermons list request", () => {
  it("omits an empty search and an all-state filter from the query string", async () => {
    vi.stubEnv("VITE_API_MODE", "live");
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      jsonResponse({ items: [], total: 0, counts: {} }, 200),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();
    const { api } = await import("./client");

    await api.sermons({ search: undefined, state: undefined, sort: "date", limit: 50 });

    expect(fetchMock.mock.calls[0][0]).toBe("/api/sermons?sort=date&limit=50");
  });

  it("sends the lifecycle state as the state query parameter", async () => {
    vi.stubEnv("VITE_API_MODE", "live");
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      jsonResponse({ items: [], total: 0, counts: {} }, 200),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();
    const { api } = await import("./client");

    await api.sermons({ state: "needs_review", sort: "date", limit: 50 });

    expect(fetchMock.mock.calls[0][0]).toBe("/api/sermons?state=needs_review&sort=date&limit=50");
  });
});
