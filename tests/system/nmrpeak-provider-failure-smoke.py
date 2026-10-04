"""Synthetic HF and CHF FAILs through the disposable signed NMR API stack.

This drives the committed provider image's lifecycle and publication policy.
The interpreter is deterministic by design; this smoke does not claim model
behavior or runner execution evidence.
"""

from __future__ import annotations

from hashlib import sha256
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
from nmrpeak_provider.lifecycle_lane import CHF_LIFECYCLE_LANE, HF_LIFECYCLE_LANE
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
    def __init__(self, lane: str, marker: str, markup: str) -> None:
        self.lane = lane
        self.marker = marker
        self.markup = markup

    def validate_freeform_input(self, *, source: bytes, **_facts: object) -> object:
        source_text = source.decode("utf-8")
        if self.marker not in source_text:
            raise AssertionError("The admitted source lacks its synthetic credential marker")
        # A model report can reproduce all caller input plus hostile presentation
        # text. Neither part is eligible for publication as an Attempt failure.
        raise ReportedInputProblem(ModelGeneratedText(
            f"Unverified synthetic {self.lane} model report:\n"
            f"{source_text}\n{self.markup}"
        ))


def main() -> None:
    state = json.loads((STATE_ROOT / "state.json").read_text("utf-8"))
    if [job["lane"] for job in state["jobs"]] != ["hf", "chf"]:
        raise AssertionError("Smoke requires one HF and one CHF Job")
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
    journal_root = STATE_ROOT / "journal"
    journal_root.mkdir(mode=0o700)
    with AttemptJournalStore(journal_root, maximum_records=1) as journal:
        attempts = [
            run_case(api, journal, credential.provider_ref, case)
            for case in state["jobs"]
        ]
    (STATE_ROOT / "result.json").write_text(
        json.dumps({"attempts": attempts}, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )


def run_case(
    api: ProviderApiClient,
    journal: AttemptJournalStore,
    provider_ref: str,
    case: dict[str, str],
) -> dict[str, object]:
    lane = {
        "hf": HF_LIFECYCLE_LANE,
        "chf": CHF_LIFECYCLE_LANE,
    }[case["lane"]]
    if case["analysis_kind_ref"] != lane.offering.analysis_kind_ref:
        raise AssertionError("Smoke Job used another analysis kind")
    generation = RunGenerationIdentity(
        provider_ref=provider_ref,
        analysis_kind_ref=lane.offering.analysis_kind_ref,
        generation_id=f"signed-failure-smoke-{case['lane']}",
        scope=CreatedAtWindow(parse_canonical_utc_timestamp(case["created_at"])),
    )
    admitted = admit_next_job(
        lane=lane,
        api=api,
        journal=journal,
        generation=generation,
        frozen_generation_id=FROZEN_GENERATION_ID,
    )
    if type(admitted) is not JobAdmitted:
        raise AssertionError(f"NMRPeak {case['lane']} did not admit the synthetic Job: {type(admitted).__name__}")
    if admitted.record.job_ref != case["job_ref"] or admitted.canonical_input != case["source"].encode("utf-8"):
        raise AssertionError("NMRPeak selected a Job outside the smoke fixture")
    started = start_attempt(
        lane=lane,
        api=api,
        journal=journal,
        generation=generation,
        frozen_generation_id=FROZEN_GENERATION_ID,
        record=admitted.record,
    )
    if type(started) is not StartContinues:
        raise AssertionError(f"NMRPeak {case['lane']} did not start the synthetic Attempt: {type(started).__name__}")
    pending = prepare_execution(
        lane=lane,
        api=api,
        journal=journal,
        session=object(),
        interpreter=SyntheticModelReport(
            case["lane"], case["credential_marker"], case["report_markup"]
        ),
        record=started.record,
        canonical_input=admitted.canonical_input,
    )
    if type(pending) is not InputFailurePending:
        raise AssertionError(f"NMRPeak {case['lane']} did not retain a FAIL command: {type(pending).__name__}")
    command = json.loads(pending.record.terminal_request_body)
    if command["failure_code"] != "interpretation_failed":
        raise AssertionError("NMRPeak selected an unexpected failure classification")
    retained_body = pending.record.terminal_request_body
    decoded_body = json.dumps(command, ensure_ascii=False)
    for private_text in (case["credential_marker"], case["report_markup"]):
        if private_text.encode("utf-8") in retained_body or private_text in decoded_body:
            raise AssertionError("NMRPeak published the synthetic model report in signed FAIL")
    delivered = deliver_terminal(api=api, journal=journal, record=pending.record)
    if type(delivered) is not TerminalDelivered:
        raise AssertionError(f"NMRPeak {case['lane']} did not confirm FAIL delivery: {type(delivered).__name__}")
    if journal.records():
        raise AssertionError("NMRPeak retained a confirmed terminal obligation")
    replay = prepared_terminal_replay(pending.record)
    repeated = interpret_execution_attempt_fail(replay, api.send(replay))
    if type(repeated) is not AttemptMutationCommitted or not repeated.receipt.replayed:
        raise AssertionError(f"The API did not confirm exact NMRPeak {case['lane']} FAIL replay")
    return {
        "lane": case["lane"],
        "job_ref": case["job_ref"],
        "execution_attempt_ref": started.record.execution_attempt_ref,
        "failure_code": command["failure_code"],
        "failure_message": command["failure_message"],
        "terminal_body_sha256": "sha256:" + sha256(replay.body).hexdigest(),
        "replayed": repeated.receipt.replayed,
    }


if __name__ == "__main__":
    main()
