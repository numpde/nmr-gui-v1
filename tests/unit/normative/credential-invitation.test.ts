import { runInvitationAcceptance } from "../../../src/api/invitation-acceptance";
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCredentialInvitation } from "../../../src/features/workspace/credential-invitation";
import { captureCredentialInvitationToken } from "../../../src/startup";
import { createCredentialImportRuntime } from "../../../src/features/workspace/credential-import-runtime";
import { createCredentialSessionController } from "../../../src/features/workspace/credential-session-controller";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";

const token = "synthetic_invitation_token";

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function setup() {
  window.history.replaceState({ retained: true }, "", `/?entry=link#invite=${token}`);
  const invitation = createCredentialInvitation(captureCredentialInvitationToken()!);
  const controller = createCredentialSessionController();
  const runtime = createCredentialImportRuntime(controller);
  const retain = vi.fn();
  const change = vi.fn();
  runtime.attach({
    credentialChangeIsLocked: () => false,
    supersedeRestore: vi.fn(), importClientSigningJson,
    applyCredentialSessionChange: change,
    retainImportedCredential: retain,
    resetFileInput: vi.fn(), requestFocus: vi.fn()
  });
  return { invitation, controller, runtime, retain, change };
}

describe("credential invitations", () => {
  it("removes the fragment without a request, history entry, or token in public state", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const historyLength = window.history.length;
    const { invitation } = setup();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/?entry=link");
    expect(window.history.state).toEqual({ retained: true });
    expect(window.history.length).toBe(historyLength);
    expect(invitation.read()).toEqual({ status: "pending" });
    expect(fetch).not.toHaveBeenCalled();
    expect(captureCredentialInvitationToken()).toBeUndefined();
    invitation.dismiss();
    void invitation.activate((token) => runInvitationAcceptance({ apiOrigin: "https://api.example.test", token }), vi.fn());
    expect(fetch).not.toHaveBeenCalled();
    expect(invitation.read().status).toBe("closed");
  });

  it("activates once while pending, imports and retains through the shared runtime, and reuses identical credentials", async () => {
    let resolve!: (response: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>(done => { resolve = done; }));
    vi.stubGlobal("fetch", fetch);
    const { invitation, runtime, controller, retain, change } = setup();
    const activation = invitation.activate((token) => runInvitationAcceptance({ apiOrigin: "https://api.example.test", token }), runtime.importFrom);
    await invitation.activate((token) => runInvitationAcceptance({ apiOrigin: "https://api.example.test", token }), runtime.importFrom);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toEqual([
      `https://api.example.test/invite/${token}`,
      { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" }
    ]);
    resolve(new Response(CLIENT_SIGNING_JSON));
    await activation;
    expect(invitation.read().status).toBe("closed");
    const installed = controller.read().credential;
    expect(installed).not.toBeNull();
    expect(retain).toHaveBeenCalledWith(installed);
    expect(change).toHaveBeenCalledTimes(1);
    const revision = controller.read().revision;
    expect(await runtime.importFrom(async () => CLIENT_SIGNING_JSON)).toBe(true);
    expect(controller.read().credential).toBe(installed);
    expect(controller.read().revision).toBe(revision);
    expect(change).toHaveBeenCalledTimes(1);
    await invitation.activate((token) => runInvitationAcceptance({ apiOrigin: "https://api.example.test", token }), runtime.importFrom);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the pending invitation retryable after transport or validation failure without exposing secrets", async () => {
    const fetch = vi.fn()
      .mockRejectedValueOnce(new Error(token + CLIENT_SIGNING_JSON))
      .mockResolvedValueOnce(new Response("invalid document " + token))
      .mockResolvedValueOnce(new Response(CLIENT_SIGNING_JSON));
    vi.stubGlobal("fetch", fetch);
    const { invitation, runtime, controller } = setup();
    for (let attempt = 0; attempt < 2; attempt++) {
      await invitation.activate((token) => runInvitationAcceptance({ apiOrigin: "https://api.example.test", token }), runtime.importFrom);
      expect(invitation.read().status).toBe("pending");
      expect(JSON.stringify(invitation.read())).not.toContain(token);
      expect(controller.read().credential).toBeNull();
    }
    await invitation.activate((token) => runInvitationAcceptance({ apiOrigin: "https://api.example.test", token }), runtime.importFrom);
    expect(invitation.read().status).toBe("closed");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("ignores a response after its import runtime detaches", async () => {
    let resolve!: (response: Response) => void;
    vi.stubGlobal("fetch", () => new Promise<Response>(done => { resolve = done; }));
    const { invitation, runtime, controller, retain } = setup();
    const activation = invitation.activate((token) => runInvitationAcceptance({ apiOrigin: "https://api.example.test", token }), runtime.importFrom);
    runtime.detach();
    resolve(new Response(CLIENT_SIGNING_JSON));
    await activation;
    expect(controller.read().credential).toBeNull();
    expect(retain).not.toHaveBeenCalled();
    expect(invitation.read().status).toBe("pending");
  });
});
