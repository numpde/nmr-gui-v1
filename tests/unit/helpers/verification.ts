import { screen, waitFor, within } from "@testing-library/react";
import { expect } from "vitest";

/**
 * Returns the exact success message text for a given HTTP status code.
 */
export const verificationSuccessText = (httpStatus = 204) =>
  `✅ Signed verification request accepted (HTTP ${httpStatus}).`;

const authenticationVerificationStatus = () => within(
  screen.getByRole("region", { name: "API authentication" })
).getByRole("status");

const authenticationVerificationStatusOptional = () => within(
  screen.getByRole("region", { name: "API authentication" })
).queryByRole("status");

/**
 * Assert that the authentication‑verification status element is present, shows
 * the expected success text.
 */
export const expectVerificationSuccess = async (httpStatus = 204) => {
  await waitFor(() => {
    const el = authenticationVerificationStatus();
    expect(el.textContent).toBe(verificationSuccessText(httpStatus));
  });
};

/**
 * Assert that no verification status is currently rendered in the API authentication
 * panel.
 */
export const expectNoVerificationSuccess = () => {
  expect(authenticationVerificationStatusOptional()).toBeNull();
};
