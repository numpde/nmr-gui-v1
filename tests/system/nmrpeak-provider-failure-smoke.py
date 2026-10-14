"""Synthetic HF and CHF FAILs through the disposable signed NMR API stack.

This drives the committed provider image's lifecycle and publication policy.
The interpreter is deterministic by design; this smoke does not claim model
behavior or runner execution evidence.
"""

from __future__ import annotations

from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory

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
from nmrpeak_provider.interpreter import CandidateConstructionExhausted, ReportedInputProblem
from nmrpeak_provider.lifecycle_lane import CHF_LIFECYCLE_LANE, HF_LIFECYCLE_LANE
from nmrpeak_provider.product_input import InputIssue, InputRejectionReason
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
    diagnostic_secrets: tuple[str, ...] = ()

    def __init__(self, lane: str, marker: str, markup: str) -> None:
        self.lane = lane
        self.marker = marker
        self.markup = markup

    def validate_freeform_input(self, *, source: bytes, **_facts: object) -> object:
        source_text = source.decode("utf-8")
        if self.marker not in source_text:
            raise AssertionError("The admitted source lacks its synthetic credential marker")
        # Producer prose and markup remain useful literal text; credentials are redacted.
        raise ReportedInputProblem(ModelGeneratedText(
            f"Required source evidence is missing. {self.markup} {self.marker}"
        ))


class SyntheticCandidateExhaustion:
    diagnostic_secrets: tuple[str, ...] = ()

    def __init__(self, marker: str, literal: str) -> None:
        self.marker = marker
        self.literal = literal

    def validate_freeform_input(self, *, source: bytes, **_facts: object) -> object:
        source_text = source.decode("utf-8")
        if self.marker not in source_text or self.literal not in source_text:
            raise AssertionError("The admitted source lacks its candidate smoke markers")
        # Connected TLS tests own the actual repair cycle; this deterministic
        # outcome exercises its distinct publication rule against the real API.
        raise CandidateConstructionExhausted(
            InputIssue(
                InputRejectionReason.UNSUPPORTED_MULTIPLICITY,
                ("model_input", "spectra", "1H", "peaks", 0, "multiplicity"),
                observed=json.dumps(self.literal),
            ),
            ("primary",),
        )


def main() -> None:
    state = json.loads((STATE_ROOT / "state.json").read_text("utf-8"))
    if len(state["jobs"]) != 4 or {
        (job["lane"], job["kind"]) for job in state["jobs"]
    } != {("hf", "report"), ("chf", "report"), ("hf", "candidate"), ("chf", "candidate")}:
        raise AssertionError("Smoke requires report and candidate Jobs in both lanes")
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
    with TemporaryDirectory(prefix="journal-", dir=STATE_ROOT) as journal_directory:
        with AttemptJournalStore(Path(journal_directory), maximum_records=1) as journal:
            # The provider feed is newest-first within each analysis kind. Finish
            # each Job before admitting the next one in that lane.
            jobs = sorted(state["jobs"], key=lambda job: job["job_ref"])
            jobs.sort(key=lambda job: parse_canonical_utc_timestamp(job["created_at"]), reverse=True)
            attempts = [
                run_case(api, journal, credential.provider_ref, case)
                for case in jobs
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
        generation_id=f"signed-failure-smoke-{case['lane']}-{case['kind']}",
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
    interpreter = (
        SyntheticModelReport(case["lane"], case["credential_marker"], case["report_markup"])
        if case["kind"] == "report"
        else SyntheticCandidateExhaustion(case["credential_marker"], case["source_literal"])
    )
    pending = prepare_execution(
        lane=lane,
        api=api,
        journal=journal,
        session=object(),
        interpreter=interpreter,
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
    if case["credential_marker"].encode("utf-8") in retained_body or case["credential_marker"] in decoded_body:
        raise AssertionError("NMRPeak published a credential in signed FAIL")
    evidence = case["report_markup"] if case["kind"] == "report" else case["source_literal"]
    if evidence not in command["failure_message"]:
        raise AssertionError("NMRPeak omitted useful producer evidence in signed FAIL")
    expected_kind = "model_reported_problem" if case["kind"] == "report" else "candidate_issue"
    if pending.record.latest_diagnostic.kind != expected_kind:
        raise AssertionError("NMRPeak retained the wrong preparation provenance")
    if case["kind"] == "candidate":
        diagnostic = pending.record.latest_diagnostic
        if diagnostic.producer != "interpreter_candidate" or diagnostic.path != "/model_input/spectra/1H/peaks/0/multiplicity":
            raise AssertionError("NMRPeak lost the candidate issue's owned path")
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
        "kind": case["kind"],
        "job_ref": case["job_ref"],
        "execution_attempt_ref": started.record.execution_attempt_ref,
        "failure_code": command["failure_code"],
        "failure_message": command["failure_message"],
        "terminal_body_sha256": "sha256:" + sha256(replay.body).hexdigest(),
        "replayed": repeated.receipt.replayed,
    }


if __name__ == "__main__":
    main()
