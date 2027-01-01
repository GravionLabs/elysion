# ADR 0040: CodeQL runs on the release pull request and weekly

- Status: Accepted (2027-01-01, by the product owner)
- Date: 2027-01-01
- Issues: #1300

## Context

CodeQL ran on every pull request, on every push to `main` and once a week, with a workflow of this repository. Most pull
requests go into `release/next`, and their changes reach `main` together through one release pull request.

## Decision

- CodeQL runs on the release pull request into `main` and once a week on `main`.
- The repository calls the shared workflow `GravionLabs/ci/.github/workflows/codeql.yml@v1`. The languages and the C# build
  stay as they were.

## Consequences

- Fewer runs, and one definition of the analysis for all repositories.
- A finding shows on the release pull request, not on the pull request that brought it in.
- A pull request into `main` from another branch than a release branch is not analyzed; the weekly run covers it.
