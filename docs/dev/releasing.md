# Releasing

The **Release** workflow ([`release.yml`](https://github.com/golubevcg/takes/blob/main/.github/workflows/release.yml)) builds the installers on GitHub's machines:

| System  | Files                                  | Needs                                                    |
| ------- | -------------------------------------- | -------------------------------------------------------- |
| Windows | `.exe` installer, `.msi`               | Windows 10 or later                                      |
| macOS   | One `.dmg` for Apple silicon and Intel | macOS 13.3 or later                                      |
| Linux   | `.deb`, `.AppImage`                    | glibc 2.39 or later (Ubuntu 24.04, Debian 13, Fedora 40) |

## Make a release

1. Set the new version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. Run `npm install` and `cargo check` (in `src-tauri`) to update the lock files.
2. Commit, then tag and push:

   ```sh
   git tag v1.1.0
   git push origin main v1.1.0
   ```

3. When the workflow finishes (about 15 minutes), open the **draft** release on GitHub. Try the installers, edit the notes, and publish.

The workflow stops if the tag doesn't match the version in `tauri.conf.json`.

To build without releasing, run the workflow by hand: **Actions → Release → Run workflow**. The installers are attached to the run.

## Sign the macOS app

Without a certificate, the app is ad-hoc signed and macOS blocks it until the user allows it in System Settings. With one, it opens with no warning. You need a membership of the Apple Developer Program.

1. In Xcode (**Settings → Accounts → Manage Certificates**), create a **Developer ID Application** certificate.
2. In Keychain Access, export it with its private key as a `.p12` file, with a password.
3. At [account.apple.com](https://account.apple.com), under **Sign-In and Security**, make an app-specific password.
4. In the GitHub repository, under **Settings → Secrets and variables → Actions**, add these secrets:

| Secret                       | Value                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------- |
| `APPLE_CERTIFICATE`          | The `.p12` file in base64: `base64 -i certificate.p12 \| pbcopy`                |
| `APPLE_CERTIFICATE_PASSWORD` | The `.p12` file's password                                                      |
| `APPLE_SIGNING_IDENTITY`     | The certificate's name, e.g. `Developer ID Application: Your Name (TEAMID1234)` |
| `APPLE_ID`                   | Your Apple ID's email address                                                   |
| `APPLE_PASSWORD`             | The app-specific password                                                       |
| `APPLE_TEAM_ID`              | Your team ID, from the Membership page on developer.apple.com                   |

The next release is signed and notarised by itself.

## Sign the Windows installers

They aren't signed yet, so SmartScreen warns the first time they run. Signing needs a code-signing certificate, or a cloud service such as Microsoft's Trusted Signing. Tauri's [Windows signing guide](https://v2.tauri.app/distribute/sign/windows/) explains both.

## Build on your own computer

```sh
npm ci
npx tauri build
```

The installers are in `src-tauri/target/release/bundle`. For a Mac app that runs on both kinds of processor:

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npx tauri build --target universal-apple-darwin --bundles dmg
```

On Linux, install these first (names for Ubuntu and Debian):

```sh
sudo apt install build-essential curl file libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev librsvg2-dev libxdo-dev patchelf xdg-utils
```

## This site

The **Docs** workflow builds the site from `docs/` and publishes it to GitHub Pages whenever `main` changes there. It needs **Settings → Pages → Source** set to **GitHub Actions** once.

The pages are plain Markdown, so they also read well on GitHub. After a change to the app's interface, retake the screenshots with `npm run docs:screenshots`.

## Don't change the identifier

The app's identifier is `io.github.golubevcg.takes`. It names the folder that holds unsaved projects and settings, and macOS ties signing and permissions to it. Changing it would make people's unsaved projects seem to disappear.
