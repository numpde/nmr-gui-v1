export type ReadRejection = Readonly<{
  cause: "aggregation-conflict" | "malformed-response";
  responseStatus: number;
  message: string;
}>;

export type ReadUpdate<State> = Readonly<{
  state: State;
  rejection: ReadRejection | null;
}>;
