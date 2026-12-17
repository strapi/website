# Strapi Updates

Strapi (`@strapi/*`) is updated monthly through Dependabot. Nothing is merged automatically: every update PR waits for validation.

## Rules

| Update type     | What happens                               | Merge                                  |
| --------------- | ------------------------------------------ | -------------------------------------- |
| Patch and minor | One grouped PR per month against `staging` | After validation                       |
| Major           | A separate grouped PR against `staging`    | After validation and a migration check |

- Only `@strapi/*` packages are covered.
- `@strapi/strapi` is pinned in the `catalog` of `pnpm-workspace.yaml`. The other `@strapi/*` packages are pinned in `apps/strapi/package.json`.
- Updates reach `main` through the usual `staging` → `main` release.

## Automation

- [`.github/dependabot.yml`](../.github/dependabot.yml): opens the PRs, labels them `dependencies` and `pr: chore`, and assigns the validator.
- [`.github/workflows/strapi-update-validation.yml`](../.github/workflows/strapi-update-validation.yml): requests a review from the validator, adds `ready-for-review` and posts a validation checklist. Major updates get a warning to read the Strapi migration guide.
- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml): runs on every PR against `staging`.

## Validation

Validator: `fonodi` (GitHub notification only).

1. CI is green.
2. Strapi admin starts and content loads on the preview/staging environment.
3. Release notes are checked for breaking changes. For majors, follow the Strapi migration guide.
4. After any schema change, run `cd apps/strapi && pnpm generate:types`.

To change the validator, update `assignees` in `dependabot.yml` and `VALIDATOR` in the workflow.
