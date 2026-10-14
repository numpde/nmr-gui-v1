// Keep the GUI's contract fixture explicit; the provider-origin smoke compares
// these pairs with NMRPeak's committed failure policy through the real API.
export const NMRPEAK_REPORT_MARKUP = "<script>nmrpeak-smoke-do-not-publish</script><svg/onload=alert(1)>";

export const NMRPEAK_MODEL_REPORT_FAILURE = Object.freeze({
  code: "interpretation_failed",
  message:
    "The interpreter reported (not independently verified): " +
    "Required source evidence is missing. " + NMRPEAK_REPORT_MARKUP +
    " API_KEY=[redacted]. Generation did not start."
});

export const NMRPEAK_CANDIDATE_ISSUE_FAILURE = Object.freeze({
  code: "interpretation_failed",
  message:
    "Interpretation failed: the interpreter's candidate at " +
    "/model_input/spectra/1H/peaks/0/multiplicity was rejected after all " +
    "correction routes: the proton multiplicity label is unsupported by " +
    'this model; observed "xy". Generation did not start. Review the submitted ' +
    "description; the candidate's defect has not been proven to occur " +
    "in the source."
});
