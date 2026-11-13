// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ColumnWorkspaceView } from "../../../src/features/workspace/ColumnWorkspace";
import type { runUploadCreate as runUploadCreatePort } from "../../../src/api/upload-transfer-api";
import { Workspace } from "../helpers/workspace-ports";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { stubFileTransfer } from "../helpers/file-transfer";

vi.mock("../../../src/features/workspace/upload-archive", () => ({ archiveUpload: async (file: File) => file }));
beforeEach(() => localStorage.setItem("nmr-gui:welcome-shown-at", String(Date.now())));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

it("keeps an Upload draft bound to its Project across workspace navigation", async () => {
  const user = userEvent.setup();
  const runUploadCreate = vi.fn<typeof runUploadCreatePort>(async () => ({ status: "unconfirmed", message: "Test stopped after reservation." }));
  render(<Workspace runtimeConfig={{ nmrApiOrigin: "https://api.example.test" }}
    view={ColumnWorkspaceView} workspacePorts={{ runUploadCreate }} />);
  await user.click(screen.getByLabelText("Use a credential"));
  await user.paste(CLIENT_SIGNING_JSON);
  await screen.findByRole("button", { name: "Show projects for principal:user:test-user" });
  stubFileTransfer();
  await user.click(screen.getByRole("button", { name: "Refresh projects" }));
  await user.click(await screen.findByRole("button", { name: "Select Project project:alpha" }));
  await user.click(screen.getByRole("button", { name: "Add upload" }));
  fireEvent.change(screen.getByLabelText("Choose file to upload"), {
    target: { files: [new File(["spectrum"], "draft.zip", { type: "application/zip" })] }
  });
  fireEvent.change(screen.getByRole("textbox", { name: "New Upload description" }), {
    target: { value: "Unsent spectrum" }
  });
  await screen.findByText("draft.zip");
  await user.click(screen.getByRole("button", { name: "Select Project project:next" }));
  await user.click(screen.getByRole("button", { name: "Select Upload submission" }));
  expect(screen.getByText("draft.zip")).toBeTruthy();
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "New Upload description" }).value).toBe("Unsent spectrum");
  const submit = screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" });
  expect(submit.disabled).toBe(true);
  fireEvent.submit(submit.closest("form")!);
  expect(runUploadCreate).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Select Project project:alpha" }));
  await user.click(screen.getByRole("button", { name: "Select Upload submission" }));
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(false));
  await user.click(screen.getByRole("button", { name: "Upload file" }));
  await waitFor(() => expect(runUploadCreate).toHaveBeenCalledOnce());
  expect(runUploadCreate.mock.calls[0]?.[0]?.reservation.projectRef).toBe("project:alpha");
});
