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

export function publishMutationTrace<
  Owner extends PropertyKey,
  Snapshot extends { owner: Owner }
>(
  ledger: MutationEvidenceLedger<Owner, Snapshot>,
  snapshot: Snapshot,
  mutationRunId: number,
  publication: EvidencePublication
): MutationEvidenceLedger<Owner, Snapshot> {
  const trace = { snapshot, mutationRunId };
  const previous = ledger[snapshot.owner];
  let record: MutationEvidenceRecord<Snapshot>;
  if (publication === "initial") {
    record = { latest: trace, unresolved: trace };
  } else if (publication === "retry") {
    const unresolved = previous?.unresolved;
    if (unresolved === undefined) {
      throw new Error("Mutation retry has no unresolved evidence anchor.");
    }
    record = { latest: trace, unresolved };
  } else {
    record = { latest: trace };
  }
  return {
    ...ledger,
    [snapshot.owner]: record
  };
}

export function reviseMutationTrace<Owner extends PropertyKey, Snapshot>(
  ledger: MutationEvidenceLedger<Owner, Snapshot>,
  owner: Owner,
  mutationRunId: number,
  revise: (snapshot: Snapshot) => Snapshot
): MutationEvidenceLedger<Owner, Snapshot> {
  const record = ledger[owner];
  if (record === undefined) return ledger;
  const latest = record.latest.mutationRunId === mutationRunId
    ? { ...record.latest, snapshot: revise(record.latest.snapshot) }
    : record.latest;
  const unresolved = record.unresolved?.mutationRunId === mutationRunId
    ? {
        ...record.unresolved,
        snapshot: revise(record.unresolved.snapshot)
      }
    : record.unresolved;
  return latest === record.latest && unresolved === record.unresolved
    ? ledger
    : {
        ...ledger,
        [owner]: {
          latest,
          ...(unresolved === undefined ? {} : { unresolved })
        }
      };
}

export function unpinMutationTrace<Owner extends PropertyKey, Snapshot>(
  ledger: MutationEvidenceLedger<Owner, Snapshot>,
  owner: Owner
): MutationEvidenceLedger<Owner, Snapshot> {
  const record = ledger[owner];
  if (record?.unresolved === undefined) return ledger;
  return { ...ledger, [owner]: { latest: record.latest } };
}

export function discardMutationTrace<Owner extends PropertyKey, Snapshot>(
  ledger: MutationEvidenceLedger<Owner, Snapshot>,
  owner: Owner
): MutationEvidenceLedger<Owner, Snapshot> {
  if (ledger[owner] === undefined) return ledger;
  const next = { ...ledger };
  delete next[owner];
  return next;
}
