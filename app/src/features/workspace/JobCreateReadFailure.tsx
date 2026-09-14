import type { JobCreateCommittedWorkflow } from "./job-create-workflow";

/** A supplementary read failure must remain distinct from confirmed creation. */
export function JobCreateReadFailure({ read }: Readonly<{
  read: JobCreateCommittedWorkflow["jobRead"];
}>) {
  return read.status === "failed"
    ? <p role="alert">Could not load the created Job’s details. {read.message}</p>
    : null;
}
