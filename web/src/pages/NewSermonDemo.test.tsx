import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NewSermon } from "./NewSermon";
import { ToastHost } from "../components/toast";

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={["/new"]}
      >
        <NewSermon />
        <ToastHost />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("NewSermon demo mode", () => {
  it("browses the mock cloud fallback without a live API", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.selectOptions(screen.getByRole("combobox", { name: "Source" }), "cloud");
    await user.selectOptions(screen.getByLabelText("Cloud remote"), "sermons-drive");
    expect(await screen.findByText("sample-sermon.mp3")).toBeTruthy();
  });

  it("keeps a real demo file name local and never reports a queued job", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    const file = new File(["audio-bytes"], "real-sermon.mp3", { type: "audio/mpeg" });
    await user.upload(screen.getByLabelText("Choose a teaching file"), file);
    expect(screen.getByLabelText("Selection summary").textContent).toContain(
      "Upload · real-sermon.mp3",
    );
    expect(screen.getByText(/Demo only: the file name is shown/)).toBeTruthy();
    expect(screen.getByLabelText("Selection summary").textContent).toContain("Demo preview");
    expect(screen.getByLabelText("Selection summary").textContent).not.toContain(
      "sample-sermon-upload.mp3",
    );

    await user.type(screen.getByLabelText("Title (required)"), "Sample Title");
    await user.type(screen.getByRole("combobox", { name: "Speaker" }), "Sample Speaker");
    fireEvent.change(screen.getByLabelText("Date (required)"), {
      target: { value: "2026-09-22" },
    });

    const submit = screen.getByRole("button", { name: "Start processing" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    await user.click(submit);

    const toast = await screen.findByText(/nothing was sent/);
    expect(toast.textContent).not.toContain("queued");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
