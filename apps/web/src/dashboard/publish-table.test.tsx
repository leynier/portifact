// @vitest-environment happy-dom

import type * as Ui from "@portifact/ui";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

// What the review draws, counted: every table row, and what the progress bar said each time.
const drawn = vi.hoisted(() => ({ rows: 0, progress: [] as string[] }));
vi.mock("@portifact/ui", async (original) => {
  const ui = await original<typeof Ui>();
  return {
    ...ui,
    TableRow: (props: ComponentProps<typeof Ui.TableRow>) => {
      drawn.rows += 1;
      return <ui.TableRow {...props} />;
    },
    ProgressBar: (props: ComponentProps<typeof Ui.ProgressBar>) => {
      drawn.progress.push(String(props.valueText));
      return <ui.ProgressBar {...props} />;
    },
  };
});

import { activateLocale, createI18n } from "./i18n/i18n.ts";
import { fakeServer, renderDashboard } from "./test-support.tsx";

afterEach(cleanup);

const FILES = 40;

async function reviewOf(i18n = createI18n()) {
  const server = fakeServer([]);
  renderDashboard("/publish", server, { i18n });
  const input = await screen.findByLabelText("Choose files");
  const files = Array.from(
    { length: FILES },
    (_, index) => new File([`page ${index}`], index === 0 ? "index.html" : `page-${index}.html`),
  );
  Object.defineProperty(input, "files", { value: files, configurable: true });
  fireEvent.change(input);
  await screen.findByRole("heading", { name: "Review before publishing" });
  return server;
}

describe("the file table of the publish review", () => {
  it("is not drawn again while the upload's progress is", async () => {
    const server = await reviewOf();
    expect(screen.getAllByRole("row")).toHaveLength(FILES + 1);
    drawn.rows = 0;
    drawn.progress = [];
    // One file waits in storage while the others arrive, so the page shows the upload half done.
    const release = server.storage.hold();
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(server.storage.puts).toHaveLength(FILES - 1));
    await waitFor(() => expect(new Set(drawn.progress).size).toBeGreaterThan(1));
    expect(screen.getAllByRole("row")).toHaveLength(FILES + 1);
    release();
    await waitFor(() => expect(server.uploads[0]?.state).toBe("committed"));
    expect(drawn.rows).toBe(0);
  });

  it("follows a language change in the middle of an upload", async () => {
    const i18n = createI18n();
    const server = await reviewOf(i18n);
    server.storage.hold();
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await screen.findByRole("progressbar");
    const before = screen.getAllByRole("columnheader").map((cell) => cell.textContent);
    await act(() => activateLocale(i18n, "es"));
    const after = screen.getAllByRole("columnheader").map((cell) => cell.textContent);
    expect(after).toHaveLength(before.length);
    expect(after).not.toEqual(before);
  });
});
