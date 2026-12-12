# NMR workspace

Browser workspace for organizing NMR analysis jobs, choosing providers, uploading
inputs, and inspecting execution attempts and results. Using an API deployment
requires a signing credential and access to a Project.

## Development

Use Git, GNU Make, Bash, Python 3.12 or later and Docker with the Compose
plugin. Builds and JavaScript tooling run through the repository containers.
Host tools and GUI captures require Linux cgroup v2 with a writable delegation
that supports `cgroup.kill`. Commands use that delegation directly to supervise
descendants and recover abandoned consumers on the next invocation. CI uses
the runner system manager to prepare and retire its delegation.

Select a local Docker context explicitly:

```sh
make help
make docker/base-images/pull DOCKER_CONTEXT=my-context
make dev/solo/up DOCKER_CONTEXT=my-context NMR_API_ORIGIN=https://api.example.test
```

For a disposable local API, initialize the API source below and prepare its
runtime prerequisites, then run:

```sh
make dev/api DOCKER_CONTEXT=my-context
```

This starts API services and a TLS gateway on `https://nmr.localhost:8443`.
It prints certificate and credential paths; Ctrl-C removes the disposable setup.

The standalone development server listens on loopback port 5177. The configured
API must support requests from the GUI's browser origin. Routed development and
production operation use the edge integration described by `make help`.

## Local tooling state

Keep local tools, review captures and retained diagnostics under the ignored
`./tmp/` directory. Host tools use `tmp/host-tools`, prepared explicitly with
`make host-tools/prepare`. Runtime supervisors use `tmp/runtime-stops`.
Ordinary builds exclude this directory from their Docker context.

Each review or diagnostic command must own its run directory under `tmp/`,
capture bounded evidence, and automatically release superseded captures and
scratch when consumers finish. Routine operation must require no manual cleanup
or separate cleanup setup. Reusable helpers belong in the maintained source
tree. Record durable conclusions and validation in tracked notes rather than
relying on local transcripts.

Operation scratch uses private temporary directories and cleanup on exit,
including failure and interruption. Preserve receipts and borrowed inputs
until engine resource retirement is confirmed. Stop the owning runtime before
removing its supervisor state. Cleanup must preserve active work, unresolved
recovery inputs and outputs explicitly retained by the user.

The lifecycle owners use the following states. Repeating the owning command
performs safe recovery. No separate cleanup command is needed.

| Owner | State and transition | Release condition |
| --- | --- | --- |
| Host tools | Explicit preparation builds `.host-tools-stage`, validates it, then atomically publishes `host-tools`. Readers hold a shared lease and preparation holds an exclusive lease. | Retired staging is removed on exit or the next admission. A verified cache remains reusable. |
| Review capture | A kind-specific lease protects `.pending` through capture, transfer and engine retirement. Complete output atomically replaces `latest` or bounded `failed` diagnostics. | Confirmed retirement permits publication and scratch release. Unknown retirement retains inputs for the same command to retry. |
| Explicit export | The parent directory lease protects one destination-specific stage. Publication refuses an existing destination. | The next export recovers retired staging. Published exports belong to the user and are never removed automatically. |
| Runtime stop | A directory lease protects request creation until the file lease is held. The request is then published. Accepted teardown has an `incomplete-*` record until exact teardown succeeds. | Ordinary admission removes unlocked request records. Active requests and unresolved teardown remain barriers to startup. |
| Review source | The isolated container copies app inputs into private temporary storage and runs the capture from those exact hashed bytes. | The launcher releases its snapshot on completion. Container retirement releases remaining private temporary storage after interruption. |

Ownership checks preserve foreign data. If a reserved path belongs to another
owner, identify that owner and wait for its consumers to stop before moving the
conflicting state. Then repeat the same command. Do not manufacture an owner
marker or delete a path to bypass admission.

## API source

Contract generation and contract-aware checks read files directly from
`API_CONTRACT_ROOT`. Its default is `upstream/nmr-api/nmr_api`, supplied by the
private API submodule. Authorized developers can initialize that checkout with:

```sh
git submodule update --init -- upstream/nmr-api
```

GitHub Actions checks out the same pinned revision using the repository secret
`NMR_API_READONLY_DEPLOY_KEY`, a dedicated read-only deploy key on `nmr-api-v1`.
The checkout action removes its credentials before running the validation lanes.

The input can instead be any directory containing these files; Git metadata is
not required:

