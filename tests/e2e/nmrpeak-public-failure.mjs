// Synthetic provider failure used by the signed Job lifecycle.
const NMRPEAK_REPORT_MARKUP = "<script>nmrpeak-smoke-do-not-publish</script><svg/onload=alert(1)>";

export const NMRPEAK_MODEL_REPORT_FAILURE = Object.freeze({
  code: "interpretation_failed",
  message:
    "The interpreter reported (not independently verified): " +
    "Required source evidence is missing. " + NMRPEAK_REPORT_MARKUP +
    " API_KEY=[redacted]. Generation did not start."
});
