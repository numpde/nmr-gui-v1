import { describe, expect, it, vi } from "vitest";

import {
  AUTH_PROBE_JOB_REF,
  buildAuthProbeUrl,
  runAuthProbe,
  type SignedAuthProbeRequest
} from "../../../src/api/auth-probe";
import { createApiClient } from "../../../src/api/client";
import { buildJobReadPath, getAuthProbeOperation } from "../../../src/api/contract";

const SIGNED_GET: SignedAuthProbeRequest = {
  method: "GET",
  url: "https://api.example.test/v1/jobs/job:diagnostic-probe",
  headers: {
    "Signature-Input": "sig-abc=(...)",
    Signature: "sig-abc=:signature:"
  }
};

describe("auth probe API helper", () => {
  it("selects the contract-owned bodyless Job-read operation", () => {
    expect(getAuthProbeOperation()).toEqual({
      method: "GET",
      pathTemplate: "/v1/jobs/{job_ref}"
    });
    expect(buildJobReadPath(AUTH_PROBE_JOB_REF)).toBe(
      "/v1/jobs/job:diagnostic-probe"
    );
  });

  it("uses the bodyless Job-read route as the cheap signed probe endpoint", () => {
    const apiClient = createApiClient({
      nmrApiOrigin: "https://api.example.test"
    });

    expect(buildAuthProbeUrl(apiClient)).toBe(
      "https://api.example.test/v1/jobs/job:diagnostic-probe"
    );
  });

  it("sends a no-store signed GET request", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));

    await expect(runAuthProbe(SIGNED_GET, fetchImpl)).resolves.toEqual({
      status: "success",
      httpStatus: 200
    });
    expect(fetchImpl).toHaveBeenCalledWith(SIGNED_GET.url, {
      method: "GET",
      headers: {
        Accept: "application/json, application/problem+json",
        "Signature-Input": "sig-abc=(...)",
        Signature: "sig-abc=:signature:"
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    });
  });

  it("classifies auth failures and absent diagnostic jobs", async () => {
    const authFailure = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 401,
            title: "Invalid signature"
          }),
          {
            status: 401,
            headers: { "content-type": "application/problem+json" }
          }
        )
    );
    const absentJob = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 404,
            title: "Job not found"
          }),
          {
            status: 404,
            headers: { "content-type": "application/problem+json" }
          }
        )
    );

    await expect(runAuthProbe(SIGNED_GET, authFailure)).resolves.toEqual({
      status: "auth-failure",
      httpStatus: 401,
      problem: { status: 401, title: "Invalid signature" }
    });
    await expect(runAuthProbe(SIGNED_GET, absentJob)).resolves.toEqual({
      status: "reached-absent-job",
      httpStatus: 404,
      problem: { status: 404, title: "Job not found" }
    });
  });

  it("classifies likely clock-skew and network failures", async () => {
    const clockSkew = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 401,
            title: "Signature expired",
            detail: "created timestamp is outside the accepted clock window"
          }),
          {
            status: 401,
            headers: { "content-type": "application/problem+json" }
          }
        )
    );
    const networkFailure = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    await expect(runAuthProbe(SIGNED_GET, clockSkew)).resolves.toEqual({
      status: "clock-skew",
      httpStatus: 401,
      problem: {
        status: 401,
        title: "Signature expired",
        detail: "created timestamp is outside the accepted clock window"
      }
    });
    await expect(runAuthProbe(SIGNED_GET, networkFailure)).resolves.toEqual({
      status: "network-error",
      message: "Failed to fetch"
    });
  });
});
