# Working on Arch-MacOS Dock

This repository builds Ibrahim Hussain’s GNOME Shell dock. The stable branch is `main`. Use [MEMORY.md](MEMORY.md) for the decisions behind the current design and [SKILLS.md](SKILLS.md) for build, diagnostic and publishing procedures.

## Before editing

1. Read the request, [open checks](../TODO.md), [architecture](ARCHITECTURE.md) and the relevant code, callers and tests. Check `git status -sb`, branch history and the installer snapshot when relevant. Preserve local work.
2. Identify the affected user behaviour, GNOME versions, lifecycle owners and verification steps. Make the smallest complete change. Preserve the visual baseline unless the task changes it.
3. Treat `src/` as authoritative. Use strict TypeScript, GNOME ES modules, documented APIs and the existing Biome settings. Explain non-obvious behaviour near the code. Keep dependencies and subprocesses out of Shell unless justified.

## Runtime contracts

- Keep the UUID, schema ID, schema path and saved setting types compatible. Update XML defaults, preferences, listeners and tests together. Look up optional external schemas before opening them. Arch has no Ubuntu Dock dependency.
- Separate Shell and preference processes. GTK and Adwaita belong in `src/prefs.ts`. Keep Shell actors and compositor APIs out of it. Keep `model.ts` independent of GNOME.
- Create runtime objects on enable. Each owner must stop its own work on disable, shutdown and error paths. Disconnect input before removing actors. Use `SignalManager` for scoped signal cleanup. Cancel sources, remove transitions, release barriers, stop monitors and clear references. Async completions must remain safe after teardown. Avoid lifecycle flags that conceal missing cleanup.
- Keep pointer handling event-driven. Run the frame ticker only while mapped and attached to a stage. Never schedule an endless idle repaint. Keep paint clips balanced on exceptions and schedule damage repair outside paint.
- Keep one dock in desktop and overview. Restore the built-in dash on disable. Respect fullscreen and the user’s desktop shortcuts. X11 input must leave the rest of the desktop clickable.
- Preserve the default recorded motion and the separate smooth option. Reuse item actors by ID, invalidate placement when recreating indicators and support a missing trash backend. Do not change the HTML reference merely to satisfy a test.

## Review and delivery

Review each edit, then inspect the entire staged diff including new files, modes and generated snapshots. Run the checks in [DEVELOPMENT.md](DEVELOPMENT.md). Test GNOME-dependent changes in an isolated session when available. Report failures, untested platforms and the distinction between a simulation, a running Shell and a maintainer observation.

Use `make sync-runtime` after TypeScript changes. Keep the installer snapshot in sync when authorized, preserving its GNOME 48 metadata. Keep credentials and raw journals out of commits. Preserve the GPL and upstream MIT notices. Verify redistribution rights before shipping assets.

Only bump versions, tag, publish releases or submit to the GNOME Extensions site when requested. Treat a GitHub release and a GNOME Extensions submission as separate actions. Verify the published asset and remote commit. Summarize the result, changed files, lifecycle impact, checks and remaining limits.

## References

- [GNOME extension anatomy](https://gjs.guide/extensions/overview/anatomy.html)
- [Extension review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html)
- [GNOME Shell and Mutter API documentation](https://gnome.pages.gitlab.gnome.org/gnome-shell/)
