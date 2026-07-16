export type DiscoveryFailure =
  | { status: "invalid"; message: string }
  | { status: "authentication-failure"; httpStatus: 401; title: string }
  | {
      status: "problem" | "malformed-success" | "aggregation-conflict";
      httpStatus: number;
      title: string;
    }
  | { status: "timeout" | "network-error"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string };
