# Outstanding dock work

Updated 2026-12-10 (Pakistan time). These items are based on the Arch GNOME 48.5 X11 VirtualBox captures in `screenshots-of-implementation/` and `PRESENT_LOGS.txt`. The code changes in the latest dock and `archRicePack` commits still need to be installed and checked in GNOME.

- [ ] **Horizontal blur band and sharp/rectangular edges.** The current view paints background blur with three rectangular sibling actors. Compare the same maximized white window with **Background blur** on and off, including during magnification, then correct the rendering without losing the intended blur or rounded glass.
- [ ] **Transient translucent squares behind icons.** Reproduce while moving across Files, Ptyxis, VS Code, Chrome and Bin. Use the blur on/off comparison and, if needed, compare the icon theme's textures to identify which layer paints the squares. Verify the result over light and dark backgrounds.
- [ ] **Tooltip appearance.** Inspect the VS Code tooltip and arrow during hover against the reference HTML; check that the font warning no longer appears after the CSS change.
- [ ] **Running indicators after installation.** Open, close and reopen pinned Files, Ptyxis and VS Code alongside unpinned apps. Confirm that every open app has exactly one crisp dot at the correct position, including with seven apps open. The placement-cache and running-list fixes pass offline tests but have not been checked in the VM.
- [ ] **Shell stability after installation.** Restart the Arch GNOME X11 session, enable/disable the extension, enter/leave overview and use edge reveal. Confirm no missing Ubuntu Dock schema crash, detached timeline warning, or new dock error in the guest journal. Check the GNOME 45–50 versions listed in the dock's metadata before claiming cross-version support; the Arch installer itself targets GNOME 48.

See `WORKLOG.md` for the screenshot and journal correlation, local verification, and a focused VM reproduction procedure.
