import type {
  AuthenticationVerificationResult,
  SignedAuthenticationVerificationRequest
} from "../../../api/authentication-verification";
import {
  buildAuthenticationVerificationUrl
} from "../../../api/authentication-verification";
import type { ApiClient } from "../../../api/client";
import type { ImportedSigningCredential } from "../../../auth/client-signing-credential";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import {
  bodylessRequestRenderSecrets
} from "../developer-request-secrets";
import {
  developerSnapshotFromResult
} from "../developer-request-evidence";
import type {
  AuthenticationVerificationController
} from "../authentication-verification-controller";
import {
  authenticationVerificationEpoch
} from "../authentication-verification-state";
import type {
  CredentialSessionController,
  CredentialSessionState
} from "../credential-session-controller";
import type { CredentialRequestScope } from "../credential-request-scope";
import type {
  SignedBodylessInput
} from "../signed-request-preparation";
import type {
  SignedReadOptions,
  SignedRequestRun
} from "../signed-request-runtime";

type AuthenticationVerificationRequestRun =
  SignedRequestRun<"authentication-verification">;
type AuthenticationVerificationSigning = (
  input: SignedBodylessInput
) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
type AuthenticationVerificationRunner = (
  request: SignedAuthenticationVerificationRequest
) => Promise<AuthenticationVerificationResult>;

type AuthenticationVerificationSignedRequests = Readonly<{
  cancelCurrent: () => void;
  begin: () => AuthenticationVerificationRequestRun;
  executeRead: (
    options: SignedReadOptions<
      "authentication-verification",
      AuthenticationVerificationResult
    >
  ) => Promise<void>;
}>;

export type AuthenticationVerificationCoordinator = Readonly<{
  verify: () => void;
}>;

export type AuthenticationVerificationCoordinatorPorts = Readonly<{
  controller: Pick<
    AuthenticationVerificationController,
    "begin" | "owns" | "recordInvalid" | "recordResult" | "recordFailure"
  >;
  credentialSession: Pick<CredentialSessionController, "read" | "requestScope">;
  signedRequests: AuthenticationVerificationSignedRequests;
  signedRequestPreparer: Readonly<{
    sign: AuthenticationVerificationSigning;
  }>;
  runAuthenticationVerification: AuthenticationVerificationRunner;
  readApiClient: () => ApiClient;
  credentialIsUsable: (
    credential: ImportedSigningCredential | null,
    apiOrigin: string
  ) => credential is ImportedSigningCredential;
}>;

const INVALID_CREDENTIAL_MESSAGE =
  "Enter a valid HTTPS signing credential before verifying authentication.";

export function createAuthenticationVerificationCoordinator(
  ports: AuthenticationVerificationCoordinatorPorts
): AuthenticationVerificationCoordinator {
  function currentScope(): CredentialRequestScope | undefined {
    return ports.credentialSession.requestScope(
      ports.readApiClient().origin
    );
  }

  function verify(): void {
    const session: CredentialSessionState = ports.credentialSession.read();
    const apiClient = ports.readApiClient();
    const epoch = authenticationVerificationEpoch(
      apiClient.origin,
      session.revision
    );
    const scope = ports.credentialSession.requestScope(apiClient.origin);
    if (
      !ports.credentialIsUsable(session.credential, apiClient.origin) ||
      scope === undefined
    ) {
      ports.signedRequests.cancelCurrent();
      ports.controller.recordInvalid(epoch, INVALID_CREDENTIAL_MESSAGE);
      return;
    }

    const credential = session.credential;
    const attempt = ports.controller.begin(scope);
    if (attempt === undefined) return;

    const request = ports.signedRequests.begin();
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      []
    );
    void ports.signedRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => ports.controller.owns(attempt, currentScope()),
      prepare: () => ports.signedRequestPreparer.sign({
        credential,
        url: buildAuthenticationVerificationUrl(apiClient),
        expectedApiOrigin: apiClient.origin
      }),
      invoke: (signedRequest, signal) => ports.runAuthenticationVerification({
        signedRequest,
        expectedApiOrigin: apiClient.origin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        const settled = ports.controller.recordResult(
          attempt,
          currentScope(),
          result,
          evidenceSecrets
        );
        if (settled === undefined) {
          throw new Error(
            "Authentication verification lost its active attempt."
          );
        }
        return developerSnapshotFromResult(result, evidenceSecrets);
      },
      fail: (phase) => {
        const settled = ports.controller.recordFailure(
          attempt,
          currentScope(),
          phase
        );
        if (settled === undefined) {
          throw new Error(
            "Authentication verification lost its active attempt."
          );
        }
      }
    });
  }

  return Object.freeze({ verify });
}
