// @vitest-environment jsdom
import { act, fireEvent, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  importClientSigningJson
} from "../../../src/auth/client-signing-credential";
import { rememberedSigningCredentialIdentity } from "../../../src/auth/remembered-signing-credential";
import type {
  RememberedSigningCredentialSnapshot,
  RememberedSigningCredentialStore
} from "../../../src/auth/remembered-signing-credential";
import {
  useCredentialPersistence
} from "../../../src/features/workspace/credential-persistence";
import {
  CLIENT_SIGNING_JSON
} from "../helpers/client-signing-credential";

const API_ORIGIN = "https://api.example.test";
const ignoreDefinitiveFailure = () => undefined;

describe("credential persistence", () => {
  it("recognizes remembered credentials from another API origin", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const store = fixedStore({
      revision: 1,
      credentials: [{ apiOrigin: "https://other-api.example.test", credential }]
    });
    const { result } = renderHook(() => useCredentialPersistence({
      apiOrigin: API_ORIGIN,
      credential: null,
      store,
      onDefinitiveFailure: ignoreDefinitiveFailure
    }));

    await waitFor(() => expect(result.current.state.status).toBe("session-only"));
    expect(result.current.hasAnyRememberedCredentials).toBe(true);
  });

  it("keeps a sole saved credential available without putting it in use", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const store = fixedStore({
      revision: 1,
      credentials: [{ apiOrigin: API_ORIGIN, credential }]
    });
    const { result, rerender } = renderHook(() => useCredentialPersistence({
      apiOrigin: API_ORIGIN,
      credential: null,
      store,
      onDefinitiveFailure: ignoreDefinitiveFailure
    }));

    await waitFor(() => expect(result.current.state.status)
      .toBe("remembered-not-loaded"));
    expect(result.current.remembered).toBe(false);
    expect(result.current.browserValueRemembered).toBe(true);
    const rememberedCredentials = result.current.rememberedCredentials;
    rerender();
    expect(result.current.rememberedCredentials).toBe(rememberedCredentials);
  });

  it("projects checking immediately when the rendered origin changes", async () => {
    const initial = fixedStore({ revision: 0, credentials: [] });
    let resolveNextRead!: (
      snapshot: RememberedSigningCredentialSnapshot
    ) => void;
    const { result, rerender } = renderHook(
      ({ apiOrigin }) => useCredentialPersistence({
        apiOrigin,
        credential: null,
        store: initial,
        onDefinitiveFailure: ignoreDefinitiveFailure
      }),
      { initialProps: { apiOrigin: API_ORIGIN } }
    );
    await waitFor(() => expect(result.current.state.status)
      .toBe("session-only"));
    initial.read.mockImplementationOnce(() => new Promise((resolve) => {
      resolveNextRead = resolve;
    }));

    rerender({ apiOrigin: "https://other-api.example.test" });

    expect(result.current.state.status).toBe("checking");
    await waitFor(() => expect(initial.read).toHaveBeenCalledTimes(2));
    act(() => resolveNextRead({ revision: 0, credentials: [] }));
    await waitFor(() => expect(result.current.state.status)
      .toBe("session-only"));
  });

  it("uses the revision learned by a superseded serialized read", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    let resolveRead!: (
      snapshot: RememberedSigningCredentialSnapshot
    ) => void;
    const remove = vi.fn(async () => ({
      kind: "applied" as const,
      snapshot: { revision: 2, credentials: [] }
    }));
    const store = {
      read: vi.fn(() => new Promise<RememberedSigningCredentialSnapshot>(
        (resolve) => { resolveRead = resolve; }
      )),
      remember: vi.fn(),
      remove
    } satisfies RememberedSigningCredentialStore;
    const { result, rerender } = renderHook(
      ({ current }) => useCredentialPersistence({
        apiOrigin: API_ORIGIN,
        credential: current,
        store,
        onDefinitiveFailure: ignoreDefinitiveFailure
      }),
      { initialProps: { current: null as typeof credential | null } }
    );
    await waitFor(() => expect(store.read).toHaveBeenCalledOnce());

    rerender({ current: credential });
    const cleanup = result.current.removeRememberedCredential(rememberedSigningCredentialIdentity({ apiOrigin: API_ORIGIN, credential }));
    act(() => resolveRead({
      revision: 1,
      credentials: [{ apiOrigin: API_ORIGIN, credential }]
    }));
    await act(async () => { await cleanup; });

    expect(remove).toHaveBeenCalledWith(1, expect.objectContaining({
      apiOrigin: API_ORIGIN,
      credentialId: credential.credentialId
    }));
    await waitFor(() => expect(result.current.state.status)
      .toBe("session-only"));
  });

  it("coalesces focus refreshes while browser storage is pending", async () => {
    const releases: ((snapshot: RememberedSigningCredentialSnapshot) => void)[] = [];
    const snapshot = { revision: 0, credentials: [] } as const;
    const store = fixedStore(snapshot);
    const deferredRead = () => new Promise<RememberedSigningCredentialSnapshot>(
      (resolve) => releases.push(resolve)
    );
    store.read
      .mockImplementationOnce(deferredRead)
      .mockImplementationOnce(deferredRead);
    renderHook(() => useCredentialPersistence({
      apiOrigin: API_ORIGIN,
      credential: null,
      store,
      onDefinitiveFailure: ignoreDefinitiveFailure
    }));
    await waitFor(() => expect(store.read).toHaveBeenCalledOnce());

    for (let index = 0; index < 5; index += 1) {
      fireEvent.focus(window);
      fireEvent(document, new Event("visibilitychange"));
      await act(async () => Promise.resolve());
    }
    act(() => releases[0]!(snapshot));

    await waitFor(() => expect(store.read).toHaveBeenCalledTimes(2));
    await act(async () => {
      releases[1]!(snapshot);
      await Promise.resolve();
    });
    expect(store.read).toHaveBeenCalledTimes(2);
  });

  it("reports an unresolved remember conflict and retains its exact retry", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    const initial = { revision: 0, credentials: [] };
    const conflicted = { revision: 1, credentials: [] };
    const store = fixedStore(initial);
    store.remember.mockResolvedValue({
      kind: "conflict",
      snapshot: conflicted
    });
    const onDefinitiveFailure = vi.fn();
    const { result } = renderHook(() => useCredentialPersistence({
      apiOrigin: API_ORIGIN,
      credential,
      store,
      onDefinitiveFailure
    }));
    await waitFor(() => expect(result.current.state.status)
      .toBe("session-only"));

    await act(async () => result.current.remember(credential));

    expect(result.current.state).toMatchObject({
      status: "session-only",
      retry: "remember"
    });
    expect("conflict" in result.current.state).toBe(true);
    expect(onDefinitiveFailure).toHaveBeenCalledOnce();
  });

  it("rejects a second write before React commits busy state", async () => {
    const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
    let releaseRemember!: (
      result: Awaited<ReturnType<RememberedSigningCredentialStore["remember"]>>
    ) => void;
    const store = fixedStore({ revision: 0, credentials: [] });
    store.remember.mockImplementation(() => new Promise((resolve) => {
      releaseRemember = resolve;
    }));
    const { result } = renderHook(() => useCredentialPersistence({
      apiOrigin: API_ORIGIN,
      credential,
      store,
      onDefinitiveFailure: ignoreDefinitiveFailure
    }));
    await waitFor(() => expect(result.current.state.status)
      .toBe("session-only"));

    let operation!: Promise<void>;
    act(() => {
      operation = result.current.remember(credential);
      expect(result.current.commandIsActive()).toBe(true);
      void result.current.remember(credential);
    });
    await expect(result.current.forget()).resolves.toBe(false);
    expect(store.remove).not.toHaveBeenCalled();
    await waitFor(() => expect(store.remember).toHaveBeenCalledOnce());
    releaseRemember({
      kind: "applied",
      snapshot: {
        revision: 1,
        credentials: [{ apiOrigin: API_ORIGIN, credential }]
      }
    });
    await act(async () => { await operation; });

    expect(result.current.commandIsActive()).toBe(false);
  });
});

function fixedStore(snapshot: RememberedSigningCredentialSnapshot) {
  return {
    read: vi.fn(async () => snapshot),
    remember: vi.fn(),
    remove: vi.fn()
  } satisfies RememberedSigningCredentialStore;
}
