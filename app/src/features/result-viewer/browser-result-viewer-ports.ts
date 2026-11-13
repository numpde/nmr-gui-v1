import { runJobRead } from "../../api/job-read";
import { runJobAnalysisResultRead } from "../../api/job-analysis-result-read";
import { browserRememberedSigningCredentialStore } from "../../auth/remembered-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../auth/rfc9421-signing";
import { createSignedRequestPreparer } from "../workspace/signed-request-preparation";
import type { ResultViewerPorts } from "./result-viewer-loader";

export const BROWSER_RESULT_VIEWER_PORTS = Object.freeze({
  rememberedSigningCredentialStore: browserRememberedSigningCredentialStore,
  runJobRead,
  runJobAnalysisResultRead,
  signedRequestPreparer: createSignedRequestPreparer({
    buildSigningMaterial: buildRfc9421SigningMaterial,
    signSigningMaterial: signRfc9421SigningMaterial
  })
} satisfies ResultViewerPorts);
