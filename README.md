# NMR workspace

Browser workspace for organizing NMR analysis jobs, choosing providers, uploading
inputs, and inspecting execution attempts and results. Using an API deployment
requires a signing credential and access to a Project.

## Development

Use Git, GNU Make, Bash, Python 3.12 or later and Docker with the Compose
plugin. Builds and JavaScript tooling run through the repository containers.
Host tools load their verified dependency into process memory before running.
Docker owns capture processes and their temporary storage.

Select the local Docker context once for this shell, initialize the pinned API
source, and prepare the shared local-development dependencies before starting
Vite:

```sh
export DOCKER_CONTEXT=my-context
git submodule update --init -- upstream/nmr-api
make integration/dev-local/prepare
make dev/solo/up NMR_API_ORIGIN=https://api.example.test
```

The `dev-local/prepare` hook supplies the host tools and cached Vite dependencies
shared by standalone and routed local development.

For a disposable local API, also prepare the Nginx gateway and the API runtime.
The API preparation command asks for its acquisition route and shared dependency
cache:

```sh
make integration/web/prepare
make -C upstream/nmr-api integration/fixture/prepare
make dev/api
```

This starts API services and a TLS gateway on `https://nmr.localhost:8443`.
It prints certificate and credential paths; Ctrl-C removes the disposable setup.

The standalone development server listens on loopback port 5177. The configured
API must support requests from the GUI's browser origin. Routed development and
production operation use the edge integration described by `make help`.

## Local tooling state

Keep local tools, review captures and retained diagnostics under the ignored
`./tmp/` directory. Host tools use `tmp/host-tools` and are included in topology
preparation. The standalone `make host-tools/prepare` command prepares only those
tools. Runtime supervisors use `tmp/runtime-stops`.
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
| Host tools | Explicit preparation verifies and atomically replaces one wheel. A directory lease protects cache reads and writes. Each command loads its dependency before starting work. | The next admission removes an interrupted download. Running commands own their imported code independently of the cache. |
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
make api-contract/generate API_CONTRACT_ROOT=/path/to/contracts
make tests API_CONTRACT_ROOT=/path/to/contracts
```

The GUI commits the generated client in `app/src/generated/nmr-api/`, without
keeping another copy of its JSON inputs. Generation runs offline with read-only
inputs and writes only generated client files; it refuses to change sources
mounted by a running GUI. Check mode verifies the generated client against the
selected input without writing. Runtime images contain only the generated
client. Signed integration tests separately require an admitted API source
checkout; selecting contract files does not select that runtime revision.

Prepare an API adoption from a clean local API checkout with its exact commit:

```sh
api_revision=$(git -C ../nmr-api-v1 rev-parse HEAD)
make api-source/update \
  NMR_API_REPO=../nmr-api-v1 CANDIDATE_API_REVISION="$api_revision"
```

GUI files and the Git index must be clean. If the API copy is missing or empty,
the command announces its initialization with the selected local source and exact
revision before writing. Git owns the checkout and retains its configured remotes;
all source transfer uses the selected local checkout. Existing work is preserved.
Stop any GUI lane mounting these sources with its owning `down` target before
preparation. The operation imports the selected commit from that local checkout
and regenerates contracts from the updated submodule. Existing
worktree and npm-deps locks protect the source switch and generation. It leaves
the dependency and generated-source changes uncommitted for review. Review and
commit the preparation, then run GUI validation and signed workflow checks
before deployment. A failed preparation retains its changes for inspection.
Production deployment continues to require a clean checkout.

If contract generation fails after importing the candidate, do not rerun the
source update against its uncommitted changes. Confirm the retained API checkout
is clean and still at the requested revision, fix the reported cause, then run
`make api-contract/generate` and `make api-contract/check-generated` with the same
`DOCKER_CONTEXT`. Generation shares the source-update worktree lock, including
across selected engines. Review the API revision and complete diff before
committing and qualifying. Fetch or checkout failures require inspecting the
retained source first and do not establish a candidate ready for generation.

The edge interface declares the same preparation through
`integration/{topology}/api-source/update`. Its `accepted_source_inputs` are Make
command-line assignments, distinct from the existing topology environment.

The separate `integration/{dev-local,dev,web}/prepare` hook prepares deployment
dependencies. It reuses the host-tool archive, pulls only missing digest-pinned
base images, and ensures the lockfile-derived npm image through its existing
owner. Development prepares Node and the Python probe. Web also prepares Nginx.
Browser images are outside these deployment lanes. A complete warm cache needs
no acquisition or dependency rebuild. Preparation changes neither GUI source nor
running services. Failed preparation leaves acquired cache entries reusable.

The receipt declares `prepare_target` and an empty `accepted_prepare_inputs`
list. Preparation uses the existing selected Docker context and needs no new
settings. The edge wizard can invoke it through `PREPARE=1`, before source
adoption and dependency-sensitive checks. `YES=1` confirms a plan without
requesting preparation. Direct integration checks remain read-only; integration
startup requires the prepared npm image and verifies generated sources under
the existing dependency lease before starting services.

## Checks

Component/API behavior and type guarantees belong in `tests/unit/normative`.
Runtime and host-script behavior belongs in `tests/integration`.
Source ownership, repository layout and build-artifact policy belong in
`tests/repo-checks`, alongside fixtures that test those policy detectors.

```sh
make tests
make web/test/runtime
make tests/browser
```

When both browser test images are already built on the same engine, compare
their shared layers:

```sh
make tests/images/shared-browser-layers
```

This read-only check requires the first four filesystem layers (OS, Node,
Node license, and Chromium/Firefox) to match. Later WebKit and dependency layers
may differ. It uses `BROWSER_TESTS_IMAGE` and `API_BROWSER_TESTS_IMAGE`, which can
be overridden on the Make command line, and needs no API checkout. Missing images,
incompatible platforms or different shared layers fail the check. It runs
separately from `make tests`, which does not require a built API browser image.

Select individual unit test files through the same container lane:

```sh
make tests/unit \
  TEST_FILES='tests/unit/normative/column-filter.test.tsx tests/unit/normative/workspace.test.tsx'
```

`TEST_FILES` accepts space-separated existing test-file paths under the selected
suite. Omitting it runs the full suite. The complete suite type-check still runs
before the selected Vitest files. Flags, glob patterns, missing files, symlinks,
and paths outside that suite are rejected. `tests/repo-checks` accepts the same
selector for its Vitest portion; its host preflights and Python checks still run.

[Browser and signed integration instructions](tests/e2e/README.md) describe the
maintained lanes and their prerequisites. Signed Job and Upload targets run
against the selected API source locally and in the signed GitHub CI jobs.
Those jobs prepare API dependencies through its fixture preparation command.
Passing scenarios establish compatibility for their exercised workflows.

## Welcome appearance review

Render the actual welcome in isolated headless Chromium without a running stack
or shared browser session:

```sh
make ui-review/welcome
```

The command prints its output directory under `tmp/ui-review/welcome/latest`.
It receives light/dark PNGs and a JSON manifest with source
fingerprints, painted fonts and layout observations. The lane has no external
network access and mounts application source read-only. It renders the real
React/Markdown/CSS through Vite; the screenshots reflect that browser environment.

Compare job-card reference treatments using production components and synthetic
fixtures in the same isolated renderer:

```sh
make ui-review/references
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

Run `make tests/review-output` to verify actual
capture cancellation, output byte and inode exhaustion, and a lost teardown
reply. Each case checks ordinary-command recovery and absence of retained
containers or volumes. Routine CI runs this isolated lane as well as the
offline lifecycle fixtures in repository checks.
