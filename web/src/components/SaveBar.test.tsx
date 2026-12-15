import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaveBar } from "./ui";

afterEach(() => {
  vi.useRealTimers();
});

describe("SaveBar", () => {
  it("renders no surface for a clean section", () => {
    render(<SaveBar dirty={false} onSave={() => {}} label="Save audio settings" />);

    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    expect(screen.queryByText("Saved.")).toBeNull();
    expect(screen.queryByText("No unsaved changes.")).toBeNull();
  });

  it("uses a named secondary action while dirty", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    render(<SaveBar dirty onSave={onSave} label="Save audio settings" />);

    const button = screen.getByRole("button", { name: "Save audio settings" });
    expect(button.className).toContain("bg-raised");
    expect(button.className).not.toContain("bg-accent");
    await user.click(button);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("moves focus to the Saved status after a save", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <SaveBar dirty onSave={() => {}} label="Save audio settings" />,
    );

    await user.click(screen.getByRole("button", { name: "Save audio settings" }));
    rerender(<SaveBar dirty={false} onSave={() => {}} label="Save audio settings" />);

    expect(document.activeElement).toBe(screen.getByText("Saved."));
  });

  it("keeps focus on the Saved status after the visible bar clears", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <SaveBar dirty onSave={() => {}} label="Save audio settings" />,
    );

    act(() => {
      screen.getByRole("button", { name: "Save audio settings" }).click();
    });
    rerender(<SaveBar dirty={false} onSave={() => {}} label="Save audio settings" />);
    const status = screen.getByText("Saved.");
    expect(document.activeElement).toBe(status);

    act(() => vi.advanceTimersByTime(3000));
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    expect(screen.getByText("Saved.")).toBe(status);
    expect(document.activeElement).toBe(status);
  });
});