```text
public/openapi/openapi.v1.json
security/user_private_signing_schema/user_private_signing.v1.schema.json
security/user_private_signing_schema/user_private_signing.v2.schema.json
```

Select the same root with a Make command-line assignment for generation and
subsequent checks/builds:

```sh
make api-contract/generate DOCKER_CONTEXT=my-context API_CONTRACT_ROOT=/path/to/contracts
make tests DOCKER_CONTEXT=my-context API_CONTRACT_ROOT=/path/to/contracts
```

The GUI commits the generated client in `app/src/generated/nmr-api/`, without
keeping another copy of its JSON inputs. Generation runs offline with read-only
inputs and writes only generated client files; it refuses to change sources
mounted by a running GUI. Check mode verifies the generated client against the
selected input without writing. Runtime images contain only the generated
client. Signed integration tests separately require an admitted API source
checkout; selecting contract files does not select that runtime revision.

## Checks

Component/API behavior and type guarantees belong in `tests/unit/normative`.
Runtime and host-script behavior belongs in `tests/integration`.
Source ownership, repository layout and build-artifact policy belong in
`tests/repo-checks`, alongside fixtures that test those policy detectors.

```sh
make tests DOCKER_CONTEXT=my-context
make web/test/runtime DOCKER_CONTEXT=my-context
make tests/browser DOCKER_CONTEXT=my-context
```

When both browser test images are already built on the same engine, compare
their shared layers:

```sh
make tests/images/shared-browser-layers DOCKER_CONTEXT=my-context
```

This read-only check requires the first four filesystem layers (OS, Node,
Node license, and Chromium/Firefox) to match. Later WebKit and dependency layers
may differ. It uses `BROWSER_TESTS_IMAGE` and `API_BROWSER_TESTS_IMAGE`, which can
be overridden on the Make command line, and needs no API checkout. Missing images,
incompatible platforms or different shared layers fail the check. It runs
separately from `make tests`, which does not require a built API browser image.

Select individual unit test files through the same container lane:

```sh
make tests/unit DOCKER_CONTEXT=my-context \
  TEST_FILES='tests/unit/normative/column-filter.test.tsx tests/unit/normative/workspace.test.tsx'
```

`TEST_FILES` accepts space-separated existing test-file paths under the selected
suite. Omitting it runs the full suite. The complete suite type-check still runs
before the selected Vitest files. Flags, glob patterns, missing files, symlinks,
and paths outside that suite are rejected. `tests/repo-checks` accepts the same
selector for its Vitest portion; its host preflights and Python checks still run.

[Browser and signed integration instructions](tests/e2e/README.md) describe the
maintained lanes and their prerequisites. Signed Job and Upload targets run
locally against the selected API source. Public GUI CI does not establish signed
API compatibility.

## Welcome appearance review

Render the actual welcome in isolated headless Chromium without a running stack
or shared browser session:

```sh
make ui-review/welcome DOCKER_CONTEXT=my-context
```

The command prints its output directory under `tmp/ui-review/welcome/latest`.
It receives light/dark PNGs and a JSON manifest with source
fingerprints, painted fonts and layout observations. The lane has no external
network access and mounts application source read-only. It renders the real
React/Markdown/CSS through Vite; the screenshots reflect that browser environment.

Compare job-card reference treatments using production components and synthetic
fixtures in the same isolated renderer:

```sh
make ui-review/references DOCKER_CONTEXT=my-context
```

Reference captures go under `<UI_REVIEW_NAME>/` in
`tmp/ui-review/references/latest`.
They include light/dark comparisons, narrow and enlarged-text layouts, explicit
expansion, and keyboard/copy observations. Proposed styling
is confined to the review fixture; it does not change workspace styles.

Each lane automatically keeps its latest successful bundle and at most one
failed bundle. A successful rerun releases the failed capture. Each bundle is
limited to 32 files and 64 MiB, and each command log to 1 MiB. Files borrowed by
an unresolved container are retained until the next invocation confirms
retirement. Normal runs need no cleanup command or scheduled task.

For an explicitly retained export, set `UI_REVIEW_DIRECTORY` to a new directory.
Existing destinations are preserved and refused. Exports remain outside
automatic retention. Existing tracked captures under `ui-review/` also remain
retained records.

Run `make tests/review-output DOCKER_CONTEXT=my-context` to verify actual
capture cancellation, output byte and inode exhaustion, and a lost teardown
reply. Each case checks ordinary-command recovery and absence of retained
containers or volumes. Routine CI runs this isolated lane as well as the
offline lifecycle fixtures in repository checks.
