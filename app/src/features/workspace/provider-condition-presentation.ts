// Absence is a limit on API evidence, not evidence of provider health or work.
/**
 * @displayWhen An in-progress Attempt has no providerCondition accepted by the API.
 * @evidence A missing condition records absence of API evidence and does not establish provider health or continued computation.
 */
export const NO_PROVIDER_CONDITION_MESSAGE =
  "No temporary-unavailability report has reached the API. This does not confirm that the provider is still working. If this Attempt stays unchanged longer than expected, contact the provider operator with this Attempt reference.";
