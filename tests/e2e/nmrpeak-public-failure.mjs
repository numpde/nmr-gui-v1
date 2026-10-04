// Keep the GUI's contract fixture explicit; the provider-origin smoke compares
// this pair with NMRPeak's committed failure policy through the real API.
export const NMRPEAK_MODEL_REPORT_FAILURE = Object.freeze({
  code: "interpretation_failed",
  message:
    "The interpreter route reported a problem with the submitted description, " +
    "but the exact cause has not been independently verified. Generation did " +
    "not start. Review the description before submitting a new Job."
});
