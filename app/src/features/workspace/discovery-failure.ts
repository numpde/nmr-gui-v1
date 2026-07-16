export type SignedReadFailureState =
  | { status: "authentication-failure"; httpStatus: 401; title: string }
  | {
      status: "problem" | "malformed-success";
      httpStatus: number;
      title: string;
    }
  | { status: "timeout" | "network-error"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string };

export type DiscoveryAttemptFailure =
  | SignedReadFailureState
  | { status: "invalid"; message: string };

export type DiscoveryFailure =
  | DiscoveryAttemptFailure
  | { status: "aggregation-conflict"; httpStatus: number; title: string };
