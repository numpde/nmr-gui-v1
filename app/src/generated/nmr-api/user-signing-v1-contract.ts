import { validateUserSigningCredentialDocumentV1 } from "./validator-validateUserSigningCredentialDocumentV1.js";

export const userSigningContract = Object.freeze({
  algorithm: "ed25519",
  consumedDocumentKeys: Object.freeze(["schema_id","principal_ref","credential_ref","algorithm","public_key_spki_der_b64","private_key_pkcs8_pem"]),
  credentialRef: Object.freeze({"maxLength":128,"pattern":"^credential:user:[a-z0-9]+(?:-[a-z0-9]+)*:initial(?![\\s\\S])"}),
  principalRef: Object.freeze({"maxLength":128,"pattern":"^principal:user:[a-z0-9]+(?:-[a-z0-9]+)*(?![\\s\\S])"}),
  schemaId: "nmr.user.private_signing_credential.v1",
  validateDocument: validateUserSigningCredentialDocumentV1
} as const);
