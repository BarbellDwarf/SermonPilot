import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ sermons: vi.fn() }));

vi.mock("./client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client")>();
  return {
    ...actual,
    isLive: true,
    api: { ...actual.api, sermons: api.sermons },
  };
});

import { useLibrarySermons, type LibraryStateFilter } from "./hooks";

const clients: QueryClient[] = [];

function createWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

const sermon = {
  id: "s-1",
  title: "Sample Teaching",
  speaker: "Speaker A",
  date: "2026-09-06",
  duration: "42:10",
  series: "Sample Series",
  status: "rendered",
  edit_status: "pending_review",
  upload_status: null,
  plan_status: "pending_review",
};

afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
  vi.clearAllMocks();
});

describe("useLibrarySermons state filter", () => {
  it("sends the lifecycle state to the sermons API", async () => {
    api.sermons.mockResolvedValue({ items: [sermon], total: 120, counts: { needs_review: 120 } });
    const { result } = renderHook(() => useLibrarySermons("", "date", "needs_review"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(api.sermons).toHaveBeenCalledWith(
      expect.objectContaining({ state: "needs_review", limit: 50 }),
    );
  });

  it("omits the state parameter for all and resets paging when it changes", async () => {
    api.sermons.mockResolvedValue({ items: [sermon], total: 120, counts: { needs_review: 120 } });
    const { result, rerender } = renderHook(
      ({ state }: { state: LibraryStateFilter }) => useLibrarySermons("", "date", state),
      { initialProps: { state: "needs_review" as LibraryStateFilter }, wrapper: createWrapper() },
    );
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    result.current.loadMore();
    await waitFor(() => expect(api.sermons).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 100 })));

    rerender({ state: "all" });
    await waitFor(() =>
      expect(api.sermons).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 50 })),
    );
    const lastCall = api.sermons.mock.calls[api.sermons.mock.calls.length - 1]?.[0] as Record<
      string,
      unknown
    >;
    expect(lastCall.state).toBeUndefined();
  });
});
