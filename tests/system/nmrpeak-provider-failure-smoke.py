"""One synthetic NMRPeak FAIL through the disposable signed NMR API stack.

This drives the committed provider image's lifecycle and publication policy.
The interpreter is deterministic by design; this smoke does not claim model
behavior or runner execution evidence.
"""

from __future__ import annotations

import json
from pathlib import Path

from nmrpeak_provider.attempt_journal import prepared_terminal_replay
from nmrpeak_provider.attempt_journal_store import AttemptJournalStore
from nmrpeak_provider.attempt_lifecycle import (
    InputFailurePending,
    JobAdmitted,
    StartContinues,
    TerminalDelivered,
    admit_next_job,
    deliver_terminal,
    prepare_execution,
    start_attempt,
)
from nmrpeak_provider.interpreter import ReportedInputProblem
from nmrpeak_provider.lifecycle_lane import HF_LIFECYCLE_LANE
from nmrpeak_provider.provider_api import ProviderApiClient
from nmrpeak_provider.provider_credential import parse_provider_signing_credential
from nmrpeak_provider.provider_https import ProviderHttpsEndpoint
from nmrpeak_provider.provider_outcomes import (
    AttemptMutationCommitted,
    interpret_execution_attempt_fail,
)
from nmrpeak_provider.run_generation import (
    CreatedAtWindow,
    RunGenerationIdentity,
    parse_canonical_utc_timestamp,
)
from nmrpeak_provider.text_provenance import ModelGeneratedText


STATE_ROOT = Path("/run/nmrpeak-smoke")
FROZEN_GENERATION_ID = "sha256:" + "4" * 64


class SyntheticModelReport:
    def validate_freeform_input(self, **_facts: object) -> object:
        raise ReportedInputProblem(ModelGeneratedText(
            "Unverified synthetic model report: <script>do not publish</script>"
        ))


def main() -> None:
    state = json.loads((STATE_ROOT / "state.json").read_text("utf-8"))
    credential = parse_provider_signing_credential(
        (STATE_ROOT / "provider-signing.private.json").read_bytes()
    )
    if credential.provider_ref != "provider:dev":
        raise AssertionError("Disposable API issued an unexpected provider identity")
    api = ProviderApiClient(
        endpoint=ProviderHttpsEndpoint(
            origin="https://nmr-lifecycle.test:8443",
            expected_topology="dev-local",
            connect_timeout_seconds=5,
            io_deadline_seconds=30,
            ca_file=STATE_ROOT / "tls.crt",
        ),
        credential_ref=credential.credential_ref,
        private_key=credential.private_key,
    )
    generation = RunGenerationIdentity(
        provider_ref=credential.provider_ref,
        analysis_kind_ref=HF_LIFECYCLE_LANE.offering.analysis_kind_ref,
        generation_id="signed-failure-smoke",
        scope=CreatedAtWindow(parse_canonical_utc_timestamp(state["created_at"])),
    )
    journal_root = STATE_ROOT / "journal"
    journal_root.mkdir(mode=0o700)
    with AttemptJournalStore(journal_root, maximum_records=1) as journal:
        admitted = admit_next_job(
            lane=HF_LIFECYCLE_LANE,
            api=api,
            journal=journal,
            generation=generation,
            frozen_generation_id=FROZEN_GENERATION_ID,
        )
        if type(admitted) is not JobAdmitted:
            raise AssertionError(f"NMRPeak did not admit the synthetic Job: {type(admitted).__name__}")
        if admitted.record.job_ref != state["job_ref"] or admitted.canonical_input != state["source"].encode("utf-8"):
            raise AssertionError("NMRPeak selected a Job outside the smoke fixture")
        started = start_attempt(
            lane=HF_LIFECYCLE_LANE,
            api=api,
            journal=journal,
            generation=generation,
            frozen_generation_id=FROZEN_GENERATION_ID,
            record=admitted.record,
        )
        if type(started) is not StartContinues:
            raise AssertionError(f"NMRPeak did not start the synthetic Attempt: {type(started).__name__}")
        pending = prepare_execution(
            lane=HF_LIFECYCLE_LANE,
            api=api,
            journal=journal,
            session=object(),
            interpreter=SyntheticModelReport(),
            record=started.record,
            canonical_input=admitted.canonical_input,
        )
        if type(pending) is not InputFailurePending:
            raise AssertionError(f"NMRPeak did not retain a FAIL command: {type(pending).__name__}")
        command = json.loads(pending.record.terminal_request_body)
        if command["failure_code"] != "interpretation_failed":
            raise AssertionError("NMRPeak selected an unexpected failure classification")
        if "<script>" in command["failure_message"]:
            raise AssertionError("NMRPeak published the synthetic model report")
        delivered = deliver_terminal(api=api, journal=journal, record=pending.record)
        if type(delivered) is not TerminalDelivered:
            raise AssertionError(f"NMRPeak did not confirm FAIL delivery: {type(delivered).__name__}")
        if journal.records():
            raise AssertionError("NMRPeak retained a confirmed terminal obligation")
        replay = prepared_terminal_replay(pending.record)
        repeated = interpret_execution_attempt_fail(replay, api.send(replay))
        if type(repeated) is not AttemptMutationCommitted or not repeated.receipt.replayed:
            raise AssertionError("The API did not confirm exact NMRPeak FAIL replay")
        (STATE_ROOT / "result.json").write_text(json.dumps({
            "job_ref": state["job_ref"],
            "execution_attempt_ref": started.record.execution_attempt_ref,
            "failure_code": command["failure_code"],
            "failure_message": command["failure_message"],
            "replayed": repeated.receipt.replayed,
        }, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
