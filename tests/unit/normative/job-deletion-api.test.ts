import {
  JOB_DELETION_OPERATION,
  isDefinitiveJobDeletionRejectionStatus
} from "../../../src/api/job-deletion";
import { runJobDeletion } from "../../../src/api/job-deletion";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { mutationEvidenceChecks } from "../helpers/mutation-evidence-checks";
import { expect, it } from "vitest";

const credential = await importClientSigningJson(CLIENT_SIGNING_JSON);
const preparer = createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial });
const expectedApiOrigin = "https://api.example.test";
const request = async () => ({
  expectedApiOrigin, signal: new AbortController().signal,
  signedRequest: await preparer.delete({ credential, expectedApiOrigin, url: `${expectedApiOrigin}/v1/jobs/job:one` })
});

mutationEvidenceChecks(JOB_DELETION_OPERATION, request, runJobDeletion, isDefinitiveJobDeletionRejectionStatus);

it("makes possible prior deletion explicit when a response cannot prove refusal", async () => {
  const result = await runJobDeletion(await request(), async () => new Response("Proxy refusal", { status: 403 }));
  expect(result).toMatchObject({ status: "unconfirmed", message: expect.stringContaining("The Job may already be deleted.") });
});
