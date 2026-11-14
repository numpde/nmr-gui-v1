# NMR workspace

Browser workspace for organizing NMR analysis jobs, choosing providers, uploading
inputs, and inspecting execution attempts and results. Using an API deployment
requires a signing credential and access to a Project.

## Development

Use Git, GNU Make, Bash, Python 3 and Docker with the Compose plugin. Builds and
JavaScript tooling run through the repository's container lanes. Select a local
Docker context explicitly:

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

## API source

`upstream/nmr-api` is a private Git submodule shared by signed integration tests
and deliberate contract updates. Authorized developers initialize it with:

```sh
git submodule update --init -- upstream/nmr-api
```

Ordinary GUI builds and public checks use the committed API snapshots and
generated client. They do not require access to the API repository. The adopted
API revision is recorded by the submodule commit; updates to that pin and its
client artifacts are reviewed together.

## Checks

```sh
make tests DOCKER_CONTEXT=my-context
make web/test/runtime DOCKER_CONTEXT=my-context
make tests/browser DOCKER_CONTEXT=my-context
```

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
