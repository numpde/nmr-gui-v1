export type MutationTrace<Snapshot> = Readonly<{
  snapshot: Snapshot;
  mutationRunId: number;
}>;

export type MutationEvidenceRecord<Snapshot> = Readonly<{
  latest: MutationTrace<Snapshot>;
  unresolved?: MutationTrace<Snapshot>;
}>;

export type MutationEvidenceLedger<Owner extends PropertyKey, Snapshot> =
  Partial<Record<Owner, MutationEvidenceRecord<Snapshot>>>;

export type EvidencePublication = "initial" | "retry" | "resolved";

export function publishMutationRecord<Snapshot>(
  previous: MutationEvidenceRecord<Snapshot> | undefined,
  snapshot: Snapshot,
  mutationRunId: number,
  publication: EvidencePublication
): MutationEvidenceRecord<Snapshot> {
  const trace = Object.freeze({ snapshot, mutationRunId });
  if (publication === "initial") {
    return Object.freeze({ latest: trace, unresolved: trace });
  }
  if (publication === "retry") {
    const unresolved = previous?.unresolved;
    if (unresolved === undefined) {
      throw new Error("Mutation retry has no unresolved evidence anchor.");
    }
    return Object.freeze({ latest: trace, unresolved });
  }
  return Object.freeze({ latest: trace });
}

export function reviseMutationRecord<Snapshot>(
  record: MutationEvidenceRecord<Snapshot> | undefined,
  mutationRunId: number,
  revise: (snapshot: Snapshot) => Snapshot
): MutationEvidenceRecord<Snapshot> | undefined {
  if (record === undefined) return undefined;
  if (
    record.unresolved === record.latest &&
    record.latest.mutationRunId === mutationRunId
  ) {
    const revised = Object.freeze({
      ...record.latest,
      snapshot: revise(record.latest.snapshot)
    });
    return Object.freeze({ latest: revised, unresolved: revised });
  }
  const latest = record.latest.mutationRunId === mutationRunId
    ? Object.freeze({
        ...record.latest,
        snapshot: revise(record.latest.snapshot)
      })
    : record.latest;
  const unresolved = record.unresolved?.mutationRunId === mutationRunId
    ? Object.freeze({
        ...record.unresolved,
        snapshot: revise(record.unresolved.snapshot)
      })
    : record.unresolved;
  return latest === record.latest && unresolved === record.unresolved
    ? record
    : Object.freeze({
        latest,
        ...(unresolved === undefined ? {} : { unresolved })
      });
}

export function unpinMutationRecord<Snapshot>(
  record: MutationEvidenceRecord<Snapshot> | undefined
): MutationEvidenceRecord<Snapshot> | undefined {
  return record?.unresolved === undefined
    ? record
    : Object.freeze({ latest: record.latest });
}
