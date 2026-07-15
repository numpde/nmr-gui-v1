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
  const trace = { snapshot, mutationRunId };
  if (publication === "initial") {
    return { latest: trace, unresolved: trace };
  }
  if (publication === "retry") {
    const unresolved = previous?.unresolved;
    if (unresolved === undefined) {
      throw new Error("Mutation retry has no unresolved evidence anchor.");
    }
    return { latest: trace, unresolved };
  }
  return { latest: trace };
}

export function publishMutationTrace<
  Owner extends PropertyKey,
  Snapshot extends { owner: Owner }
>(
  ledger: MutationEvidenceLedger<Owner, Snapshot>,
  snapshot: Snapshot,
  mutationRunId: number,
  publication: EvidencePublication
): MutationEvidenceLedger<Owner, Snapshot> {
  const record = publishMutationRecord(
    ledger[snapshot.owner],
    snapshot,
    mutationRunId,
    publication
  );
  return {
    ...ledger,
    [snapshot.owner]: record
  };
}

export function reviseMutationRecord<Snapshot>(
  record: MutationEvidenceRecord<Snapshot> | undefined,
  mutationRunId: number,
  revise: (snapshot: Snapshot) => Snapshot
): MutationEvidenceRecord<Snapshot> | undefined {
  if (record === undefined) return undefined;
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
    ? record
    : {
        latest,
        ...(unresolved === undefined ? {} : { unresolved })
      };
}

export function reviseMutationTrace<Owner extends PropertyKey, Snapshot>(
  ledger: MutationEvidenceLedger<Owner, Snapshot>,
  owner: Owner,
  mutationRunId: number,
  revise: (snapshot: Snapshot) => Snapshot
): MutationEvidenceLedger<Owner, Snapshot> {
  const record = ledger[owner];
  const revised = reviseMutationRecord(record, mutationRunId, revise);
  return revised === record
    ? ledger
    : {
        ...ledger,
        ...(revised === undefined ? {} : { [owner]: revised })
      };
}

export function unpinMutationRecord<Snapshot>(
  record: MutationEvidenceRecord<Snapshot> | undefined
): MutationEvidenceRecord<Snapshot> | undefined {
  return record?.unresolved === undefined
    ? record
    : { latest: record.latest };
}

export function unpinMutationTrace<Owner extends PropertyKey, Snapshot>(
  ledger: MutationEvidenceLedger<Owner, Snapshot>,
  owner: Owner
): MutationEvidenceLedger<Owner, Snapshot> {
  const record = ledger[owner];
  const unpinned = unpinMutationRecord(record);
  return unpinned === record
    ? ledger
    : { ...ledger, ...(unpinned === undefined ? {} : { [owner]: unpinned }) };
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
