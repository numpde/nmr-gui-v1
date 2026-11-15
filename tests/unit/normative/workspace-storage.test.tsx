// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  importClientSigningJson
} from "../../../src/auth/client-signing-credential";
import type {
  RememberedSigningCredential,
  RememberedSigningCredentialIdentity,
  RememberedSigningCredentialStore
} from "../../../src/auth/remembered-signing-credential";
import {
  CLIENT_SIGNING_CREDENTIAL_ID as CREDENTIAL_ID,
  CLIENT_SIGNING_JSON as CREDENTIAL_JSON,
  CLIENT_SIGNING_PRIVATE_KEY_PEM as PRIVATE_KEY_PEM,
  credentialRef
} from "../helpers/client-signing-credential";
import {
  testWorkspacePorts,
  Workspace
} from "../helpers/workspace-ports";
import { ColumnWorkspaceApplication } from "../../../src/column-bootstrap";

const RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};
const OTHER_CREDENTIAL_ID = credentialRef("credential:user:key:v1:51375897995b2e790bddd7dc18a1da4da2d987748d174e0b3408846c6c2e9264");

describe("Workspace credential storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("nmr-gui:welcome-shown-at", String(Date.now()));
    vi.restoreAllMocks();
  });

  afterEach(cleanup);

  it("retains a user added in the column workspace across reload", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    const releaseRemember = pauseNextReplacement(store);
    const basePorts = testWorkspacePorts();
    const runProjectList = vi.fn(basePorts.runProjectList);
    const workspacePorts = Object.freeze({
      ...basePorts,
      runProjectList,
      rememberedSigningCredentialStore: store.port
    });
    const view = render(
      <ColumnWorkspaceApplication
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={workspacePorts}
      />
    );

    await user.click(screen.getByLabelText("Use a credential"));
    await user.paste(CREDENTIAL_JSON);
    const addedUserCard = await screen.findByRole<HTMLButtonElement>(
      "button",
      { name: "Show projects for principal:user:test-user" }
    );
    const users = screen.getByRole("region", { name: "Credentials" });
    expect(within(users).queryByRole("status")).toBeNull();
    expect(addedUserCard.disabled).toBe(false);
    releaseRemember();
    await waitFor(() => expect(store.current()).not.toBeNull());

    view.unmount();
    render(
      <ColumnWorkspaceApplication
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={workspacePorts}
      />
    );

    const restoredUserCard = await screen.findByRole<HTMLButtonElement>(
      "button",
      { name: "Show projects for principal:user:test-user" }
    );
    expect(restoredUserCard.getAttribute("aria-pressed")).toBe("false");
    expect(restoredUserCard.closest("article")?.hasAttribute("aria-current")).toBe(false);
    expect(screen.getByLabelText("Use a credential")).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
    expect(runProjectList).not.toHaveBeenCalled();
    const readsBeforeWindowFocus = store.port.read.mock.calls.length;
    fireEvent.focus(window);
    await waitFor(() => expect(store.port.read).toHaveBeenCalledTimes(readsBeforeWindowFocus + 1));
    expect(restoredUserCard.getAttribute("aria-pressed")).toBe("false");
    expect(runProjectList).not.toHaveBeenCalled();
    await user.click(restoredUserCard);
    await waitFor(() => expect(runProjectList).toHaveBeenCalledOnce());
    expect(restoredUserCard.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByLabelText("Use a credential")).toBeNull();
    expect(await screen.findByRole("button", { name: "Select Project project:alpha" })).toBeTruthy();
  });

  it("keeps an added column user visible when browser retention fails", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    store.port.remember.mockRejectedValueOnce(new Error("storage unavailable"));
    const workspacePorts = Object.freeze({
      ...testWorkspacePorts(),
      rememberedSigningCredentialStore: store.port
    });
    render(
      <ColumnWorkspaceApplication
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={workspacePorts}
      />
    );

    await user.click(screen.getByLabelText("Use a credential"));
    await user.paste(CREDENTIAL_JSON);

    expect(await screen.findByLabelText("principal:user:test-user")).toBeTruthy();
    const notifications = await screen.findByRole("region", {
      name: "Notifications"
    });
    expect(within(notifications).getByText(
      /browser retention could not be confirmed/
    )).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Credentials" }))
      .queryByRole("alert")).toBeNull();
    expect(store.current()).toBeNull();
    await user.click(screen.getByRole("button", {
      name: "Retry saving principal:user:test-user"
    }));
    await waitFor(() => expect(store.current()).not.toBeNull());
  });

  it("offers saved users for explicit activation without selecting one on restore", async () => {
    const credential = await importClientSigningJson(CREDENTIAL_JSON);
    const store = memoryCredentialStore();
    await store.externalReplace(0, [
      { apiOrigin: RUNTIME_CONFIG.nmrApiOrigin, credential },
      { apiOrigin: RUNTIME_CONFIG.nmrApiOrigin, credential: otherUserCredential(credential) }
    ]);
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ rememberedSigningCredentialStore: store.port }} />);
    for (const principal of ["principal:user:test-user", "principal:user:other-user"]) {
      const card = await screen.findByRole("button", { name: `Show projects for ${principal}` });
      expect(card.getAttribute("aria-pressed")).toBe("false");
    }
    expect(screen.queryByRole("button", { name: "Select Project project:alpha" })).toBeNull();
  });

  it("loads projects after activating a remembered column user", async () => {
    const user = userEvent.setup();
    const imported = await importClientSigningJson(CREDENTIAL_JSON);
    const store = memoryCredentialStore();
    await store.externalReplace(0, [
      { apiOrigin: RUNTIME_CONFIG.nmrApiOrigin, credential: imported },
      {
        apiOrigin: RUNTIME_CONFIG.nmrApiOrigin,
        credential: otherUserCredential(imported)
      }
    ]);
    const basePorts = testWorkspacePorts();
    const runProjectList = vi.fn(basePorts.runProjectList);
    const signSigningMaterial = vi.fn(basePorts.signSigningMaterial);
    render(
      <ColumnWorkspaceApplication
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={Object.freeze({
          ...basePorts,
          rememberedSigningCredentialStore: store.port,
          runProjectList,
          signSigningMaterial
        })}
      />
    );

    const rememberedUserCard = await screen.findByRole<HTMLButtonElement>(
      "button", { name: "Show projects for principal:user:other-user" }
    );
    const usersColumn = screen.getByRole("region", { name: "Credentials" });
    const userOrder = () => within(usersColumn).getAllByRole("button", {
      name: /^Show projects for /
    }).map((button) => button.getAttribute("aria-label"));
    const initialUserOrder = userOrder();
    await user.click(rememberedUserCard);

    await waitFor(() => expect(runProjectList).toHaveBeenCalledOnce());
    expect(signSigningMaterial).toHaveBeenCalledWith(
      expect.objectContaining({ credentialId: OTHER_CREDENTIAL_ID }),
      expect.anything()
    );
    expect(userOrder()).toEqual(initialUserOrder);
    expect(rememberedUserCard.getAttribute("aria-pressed")).toBe("true");
    expect(await screen.findByRole("button", { name: "Select Project project:alpha" })).toBeTruthy();
  });

  // This covers several complete signed user/project transitions through the DOM.
  it("restores a remembered user's Project only after its fresh response", async () => {
    const user = userEvent.setup();
    const imported = await importClientSigningJson(CREDENTIAL_JSON);
    const store = memoryCredentialStore();
    await store.externalReplace(0, [
      { apiOrigin: RUNTIME_CONFIG.nmrApiOrigin, credential: imported },
      {
        apiOrigin: RUNTIME_CONFIG.nmrApiOrigin,
        credential: otherUserCredential(imported)
      }
    ]);
    const basePorts = testWorkspacePorts();
    let releaseReturn!: () => void;
    const returnGate = new Promise<void>((resolve) => {
      releaseReturn = resolve;
    });
    const runProjectList = vi.fn(async (...args: Parameters<
      typeof basePorts.runProjectList
    >) => {
      if (runProjectList.mock.calls.length === 3) await returnGate;
      return basePorts.runProjectList(...args);
    });
    const signSigningMaterial = vi.fn(basePorts.signSigningMaterial);
    render(
      <ColumnWorkspaceApplication
        runtimeConfig={RUNTIME_CONFIG}
        workspacePorts={{
          ...basePorts,
          rememberedSigningCredentialStore: store.port,
          runProjectList,
          signSigningMaterial
        }}
      />
    );

    await user.click(await screen.findByRole("button", {
      name: "Show projects for principal:user:test-user"
    }));
    await user.click(await screen.findByRole("button", {
      name: "Select Project project:next"
    }));
    await user.click(screen.getByRole("button", { name: "Add job" }));
    const firstUserDraft = screen.getByRole("textbox", { name: "New Job description" });
    await user.type(firstUserDraft, "First user's private draft");
    await user.click(screen.getByRole("button", {
      name: "Show projects for principal:user:other-user"
    }));
    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(2));
    expect(screen.queryByDisplayValue("First user's private draft")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add job" }));
    expect((screen.getByRole("textbox", { name: "New Job description" }) as HTMLTextAreaElement).value).toBe("");

    await user.click(screen.getByRole("button", {
      name: "Show projects for principal:user:test-user"
    }));
    await waitFor(() => expect(runProjectList).toHaveBeenCalledTimes(3));
    expect(screen.queryByRole("button", {
      name: "Select Project project:next"
    })).toBeNull();

    releaseReturn();
    const restored = await screen.findByRole("button", {
      name: "Select Project project:next"
    });
    await waitFor(() => expect(restored.getAttribute("aria-pressed")).toBe("true"));
    expect(signSigningMaterial).toHaveBeenLastCalledWith(
      expect.objectContaining({ credentialId: CREDENTIAL_ID }),
      expect.anything()
    );
  }, 15_000);

  it("retains only a non-extractable capability and keeps credential material out of localStorage", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ rememberedSigningCredentialStore: store.port }} />);
    await enterReadyCredential(user);
    await waitFor(() => expect(store.current()).not.toBeNull());
    expect(store.current()?.credential.signingKey.extractable).toBe(false);
    expect(Object.keys(store.current()!.credential).sort()).toEqual([
      "credentialId", "ignoredDocumentKeys", "principalRef", "publicKeyFingerprint", "signingKey"
    ]);
    expectNoCredentialMaterialInLocalStorage();
  });

  it("keeps the live credential when durable forgetting fails, then retries explicitly", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ rememberedSigningCredentialStore: store.port }} />);
    await enterReadyCredential(user);
    await waitFor(() => expect(store.current()).not.toBeNull());
    store.port.replace.mockRejectedValueOnce(new Error("storage denied"));
    await forget(user);
    await screen.findAllByText(/remains loaded/);
    expect(store.current()).not.toBeNull();
    expect(screen.getByRole("button", { name: "Show projects for principal:user:test-user" })).toBeTruthy();
    await forget(user);
    await waitFor(() => expect(store.current()).toBeNull());
    await screen.findByLabelText("Use a credential");
  });

  it("does not erase another tab's credential when forgetting a stale saved identity", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ rememberedSigningCredentialStore: store.port }} />);
    await enterReadyCredential(user);
    await waitFor(() => expect(store.current()).not.toBeNull());
    const durable = store.current()!;
    await store.externalReplace(store.snapshot().revision, { ...durable, credential: otherUserCredential(durable.credential) });
    await forget(user);
    await waitFor(() => expect(store.current()?.credential.credentialId).toBe(OTHER_CREDENTIAL_ID));
    await screen.findByRole("button", { name: "Show projects for principal:user:other-user" });
    expect(screen.queryByRole("button", { name: "Show projects for principal:user:test-user" })).toBeNull();
  });

  it("reconciles storage on focus without replacing the active signing authority", async () => {
    const user = userEvent.setup();
    const store = memoryCredentialStore();
    render(<Workspace runtimeConfig={RUNTIME_CONFIG} workspacePorts={{ rememberedSigningCredentialStore: store.port }} />);
    await enterReadyCredential(user);
    await waitFor(() => expect(store.current()).not.toBeNull());
    const durable = store.current()!;
    await store.externalReplace(store.snapshot().revision, { ...durable, credential: otherUserCredential(durable.credential) });
    const before = store.port.read.mock.calls.length;
    fireEvent.focus(window);
    await waitFor(() => expect(store.port.read.mock.calls.length).toBeGreaterThan(before));
    await screen.findByRole("button", { name: "Show projects for principal:user:other-user" });
    expect(screen.getByRole("button", { name: "Show projects for principal:user:test-user" }).getAttribute("aria-pressed")).toBe("true");
  });

});

