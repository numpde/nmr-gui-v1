// @vitest-environment jsdom
import {
  StrictMode,
  Suspense,
  startTransition,
  useState
} from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  importClientSigningJson as importClientSigningJsonImpl,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import type {
  RememberedSigningCredentialStore
} from "../../../src/auth/remembered-signing-credential";
import {
  CLIENT_SIGNING_JSON
} from "../helpers/client-signing-credential";
import { Workspace } from "../helpers/workspace-ports";

beforeEach(() => localStorage.setItem("nmr-gui:welcome-shown-at", String(Date.now())));

const RUNTIME_CONFIG = {
  nmrApiOrigin: "https://api.example.test"
};

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function credentialStore() {
  const remember = vi.fn<RememberedSigningCredentialStore["remember"]>(
    async () => ({
      kind: "applied",
      snapshot: { revision: 1, credentials: [] }
    })
  );
  const remove = vi.fn<RememberedSigningCredentialStore["remove"]>(
    async () => ({
      kind: "applied" as const,
      snapshot: { revision: 1, credentials: [] }
    })
  );
  const port: RememberedSigningCredentialStore = {
    read: vi.fn(async () => ({ revision: 0, credentials: [] })),
    remember,
    remove
  };
  return { port, remember, remove };
}

afterEach(() => { cleanup(); localStorage.removeItem("nmr-gui:welcome-shown-at"); });

describe("Workspace Strict Mode lifecycle", () => {
  it("keeps credential import operational after the Effect lifecycle probe", async () => {
    const user = userEvent.setup();
    const importClientSigningJson = vi.fn(importClientSigningJsonImpl);
    const store = credentialStore();
    render(
      <StrictMode>
        <Workspace
          runtimeConfig={RUNTIME_CONFIG}
          workspacePorts={{
            importClientSigningJson,
            rememberedSigningCredentialStore: store.port
          }}
        />
      </StrictMode>
    );

    const draft = screen.getByLabelText("Use a credential");
    fireEvent.change(draft, { target: { value: "editable draft" } });
    expect((draft as HTMLTextAreaElement).value).toBe("editable draft");
    expect(store.remove).not.toHaveBeenCalled();

    fireEvent.change(draft, { target: { value: CLIENT_SIGNING_JSON } });
    await user.click(screen.getByRole("button", {
      name: "Import"
    }));

    await waitFor(() => expect(importClientSigningJson).toHaveBeenCalledOnce());
    expect(importClientSigningJson).toHaveBeenCalledWith(CLIENT_SIGNING_JSON);
    await screen.findByRole("button", { name: "Show projects for principal:user:test-user" });
    await waitFor(() => expect(store.remember).toHaveBeenCalledOnce());
    const replaceCredential = screen.getByRole("button", { name: "Add credential" });
    await waitFor(() => expect(document.activeElement).toBe(replaceCredential));

    await user.click(replaceCredential);
    const replacementDraft = screen.getByLabelText("Use a credential");
    await waitFor(() => expect(document.activeElement).toBe(replacementDraft));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByRole("button", { name: "Add credential" })).toBeTruthy();
    expect(importClientSigningJson).toHaveBeenCalledOnce();
    expect(store.remember).toHaveBeenCalledOnce();
  });

  it("keeps speculative capabilities inert until their render commits", async () => {
    const user = userEvent.setup();
    const imported = await importClientSigningJsonImpl(CLIENT_SIGNING_JSON);
    const pendingImport = deferred<ImportedSigningCredential>();
    const suspendedRender = deferred<void>();
    const storeA = credentialStore();
    const storeB = credentialStore();
    const importA = vi.fn(() => pendingImport.promise);
    const importB = vi.fn(async () => imported);
    let releaseSuspension = false;
    let renderedCandidateB = false;
    let renderCandidateB!: () => void;

    function SuspendCandidate({ candidate }: { candidate: "a" | "b" }) {
      if (candidate === "b" && !releaseSuspension) {
        renderedCandidateB = true;
        throw suspendedRender.promise;
      }
      return null;
    }

    function Harness() {
      const [candidate, setCandidate] = useState<"a" | "b">("a");
      renderCandidateB = () => {
        startTransition(() => setCandidate("b"));
      };
      const workspacePorts = candidate === "a"
        ? {
            importClientSigningJson: importA,
            rememberedSigningCredentialStore: storeA.port
          }
        : {
            importClientSigningJson: importB,
            rememberedSigningCredentialStore: storeB.port
          };
      return (
        <Suspense fallback={<p>Suspended candidate</p>}>
          <Workspace
            runtimeConfig={RUNTIME_CONFIG}
            workspacePorts={workspacePorts}
          />
          <output aria-label="Committed capability set">{candidate}</output>
          <SuspendCandidate candidate={candidate} />
        </Suspense>
      );
    }

    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Use a credential"), {
      target: { value: CLIENT_SIGNING_JSON }
    });
    await user.click(screen.getByRole("button", {
      name: "Import"
    }));
    expect(importA).toHaveBeenCalledOnce();

    act(() => renderCandidateB());
    await waitFor(() => expect(renderedCandidateB).toBe(true));
    expect(screen.getByLabelText("Committed capability set").textContent)
      .toBe("a");

    await act(async () => {
      pendingImport.resolve(imported);
      await pendingImport.promise;
    });
    await screen.findByRole("button", { name: "Show projects for principal:user:test-user" });
    await waitFor(() => expect(storeA.remember).toHaveBeenCalledOnce());
    expect(storeB.remember).not.toHaveBeenCalled();
    expect(importB).not.toHaveBeenCalled();

    releaseSuspension = true;
    await act(async () => {
      suspendedRender.resolve();
      await suspendedRender.promise;
    });
    await waitFor(() => {
      expect(screen.getByLabelText("Committed capability set").textContent)
        .toBe("b");
    });

    await user.click(screen.getByRole("button", { name: "Add credential" }));
    fireEvent.change(screen.getByLabelText("Use a credential"), {
      target: { value: CLIENT_SIGNING_JSON }
    });
    await user.click(screen.getByRole("button", {
      name: "Import"
    }));

    await waitFor(() => expect(importB).toHaveBeenCalledOnce());
    expect(importA).toHaveBeenCalledOnce();
  });
});
