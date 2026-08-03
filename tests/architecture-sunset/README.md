# Workspace architecture sunset suite

This suite states the intended end-state workspace architecture. It is deliberately separate from the ordinary unit and repository-check lanes and is expected to return non-zero until every destination contract is satisfied.

Run from the app working directory in the same dependency environment used by repository checks, with the repository `tests/` tree available as `tests/`:

```sh
./node_modules/.bin/tsc --noEmit --project tsconfig.architecture-sunset.json
./node_modules/.bin/vitest run --config vite.architecture-sunset.config.ts
```

The suite contains no skipped, todo, or expected-failure tests and no current-offender allowlist.
