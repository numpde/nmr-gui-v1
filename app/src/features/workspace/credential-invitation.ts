import { createPublishedStateController } from "../../ui/published-state-controller";
import type { CredentialAcquisitionResult } from "./credential-import-runtime";

export type CredentialInvitationState =
  | Readonly<{ status: "pending"; error?: string }>
  | Readonly<{ status: "activating" }>
  | Readonly<{ status: "closed" }>;

export type CredentialInvitation = Readonly<{
  read: () => CredentialInvitationState;
  subscribe: (listener: () => void) => () => void;
  dismiss: () => void;
  activate: (
    accept: (token: string) => Promise<string>,
    importFrom: (load: () => Promise<string>) => Promise<CredentialAcquisitionResult>
  ) => Promise<void>;
}>;

export const CLOSED_INVITATION: CredentialInvitationState = Object.freeze({ status: "closed" });
export const subscribeWithoutInvitation = () => () => {};

export function createCredentialInvitation(initialToken: string): CredentialInvitation {
  let token: string | undefined = initialToken;
  const state = createPublishedStateController<CredentialInvitationState>({ status: "pending" });

  async function activate(
    accept: (token: string) => Promise<string>,
    importFrom: (load: () => Promise<string>) => Promise<CredentialAcquisitionResult>
  ): Promise<void> {
    if (state.read().status !== "pending" || token === undefined) return;
    state.publish({ status: "activating" });
    const imported = await importFrom(() => accept(token!));
    if (imported.status === "imported") {
      token = undefined;
      state.publish({ status: "closed" });
    } else {
      state.publish({ status: "pending", error: imported.message });
    }
  }

  function dismiss(): void {
    if (state.read().status === "activating") return;
    token = undefined;
    state.publish({ status: "closed" });
  }

  return Object.freeze({ read: state.read, subscribe: state.subscribe, activate, dismiss });
}
