# Contributing to Rayo SMS TypeScript SDK

Thank you for your interest in contributing to the **Rayo SMS TypeScript SDK**! We welcome bug reports, enhancements,
documentation improvements, and pull requests from the community.

## Table of Contents

- [Getting Started](#getting-started)
- [Development Environment](#development-environment)
- [Project Structure](#project-structure)
- [Regenerating the API Types](#regenerating-the-api-types)
- [Coding Standards & Design Guidelines](#coding-standards--design-guidelines)
- [Running the Checks](#running-the-checks)
- [Opening a Pull Request](#opening-a-pull-request)
- [Releasing](#releasing)
- [Reporting Bugs or Security Issues](#reporting-bugs-or-security-issues)

---

## Getting Started

1. **Fork** the repository on GitHub:
   [`https://github.com/Rayo-SMS/rayo-sms-typescript-sdk`](https://github.com/Rayo-SMS/rayo-sms-typescript-sdk)
2. **Clone** your fork locally:
   ```bash
   git clone https://github.com/<your-username>/rayo-sms-typescript-sdk.git
   cd rayo-sms-typescript-sdk
   ```
3. **Create a feature or bugfix branch** from the default branch:
   ```bash
   git checkout -b feat/your-feature-name
   ```

---

## Development Environment

You need Node.js `24` for development (`.tool-versions` pins the exact version for
[asdf](https://asdf-vm.com/) and [mise](https://mise.jdx.dev/)) and npm, which comes with it. The published package
supports Node.js `22` or later.

Install the dependencies:

```bash
npm ci
```

---

## Project Structure

```text
.
├── .github/workflows/
│   ├── ci.yml                   # Every check, on Node.js 22, 24 and 26, for each pull request and each push to main
│   └── release.yml              # Publishes to npm when a GitHub Release is published
├── CHANGELOG.md                 # Notable changes, per release
├── scripts/
│   └── generate-types.ts        # Generates src/generated/openapi.ts from the OpenAPI spec
├── src/
│   ├── balance.ts               # GET /v1/balance_in_credits: result type and check
│   ├── callbacks.ts             # Delivery status callbacks: signature checks and payload type
│   ├── check-status.ts          # GET /v1/check_status: query, statuses, final-status helpers
│   ├── client.ts                # RayoSmsClient: options, requests, retries, error handling
│   ├── errors.ts                # RayoSmsError and its subclasses
│   ├── generated/
│   │   └── openapi.ts           # Generated API types: never edit by hand
│   ├── index.ts                 # The package's public exports
│   ├── is-record.ts             # Internal JSON object check
│   ├── list-messages.ts         # GET /v1/messages: query, message and page types, checks
│   ├── list-sender-ids.ts       # GET /v1/sender_ids: query, sender id and page types, checks
│   ├── list-sms-credit-sales.ts # GET /v1/sms_credit_sales: query, order and page types, checks
│   ├── pagination.ts            # Shared list query checks and the page-by-page iterator
│   ├── preview-sms.ts           # POST /v1/preview_sms: request and result types, checks
│   ├── rfc3339.ts               # Internal RFC 3339 date-time check
│   ├── schedules.ts             # Delete, disable and enable a schedule: result types, checks
│   ├── send-sms.ts              # POST /v1/send_sms: request and result types, checks
│   └── version.ts               # The SDK version, sent in the User-Agent header
├── tests/
│   ├── balance.test.ts          # getBalance()
│   ├── callbacks.test.ts        # Callback signatures, against vectors signed as the API signs
│   ├── check-status.test.ts     # checkStatus() and the delivery status helpers
│   ├── client.test.ts           # Client options, requests, errors, timeouts, cancelling
│   ├── helpers.ts               # A fake fetch and test values
│   ├── list-messages.test.ts    # listMessages() and messages(): queries, pages, iteration
│   ├── list-sender-ids.test.ts  # listSenderIds() and senderIds()
│   ├── list-sms-credit-sales.test.ts # listSmsCreditSales() and smsCreditSales()
│   ├── openapi-types.test-d.ts  # Type tests for the generated types
│   ├── preview-sms.test.ts      # previewSms() requests and checks
│   ├── retries.test.ts          # Retries of read requests, and none for sends
│   ├── schedules.test.ts        # deleteSchedule(), disableSchedule() and enableSchedule()
│   ├── send-sms.test.ts         # sendSms() requests, schedules and checks
│   └── version.test.ts          # VERSION matches package.json
├── tsdown.config.ts             # Builds dist/ as ESM and CommonJS, with type definitions
└── vitest.config.ts             # Test runner configuration
```

---

## Regenerating the API Types

`src/generated/openapi.ts` is generated from the API's OpenAPI spec. When the API changes, regenerate it from the
published spec of any brand (a local path or an `https` URL) and commit the result:

```bash
npm run generate:types -- https://<api-docs-host>/openapi.yaml
```

Every brand publishes the same API under its own name and domains, so the script removes the brand's name, domains,
code samples and the brand-specific callback signature header before generating. It fails if the output still names
the brand: extend the clean-up in `scripts/generate-types.ts` rather than editing the generated file. The output is
the same whichever brand's spec you use.

---

## Coding Standards & Design Guidelines

When contributing code, please follow these rules:

1. **No runtime dependencies**:
   - Use the built-in `fetch`, `URL` and Web Crypto (`globalThis.crypto.subtle`), not `node:` modules, in `src/`, so
     the SDK runs on Node.js 22+, Bun, Deno and serverless or edge runtimes.
2. **Types from the spec**:
   - Build request, response and callback types on `src/generated/openapi.ts` rather than writing them by hand, so
     a change in the API shows up as a type error.
   - Give every exported function and method an explicit return type.
3. **Domain-Agnostic Placeholders**:
   - Never hardcode specific business domain names in code, tests, or documentation.
   - Use `https://<base-url>` in documentation and `.example.invalid` (RFC 2606) in tests.
4. **No Real Credentials or Personal Data**:
   - Never include real API keys, signing secrets, or real phone numbers in code, tests, or commit history. Use
     dummy values (e.g. `00000000-0000-0000-0000-000000000000` and `306900000001`) in tests.
   - Tests never call the real API: they replace `fetch`.
5. **Server-side only**:
   - The API key acts as the whole account. Never add code or documentation that suggests using the SDK in a
     browser.

Prettier formats the code and ESLint (with `typescript-eslint`'s strict, type-checked rules) lints it. In `src/`,
ESLint also rejects Node.js built-in modules and globals such as `Buffer` and `process`, and exported functions
without an explicit return type.

---

## Running the Checks

All pull requests must include tests covering any new functionality or bug fixes. Run what CI runs:

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run check:package
```

`npm test` runs the unit tests (`tests/**/*.test.ts`) and the type tests (`tests/**/*.test-d.ts`).
`npm run check:package` checks the built package with [publint](https://publint.dev/) and
[Are the Types Wrong?](https://arethetypeswrong.github.io/), so that both `import` and `require` get the right code
and types.

---

## Opening a Pull Request

1. Ensure all the checks above pass.
2. Update `README.md` if your change introduces new public functions, types, or options.
3. Add an entry under `[Unreleased]` in `CHANGELOG.md` for every change that users of the SDK can notice.
4. Push your branch to your fork and open a Pull Request against `Rayo-SMS/rayo-sms-typescript-sdk`.
5. Fill out the Pull Request template clearly describing **what** changed and **why**.

---

## Releasing

Maintainers release from `main`, following [Semantic Versioning](https://semver.org/). Until 1.0, a minor version
may change the SDK's interface, and a patch version only fixes it.

1. **Open a release pull request.** Run `npm version <version> --no-git-tag-version`, set the same version in
   `src/version.ts` (a test checks they match), and in `CHANGELOG.md` rename `[Unreleased]` to `[<version>] - <date>`,
   with a new empty `[Unreleased]` above it and the comparison links at the bottom updated. Merge it once CI passes.
2. **Publish a GitHub Release** from `main` with the tag `v<version>` (for example `v0.1.0`), titled with the version,
   and the changelog's section as its notes. Tick "Set as a pre-release" for a version with a `-`, such as
   `0.2.0-beta.1`. The package's trusted publisher on npmjs.com must match the release workflow (see below).
3. **The release workflow publishes it.** `.github/workflows/release.yml` checks that the tagged commit is on `main` and
   that the tag matches `package.json`, runs every check (through `prepublishOnly`) and publishes to npm: under the
   `latest` tag, or `next` for a pre-release. npm signs in the workflow by trusted publishing (OIDC), so the
   repository holds no npm token, and adds a provenance statement.
4. **Check the result** on <https://www.npmjs.com/package/@rayo-sms/sdk>: the version, its provenance and the README.

If the workflow fails, fix the cause in a new pull request, delete the GitHub Release and its tag, and publish the
release again. A version already published to npm can never be published again: release the fix as the next patch
version.

**Setting up trusted publishing (once).** This was done for 0.2.0, the first version that the workflow published (0.1.0
was published by hand, because npm adds a trusted publisher only to a package that already exists). Do it again only
if the trusted publisher has to change, for example after renaming the workflow file. On npmjs.com, in the package's
**Settings → Trusted Publisher**, choose GitHub Actions with the organization `Rayo-SMS`, the repository
`rayo-sms-typescript-sdk` and the workflow file name `release.yml`, with no environment, and allow **npm publish**: a
new trusted publisher allows only `npm stage publish` by default, and the workflow runs `npm publish`. Add it just
before a release: a new trusted publisher expires if no publish uses it within 2 days (if that happens, delete it and
add it again). Keep **Publishing access** on "Require two-factor authentication and disallow bypass 2fa tokens", which
trusted publishing works with. npm's trusted publishing needs npm 11.5.1 or later, which the workflow installs.

---

## Reporting Bugs or Security Issues

- **Bugs & Enhancements**: Open a GitHub Issue describing the steps to reproduce, the Node.js (or other runtime)
  version, expected behavior, and actual behavior.
- **Security Vulnerabilities**: Please do **not** post sensitive security vulnerabilities in public issues. Report
  security concerns privately to the repository maintainers via GitHub Security Advisories.
