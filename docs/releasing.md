# Releasing Cubit

## Build and release flow

The release workflow builds Windows x64 (NSIS installer), Linux x64 (AppImage and deb), and macOS x64 and arm64 (DMG and ZIP). It uses Windows, Ubuntu 22.04, and macOS 15 GitHub runners. Both Mac architectures are built together so their update metadata is generated together. Architecture-specific filenames keep assets distinct.

1. Merge a pull request into `main`. The merge starts the release workflow; there are no tags to push.
2. The workflow takes the highest version tag and adds one to the patch number, so `0.1.2` is followed by `0.1.3`. To start a new series, set a higher `version` in `package.json`, for example `0.2.0`, before merging. Otherwise leave `package.json` alone: the tags record what was released, and CI writes the chosen version only into the packaged build.
3. Every platform builds. The final job checks that every installer and every updater feed (`latest.yml`, `latest-linux.yml`, `latest-mac.yml`) exists. Then it creates a draft [release in this repository](https://github.com/Vistula-Dev/cubit/releases) with generated notes, uploads everything, and publishes the release last, which also creates the tag. A release that is missing assets is never visible to installed apps. Edit the release notes afterwards if needed.
4. If a job fails, use **Re-run failed jobs** on that run, or merge a fix. Do not use **Re-run all jobs** on an old run: it would publish old code under a new version.

Merges made while a release is running wait for it. If several are waiting, only the newest runs, and it contains the others.

The public maintainer contact in package metadata is `itrujnara@wp.pl`.

### Moving from cubit-releases

Cubit 0.1.2 and earlier read updates from [Vistula-Dev/cubit-releases](https://github.com/Vistula-Dev/cubit-releases/releases). Copy the first release made by this workflow there once, so those installs move to this repository:

```sh
gh release download <version> -R Vistula-Dev/cubit -D bridge
gh release create <version> bridge/* -R Vistula-Dev/cubit-releases --latest --title "Cubit <version>" --notes "Updates now come from Vistula-Dev/cubit."
```

Then delete the `RELEASES_TOKEN` secret. Keep the `cubit-releases` repository, so installs that have not updated yet still can.

electron-builder writes `publish` from `electron-builder.yml` into the packaged `app-update.yml`, so changing the feed only reaches users who install a build made after the change.

## In-app updates

Cubit checks the latest published release at launch and every four hours using `electron-updater`. A newer version downloads in the background. A restart button then appears in the sidebar and under **Settings → Updates**. Restarting goes through Cubit's normal shutdown: it asks before stopping an active Implementation Run, stops providers, and saves conversations. Then it installs silently and relaunches. If the user ignores the update, it installs on the next quit. Development builds (`pnpm dev`) never check.

There is a single stable channel, so every merge into `main` is an update for everyone. To pull a bad release, turn it back into a draft, or delete it but keep its tag, so the previous release becomes latest again and the version number is not reused. Apps that already installed it stay on it until a newer version ships, so fix forward with a higher version.

macOS can only apply updates to a signed app. Unsigned Mac builds download updates but fail to install them. Windows installs work unsigned, with the SmartScreen warnings described below.

GitHub provides native Windows, Linux, and macOS runners, free for public repositories. `macos-15` is arm64; `macos-15-intel` is available if a separate native Intel build becomes necessary. [GitHub runner reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)

## Building from Windows

Run `pnpm install --frozen-lockfile`, then `pnpm build:win`. Outputs go to `dist/`. A native Windows build is the simplest local path.

For Linux, use a separate checkout and dependency installation inside WSL2 Ubuntu, or a Linux Docker container with Linux build tools. Run `pnpm install --frozen-lockfile` and `pnpm build:linux` there. Do not reuse Windows `node_modules`: Cubit includes the native `node-pty` dependency. Docker's `electronuserland/builder` image supplies Linux packaging dependencies; pin an appropriate image version and ensure its Node/pnpm versions match the project. These are alternatives to the Linux CI job, not verified local build recipes. [electron-builder v26 multi-platform guidance](https://www.electron.build/v26/docs/features/multi-platform-build/)

Windows cannot produce a signed, notarized Mac release. macOS signing requires macOS; use the workflow's Mac runner or a Mac with Xcode tools. Native dependencies also limit cross-platform builds, even when electron-builder can package a target. The Mac job requests both architectures, but each produced application still needs testing on its target hardware. [electron-builder v26 platform limits](https://www.electron.build/v26/docs/features/multi-platform-build/)

## Signing status and repository secrets

No signing credentials or Apple Developer membership are configured initially. Builds can proceed without signing, with an explicit workflow warning. Windows users should expect publisher/SmartScreen warnings; Mac downloads will not satisfy the normal Developer ID and notarization checks. Unsigned artifacts are suitable for initial testing, not a claim of trusted distribution.

Add secrets under **Settings → Secrets and variables → Actions** in the repository. Supply the complete platform set; partial signing configuration fails. Once credentials are supplied, signing or notarization failures must fail the build. Never commit private keys, certificates containing private keys, or passwords.

| Secret                        | Value                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `WIN_CSC_LINK`                | Base64 PKCS#12 (`.pfx`/`.p12`) Windows signing identity, only if you legitimately have an exportable identity |
| `WIN_CSC_KEY_PASSWORD`        | Password protecting that Windows identity                                                                     |
| `MAC_CSC_LINK`                | Base64 `.p12` containing the Developer ID Application certificate and its private key                         |
| `MAC_CSC_KEY_PASSWORD`        | Password protecting the Mac identity                                                                          |
| `APPLE_ID`                    | Apple Account email used for notarization                                                                     |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password for that account                                                                        |
| `APPLE_TEAM_ID`               | Apple Developer team identifier                                                                               |

The workflow maps the `MAC_CSC_*` secrets to electron-builder's `CSC_LINK` and `CSC_KEY_PASSWORD`. The `WIN_CSC_*` names are recognized directly. Base64 is an encoding, not encryption. [electron-builder v26 signing variables](https://www.electron.build/v26/docs/features/code-signing/) The Apple credentials authenticate notarization separately from certificate signing. [electron-builder v26 notarization](https://www.electron.build/v26/docs/notarization/)

## Obtaining Windows signing

A newly purchased public Windows code-signing certificate normally cannot be downloaded as a portable private-key PFX. Since June 2023, standard certificates also require certified hardware key storage. Ask a CA such as DigiCert about its supported hardware token, HSM, or cloud signing service and CI integration before purchasing. A USB token generally requires a runner with access to that token. The optional PFX secrets above do not integrate hardware or cloud services by themselves. [DigiCert key-storage requirements](https://knowledge.digicert.com/general-information/new-private-key-storage-requirement-for-standard-code-signing-certificates-november-2022)

[Microsoft Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/overview), formerly Trusted Signing, is a cloud alternative with managed HSM keys. Start with its [official setup guide](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart): create an account, complete identity validation, and create a Public Trust certificate profile. EU organizations are eligible; individual eligibility currently covers only the US and Canada. A project name or GitHub organization alone does not establish legal-organization eligibility. Check eligibility before enrolling.

The Windows workflow supports Artifact Signing through electron-builder v26's `win.azureSignOptions`. Create an Azure App Registration/service principal and grant it the **Trusted Signing Certificate Profile Signer** role for the certificate profile. Configure the following repository Actions variables and secrets:

| Setting                     | Kind     | Value                                             |
| --------------------------- | -------- | ------------------------------------------------- |
| `AZURE_SIGNING_ENDPOINT`    | Variable | Account endpoint for the selected Azure region    |
| `AZURE_SIGNING_ACCOUNT`     | Variable | Artifact Signing account name                     |
| `AZURE_CERTIFICATE_PROFILE` | Variable | Public Trust certificate profile name             |
| `AZURE_TENANT_ID`           | Secret   | Microsoft Entra tenant ID                         |
| `AZURE_CLIENT_ID`           | Secret   | App Registration application/client ID            |
| `AZURE_CLIENT_SECRET`       | Secret   | App Registration secret value, not its identifier |

Setting `AZURE_SIGNING_ENDPOINT` selects cloud signing and requires the other five settings. The workflow supplies the endpoint, account, profile, and publisher name `Vistula Development` to electron-builder, and requires signing to succeed. The validated certificate's Common Name must match that publisher name; adjust the configured publisher to the verified legal name if necessary. [electron-builder v26 Azure integration](https://www.electron.build/v26/docs/features/code-signing/code-signing-win/)

Without the Azure endpoint, the workflow uses the optional `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` PFX path. With neither method configured, it warns and builds unsigned. Azure takes precedence when its endpoint is configured. No local signing dependency needs to be added for this CI setup.

Do not promise that signing removes all SmartScreen warnings immediately: publisher reputation can still need to build. [Microsoft signing guidance](https://learn.microsoft.com/en-us/windows/msix/package/sign-msix-package-guide)

## Obtaining Apple signing and notarization

1. [Enroll in the Apple Developer Program](https://developer.apple.com/programs/enroll/). Membership is currently USD 99 per year, with local pricing; organization enrollment requires a legal entity and normally a D-U-N-S number. Choose individual or organization enrollment according to the actual legal publisher.
2. On a Mac, create a **Developer ID Application** identity using Xcode or Apple's certificate-request process. An App Store distribution certificate is the wrong type for these downloads. See [Apple's Developer ID instructions](https://developer.apple.com/help/account/certificates/create-developer-id-certificates).
3. Export the identity from **Xcode → Settings → Accounts → team → Manage Certificates → Export Certificate** as a password-protected `.p12`. It must include the matching private key; the downloaded `.cer` alone cannot sign. Encode the `.p12` as base64 for `MAC_CSC_LINK` and store its password separately. [Apple identity export instructions](https://developer.apple.com/documentation/xcode/sharing-your-teams-signing-certificates)
4. Enable two-factor authentication for the Apple Account, then generate an [app-specific password](https://support.apple.com/en-us/102654) at account.apple.com. Store it with the account email and Developer team ID in the secrets listed above. Use the Apple Account email, which may differ from the project's contact email.

Normal direct distribution requires valid Developer ID signatures, Hardened Runtime, appropriate entitlements, and successful notarization. Apple's service checks the submission and issues a ticket; stapling makes that ticket available offline. The macOS workflow handles these steps when the complete credential set is present. [Apple notarization requirements](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)

## Release verification

Before recommending a release to users, install and launch each platform/architecture artifact, exercise a terminal session (`node-pty`), and check the publisher/signature. For a signed Mac build, also inspect Gatekeeper/notarization acceptance on a downloaded artifact. Packaging success alone does not establish runtime compatibility or trust. These cross-platform builds and installation checks have not been performed as part of this documentation research.
