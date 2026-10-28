import { screen, waitFor, within } from "@testing-library/react";
import { expect } from "vitest";

import { authenticationVerificationMessage } from "../../../src/features/workspace/authentication-verification-presentation";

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
export const expectVerificationSuccess = async () => {
  await waitFor(() => {
    const el = authenticationVerificationStatus();
    expect(el.textContent).toBe(authenticationVerificationMessage({ status: "success", httpStatus: 204, apiOrigin: "https://api.example.test", credentialRevision: 0 }));
  });
};

/**
 * Assert that no verification status is currently rendered in the API authentication
 * panel.
 */
export const expectNoVerificationSuccess = () => {
  expect(authenticationVerificationStatusOptional()).toBeNull();
};
