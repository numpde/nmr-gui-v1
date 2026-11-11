Browser and API workflow lanes
==============================

Maintained entrypoints
----------------------

Commands require an explicit local `DOCKER_CONTEXT` and prepared digest-pinned
base images. The Make lanes enforce their dependency/build prerequisites.
Use the root Make entrypoints; this directory contains
both test entrypoints and supporting modules, not one automatically selected
browser inventory.

| Command | Scope |
| --- | --- |
| `make tests` | Unit and repository-check aggregate; excludes browser and signed lifecycle lanes. |
| `make tests/browser` | Production-shaped browser UI/layout cases, plus separate depiction/Worker cases; does not provision a live API. |
| `make tests/browser/startup` | The narrower workspace dev-startup browser scenario. |
| `make tests/signed-job-lifecycle` | Signed Job workflow against a disposable local API. |
| `make tests/signed-upload-lifecycle` | Signed Upload workflows against a disposable local API. |
| `make tests/signed-invitation-projects CANDIDATE_API_REVISION=<revision>` | Native Project invitation workflows; requires an explicit committed API candidate implementing those intents. |
| `make tests/api-fixture/check` | API fixture integrity and contract checks; does not run a signed browser workflow. |

The browser image runs Node's `node --test` with the Playwright library. There
is no Playwright Test configuration file. UI case membership is selected by
`docker/compose/tests.prod-shaped.yml` and `docker/compose/tests.depiction.yml`;
signed scenario
selection is owned by `tests/system/rehearse-signed-job-lifecycle.sh`. Scenario
helpers, including imported `*-proof.mjs` files, are not separate Make lanes.
The current flat layout does not require a taxonomy migration or empty helpers
configuration to become usable.

API source selection and proof limits
-------------------------------------

Job and Upload scenarios normally extract the receipt- and checksum-verified
bundled API source fixture. To select a different committed API revision, pass
`CANDIDATE_API_REVISION=<revision> NMR_API_REPO=<path>` to the signed target.
`NMR_API_REPO` alone does not select a candidate. Native Project invitation
qualification always requires the candidate selector.

The shared harness provisions a disposable local Compose topology, records
source/image identities and checks owned retirement. It does not operate
against an arbitrary external `NMR_API_ORIGIN`. External-origin testing remains
deferred. See [pinned client/API compatibility](../../notes/011_pinned_client_api_compatibility_20261015.txt)
for selection prerequisites and the distinction between fixture, candidate and
production evidence.

A target's existence or a passing fixture check does not qualify its workflows.
Layout/viewport assertions and molecule screenshot references cover their declared
cases; they are not a complete desktop/mobile workflow screenshot matrix. The
remaining coverage/design items are tracked in Chunk 10 of the
[implementation checklist](../../notes/002_nmr_gui_implementation_checklist_20260707.txt).

Browser layout contracts
------------------------

Use `assertStableLayout` from `layout-stability.mjs` for state transitions that
should leave visible content in place. It runs in the existing `make tests/browser`
lane. Description saving exercises Chromium and Firefox at two column widths;
card-action arming uses the same check in its existing Chromium interaction test.

Mount the real view that composes the controls, not just the button or a copy of
its markup. Declare named Playwright locators for the field or control, action
row, containing surface, and following content. Missing, ambiguous, hidden, and
zero-size anchors fail rather than silently reducing coverage. Failures identify
the scenario and anchor and include the old and new bounds.

The transition callback must expose the state being checked. Hold preparation
and in-flight states separately: comparing only idle and completion can miss a
row that appears briefly and disappears. Keep text and viewport unchanged during
each comparison; changing either can legitimately reflow content.

This checks visual position and size, including transforms. Do not use it to
forbid deliberate press feedback, disclosure expansion, growing input, or recovery
explanations. Test those behaviors with their own expectations. It does not
observe every animation frame or claim coverage of unexercised screens.

Keep scenario policy beside its test. Add shared machinery only for repeated
measurement work; no production annotations or registry of layout exceptions
are required. When extending coverage, verify that restoring the reported defect
actually makes the corresponding test fail.
