Thanks for helping make Story Town safe for everyone.

## Security

Story Town takes the security of its code seriously. This repository is **source available** under the Story Town
Community License (see `LICENSE`), and independent review is welcome.

Story Town has **no bug bounty program**, so reports are not eligible for rewards. With your permission, we will
credit you by name (or handle) in the release notes of the version that fixes what you found.

**Please know what "installed locally" means.** "Installed locally" does NOT mean "AI runs locally". Story Town sends
your prompts and media to the AI maker you pick, on your own keys. Only your own GPU / ComfyUI keeps everything on
your machine.

## Supported Versions

Only the newest release gets security fixes. Please update to it before reporting.

| Version              | Supported          |
| -------------------- | ------------------ |
| newest release       | :white_check_mark: |
| any earlier release  | :x:                |

## Reporting Security Issues

If you believe you have found a security vulnerability in Story Town, please report it to us through coordinated
disclosure.

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Instead, please report it privately:

  * **Preferred:** GitHub's private vulnerability reporting: the **Security** tab of this repository → **Report a vulnerability**.
  * **Or by email:** the owner's contact address in `README.md` (the "Licence: source available" section).

Please include as much of the information listed below as you can to help us better understand and resolve the issue:

  * The type of issue (e.g., buffer overflow, SQL injection, or cross-site scripting)
  * Full paths of source file(s) related to the manifestation of the issue
  * The location of the affected source code (tag/branch/commit or direct URL)
  * Any special configuration required to reproduce the issue
  * Step-by-step instructions to reproduce the issue
  * Proof-of-concept or exploit code (if possible)
  * Impact of the issue, including how an attacker might exploit the issue

This information will help us triage your report more quickly.

We will reply within 7 days to say we received it, keep you updated while we work on it, and tell you whether the
report was accepted or declined, and why.

## Software parts list

Every release ships `sbom.cdx.json` (an OWASP CycloneDX software parts list of the production npm packages) and
`THIRD-PARTY-NOTICES.md` (each package's licence and repository, plus the models and code credited in
`src/lib/credits.ts`).

<!-- Copied from GitHub's own SECURITY.md (https://github.com/github/.github/blob/main/SECURITY.md, commit b26f54a,
     no licence declared on that repo) — the structure GitHub's docs ask for:
     https://docs.github.com/en/code-security/getting-started/adding-a-security-policy-to-your-repository
     Headings, the "do not report through public issues" line and the information list are GitHub's words, unchanged;
     the GitHub-specific facts (bug bounty, email, safe harbor) are replaced with Story Town's. -->