function expectNoCredentialMaterialInLocalStorage(): void {
  expect(Object.keys(window.localStorage)).toEqual(["nmr-gui:welcome-shown-at"]);
  const stored = JSON.stringify(window.localStorage);
  expect(stored).not.toContain(CREDENTIAL_ID);
  expect(stored).not.toContain(PRIVATE_KEY_PEM);
  expect(stored).not.toContain(CREDENTIAL_JSON);
}

async function enterReadyCredential(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByLabelText("Use a credential"));
  await user.paste(CREDENTIAL_JSON);
  await screen.findByRole("button", { name: "Show projects for principal:user:test-user" });
}
async function forget(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Forget principal:user:test-user" }));
  await user.click(screen.getByRole("button", { name: "Confirm forget principal:user:test-user" }));
}

function memoryCredentialStore() {
  let snapshot = {
    revision: 0,
    credentials: []
  } as Awaited<ReturnType<RememberedSigningCredentialStore["read"]>>;
  async function replace(
    expectedRevision: number,
    remembered: RememberedSigningCredential |
      readonly RememberedSigningCredential[] |
      null
  ) {
    if (expectedRevision !== snapshot.revision) {
      return { kind: "conflict" as const, snapshot };
    }
    snapshot = {
      revision: snapshot.revision + 1,
      credentials: remembered === null
        ? []
        : Array.isArray(remembered) ? remembered : [remembered]
    };
    return { kind: "applied" as const, snapshot };
  }
  const port = {
    read: vi.fn(async () => snapshot),
    replace: vi.fn(replace),
    remember: vi.fn((revision: number, remembered: RememberedSigningCredential) => {
      const retained = snapshot.credentials.filter((candidate) =>
        candidate.apiOrigin !== remembered.apiOrigin ||
        candidate.credential.credentialId !== remembered.credential.credentialId ||
        candidate.credential.publicKeyFingerprint !==
          remembered.credential.publicKeyFingerprint
      );
      return port.replace(revision, [...retained, remembered]);
    }),
    remove: vi.fn((
      revision: number,
      identity: RememberedSigningCredentialIdentity
    ) => {
      const retained = snapshot.credentials.filter((remembered) =>
        remembered.apiOrigin !== identity.apiOrigin ||
        remembered.credential.credentialId !== identity.credentialId ||
        remembered.credential.publicKeyFingerprint !== identity.publicKeyFingerprint
      );
      return port.replace(revision, retained.length === 0 ? null : retained);
    })
  };
  return {
    port,
    current: () => snapshot.credentials[0] ?? null,
    all: () => snapshot.credentials,
    snapshot: () => snapshot,
    externalReplace: replace
  };
}

function pauseNextReplacement(
  store: ReturnType<typeof memoryCredentialStore>
): () => void {
  const replaceImmediately = store.port.replace.getMockImplementation();
  if (replaceImmediately === undefined) {
    throw new Error("Missing remembered-credential test store implementation.");
  }
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  store.port.replace.mockImplementationOnce(async (revision, remembered) => {
    await gate;
    return replaceImmediately(revision, remembered);
  });
  return release;
}

function otherUserCredential(
  credential: ImportedSigningCredential
): ImportedSigningCredential {
  return {
    ...credential,
    credentialId: OTHER_CREDENTIAL_ID,
    principalRef: "principal:user:other-user"
  };
}
