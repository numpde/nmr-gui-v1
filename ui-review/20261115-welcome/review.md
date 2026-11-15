# Welcome appearance review

2026-11-15. Actual application renders; all application changes are welcome-scoped.

## Panel and scoring

Five independent GPT-6.1 Sol critics, medium reasoning, each assigned a separate aspect. No target score or other critic's findings disclosed. Score 10 means no material improvement warranted within the assigned scope; this is a scoped review judgment, not a universal usability guarantee.

The initial broad briefs overlapped; their 6.3/6.4/5.8 scores are retained in round-00-review.md as diagnosis, not used for acceptance. The panel was restarted with non-overlapping scopes at the user's request.

| Aspect | Scoped baseline | First revision | Intermediate headless | Round 07 |
| --- | ---: | ---: | ---: | ---: |
| Information hierarchy and grouping | 7.8 | 10.0 | 10.0 | 10.0 |
| Typography and reading rhythm | 7.0 | 10.0 | 8.5 | 10.0 |
| Color, themes and surfaces | 7.8 | 10.0 | 10.0 | 10.0 |
| Visible action affordances | 7.8 | 10.0 | 8.5 | 10.0 |
| Responsive containment and keyboard access | — | — | 8.0 | 10.0 |

## Round 07 independent findings

- Hierarchy: scientific purpose leads; access instructions are grouped; GUI and its walkthrough precede the agent API; tandem work follows introduction of both interfaces. No regrouping warranted.
- Typography: real regular and bold faces distinguish body, title, headings and lead links. Body size, line height, line lengths and paragraph rhythm are comfortable. No material residual.
- Color: neutral surfaces, underlined blue links and one primary blue action retain equivalent roles across themes. Body contrast: 16.52:1 light / 13.09:1 dark. Link contrast: 7.11:1 / 9.49:1. Continue: 6.79:1 / 6.83:1. Ratios derive from the computed color pairs in the manifest.
- Action affordances: Welcome is a static heading, links identify destinations, and Continue is the single enabled footer action. The static focus outline no longer suggests a false control.
- Responsive/keyboard: all eight capture observations have title focus, opening scrollTop=0, no horizontal overflow and visible Continue. The maintained Chromium/Firefox browser contract passes forward/reverse control reachability, focus confinement, interactive focus outlines, keyboard body scrolling, Enter dismissal, About focus restoration and unchanged workspace scroll.

## Iteration decisions

1. Add native Markdown headings and a list grouping GUI plus video separately from API; retain all approved prose and links.
2. Apply welcome-only spacing, theme palette colors, a scrollable reading body and a persistent dismissal footer.
3. Move initial focus to the static title. Previous default email focus skipped 249px of body content on narrow screens and 368px with enlarged text.
4. Keep padding responsive at combined narrow/enlarged sizes.
5. Inspect actual painted fonts: Linux's default family lacked a real bold face. Select complete conventional families within the welcome only; keep global font synthesis disabled. Final metadata records LiberationSans regular and LiberationSans-Bold.
6. Remove only the static heading's misleading default outline. Retain and test focus-visible outlines on every link and the button.

## Capture and implementation audits

The headless lane renders the actual /v1b app, React component, Markdown and CSS through Vite. It does not recreate the design in another template or connect to the shared browser. A fresh profile and review runtime config are used; API access is not needed. The container has no network or published ports, read-only source, one selected output bind, mapped host-write identity and owned one-off cleanup.

Two initial capture-harness defects were fixed: required sourceCommit:null in review runtime config, and useful console/startup evidence instead of a bare timeout. The existing toolbar's overlap-hiding behavior is preserved; constrained captures open About through its supported keyboard path.

A fresh final code auditor found no actionable defect and independently checked that listed input hashes and PNG hashes match the round-07 manifest. Source fingerprints cover named files, not every dependency; renderer/system-font differences on other hosts are not claimed away.

## Evidence and limits

- Current images: round-08-light.png and round-08-dark.png. They are byte-identical to the panel-reviewed round-07 pair.
- Current provenance, actual painted fonts and geometry: round-08-capture.json. Round 07 preserves the panel evidence.
- Eleven focused unit tests passed.
- Sixty-four focused repository shape/theme checks and 94 repository Python checks passed, with the maintained host preflights intact.
- Ten maintained About/welcome browser tests passed in Chromium and Firefox; the lane's additional 41 browser cases passed.
- Combined 320×390 with 32px text remains accessible but needs substantial body scrolling. Screen-reader announcements, touch scrolling and WebKit welcome behavior were not qualified by this focused contract.
- No global palette, base CSS, workspace component or workspace layout changes. Underlying workspace scroll preservation is tested in both browsers.

Reproduce with:

    make ui-review/welcome DOCKER_CONTEXT=nmr-app UI_REVIEW_DIRECTORY=ui-review/20261115-welcome UI_REVIEW_NAME=review

The lane writes two PNGs and a JSON manifest to the selected folder. Early rounds used the existing shared window; rounds 02 onward use isolated headless Chromium. Prior captures are retained for audit.

## Tooling-policy corrections

The first focused repository run caught capture defaults and output permissions that had not yet followed existing ownership policy. Keep a single Make-owned default, require its downstream Compose/Node input, explicitly review only the capture output bind, and cover capture in mapped-host-identity checks. Generated review artifacts are allowed at repo root but explicitly excluded from source-check container mounts. The existing JSON-preview parse inventory now names its already-approved read-only format-detection owner; no workspace implementation changed. The fresh source audit accepted these narrow corrections; the subsequent repository run passed.
