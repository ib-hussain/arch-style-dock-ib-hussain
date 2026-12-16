# Maintainer procedures

## Triage a desktop report

Record the active code before drawing conclusions from a screenshot.

```sh
uuid=arch-style-dock@ib-hussain
gnome-shell --version
printf '%s\n' "$XDG_SESSION_TYPE"
gnome-extensions info "$uuid"
dir="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$uuid"
gsettings --schemadir "$dir/schemas" list-recursively org.gnome.shell.extensions.arch-style-dock
journalctl -b /usr/bin/gnome-shell --no-pager |
  grep -Ei 'arch-style-dock|macos-dock|detached actors|JS ERROR|settings schema|parse family'
```

Match the guest clock to the screenshot. A short unprefixed journal extract may repeat the timestamped log. Separate the current login from previous starts. Check the actual extension path, build, theme, icons, scale, monitor placement and pressure settings. Avoid copying full user journals into Git. Keep a short reproduction and the evidence in [MEMORY.md](MEMORY.md).

A second checkout below the extensions directory causes a UUID warning. Move it to a development directory. For a missing dot, distinguish an app absent from the running list from an actor with a stale placement cache. For a visual defect, compare blur on and off and a live capture against a full stage redraw. See [real Shell tests](../tests/real-shell/README.md).

## Keep the Arch installer aligned

Use a sibling [archRicePack](https://github.com/ib-hussain/archRicePack) checkout. Check its own status and pull with fast-forward only before updating. From the dock checkout run `make stage`. Copy the staged runtime, stylesheet, logo, XML, generated `assets/` and licences into `configs/extensions/arch-style-dock@ib-hussain/`. Preserve the installer's `["48"]` shell list when copying the other metadata fields. Compare all files, inspect any stale files individually and run the following.

```sh
bundle=../archRicePack/configs/extensions/arch-style-dock@ib-hussain
diff -qr --exclude=metadata.json --exclude=gschemas.compiled dist "$bundle"
glib-compile-schemas --strict --dry-run "$bundle/schemas"
(cd ../archRicePack && node tests/optional-settings.mjs)
```

## Publish a GitHub release

1. Confirm publication was requested. Fetch tags. Choose an unused semantic version and keep the UUID and schema stable. Match `package.json`, both root records in `package-lock.json` and `metadata.json`’s `version-name`. Keep `version` a monotonically increasing integer.
2. Update release notes, installation filenames, compatibility claims and attribution. Run [development checks](DEVELOPMENT.md). Verify a clean install and an upgrade from the actual ZIP using GNOME’s installer. Check the icon, source schema, both TrueType faces, [font terms](../assets/LICENSE), GPL and upstream MIT notice. Verify separate redistribution permission for third-party fonts before publishing.
3. Review and publish the tested commit on `main`. Tag that exact commit once. Never repoint a published tag. The [release workflow](../.github/workflows/release.yml) uses the tag and the local Makefile. The release notes live in [.github/release-notes.md](../.github/release-notes.md).
4. Confirm the tag target, workflow conclusion, published status and asset names on GitHub. Download the ZIP and its checksum, run `sha256sum --check` and compare the contents with `node tests/archive.mjs <archive>` from a checkout of the tag. A pushed tag alone does not establish that the release assets are available.

If GitHub Actions cannot start, use the locally verified ZIP from a clean checkout of the pushed tag. Check the release list first to avoid a duplicate. For an authorized first publication, the equivalent command is below. If a draft already exists, inspect and complete that draft instead.

```sh
version=$(node -p "require('./package.json').version")
asset="arch-style-dock@ib-hussain.v$version.zip"
sha256sum --check "$asset.sha256" &&
  gh release create "v$version" --verify-tag --title "Arch-MacOS Dock $version" \
    --notes-file .github/release-notes.md "$asset" "$asset.sha256"
```
