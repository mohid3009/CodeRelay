# Making changes reviewable

A maintainer needs to know what changed, why it matters and how to reproduce the result.

## Trace the implementation

- [CONTRIBUTING.md](../../CONTRIBUTING.md)
- [.github/workflows/check.yml](../../.github/workflows/check.yml)
- [scripts/package.mjs](../../scripts/package.mjs)

The verification workflow runs root scripts across three OS families. package.mjs copies licensing files, invokes vsce on bundled output and emits the standalone server. The separate release workflow is manually triggered.

## Why it works and what it costs

A checked-in lockfile and bundled artifact reduce installation drift. Bundling also requires license review and careful tests for accidental external dependencies.

## Failure to watch for

A source tree can hide a missing packaged dependency. An installed VSIX in an unrelated directory exercises the real shipping boundary.

## Exercise

Pick a first contribution from ROADMAP.md and draft a PR summary with reproduction, tests, remaining risk and review questions.

## Interview practice

**Why separate packaging from publishing?**

Packaging is repeatable and can run without publisher credentials. Publication creates an external commitment under a specific identity and requires explicit authorization, release review and a version decision.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
