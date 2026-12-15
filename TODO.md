# Outstanding dock work

Updated 2026-12-15 (Pakistan time). Use this list for the next test. The original reports and earlier findings below record how to reproduce the problems. The earlier notes about the Bin copying the browser's twitch and the lack of X11 runs are superseded.

The installer now bundles both blur repairs. GNOME Shell 48.7 on X11 passed the running-dot, hover, overview, toggle and edge checks in [WORKLOG.md](WORKLOG.md#gnome-48-on-x11--2026-12-15). The remaining target is **Arch GNOME 48.5 on X11 with VirtualBox graphics and MacTahoe**. [Install the new runtime and sign in again](INSTALLATION.md#arch-linux-with-archricepack-gnome-48-on-x11) before checking it.

- [ ] Sweep across Files, Ptyxis, VS Code, Chrome and Bin over white, dark and busy backgrounds. Compare blur on and off during movement and after stopping. Look for transient squares, a horizontal band, seams 16 px from either end, sharp corners, ghost dots and a misshapen tooltip arrow. Repeat with Alt+Tab overlapping the glass.
- [ ] Reopen pinned apps alongside unpinned ones with seven or eight running. Each running icon should have one crisp dot, including the first app. Check the same order, logo, Bin and dots in the app grid.
- [ ] Dwell at the bottom edge off-centre, travel to an icon, pause on the Bin's right padding, then move away. Check for repeated slides, twitching or high idle CPU. Click the window beside the dock and check fullscreen, overview, disable, re-enable and logout. Review the guest journal using the worklog.
- [ ] Confirm these changes on Ubuntu with pressure enabled and on the other declared Shell versions before claiming compatibility across GNOME 45–50.

---

## Original requirements, reports and earlier investigation

### Mandatory Features:
- Make a whole MacOS Dock based on GNOME that would be an exact replica of the original but it should also keep a little bit of the essence of Windows in there by having the distro icon as the left-most icon as the 'Show Apps' icon. 

- My dock had some problems and it failed, it kept failing the entire desktop and making it freeze so those problems need to also be prevented when making this new dock.

- I found this config for the MacOS dock [macOS dock (BigSur)](https://codepen.io/vihanga/pen/gOmXvRr). Ported it to a HTML file that contains an exact rendering [production-mockup.html](examples/production-mockup.html). 

- I really do not understand JS or TS so it was all done without human intervention by a LLM. Tried and failed pretty bad and was willing to waste more tokens till I just decided to put y own hands in the mud and take control of this.

- So now if we are aiming for the exact MacOS dock then please let's go for the exact copy of the original. That is why I have sent the HTML file to you. It contains the exact opacity, corner radius, blurring, icon-size, magnification and anything else you might need for making it into the exact copy. 

- I really need an option to select the "Show Apps" icon and it's position be it on the left of the dock. 

- I need to press "Super+S" for search and get search in GNOME(i am pretty sure that already happens and can be done through the keyboard shortcuts but if this is interferring with it then I would really appreaciate for an option for it to not to and also same for all other keybinds so that I can peacefully use my "Super+D" for seeing Desktop keybind which i also think is enabled using this so won't have a problem)

### Optional Features:
- More CSS control over the dock perhaps???? I am experienced with UI design and web-design so CSS is something i do understand. So if more of the code was in CSS then I would be able to make more changes to it and make it more like the original MacOS dock.


## Problems that still exist as of this commit:
- The magnification is perfect but the dock needs to still get its frontend corrected. The apps are properly getting magnified and the dock is roperly expanding on it's width on both sides so that element is absolutely perfect atleast for now.
-  The background colour for the dock is good. The blur is exactly how i wanted now finally.
- The background colour for the icons when they are hovered/magnified, there background, there colours, they are fluctuating. The screenshots do not show it but greyish almost transparent squares appear behind the icons when they are magnified/hovered over. This lasts for perhaps 0.5 seconds or less and goes away itself in the 0.5 seconds or it goes away when the mouse is moved to the next icon and the next icon is hovered over. 
- The tooltip is appearing although it's appearance is not 100% proper (atleast in the vscode app? On the other apps or even on desktop it is proper and upto par somehow). It can be seen in the screenshots.
- The nautilus app was open but you can see in the screenshots that the dot was not appearing under the icon. Maybe it is due to the fact that the app was the left-most icon on the dock and maybe it applied the "Show Apps" icon logic to it but I am not sure. It should be fixed so that the dot appears under the icon when the app is open. The screenshots can be referred for this.
- The apps display doesnot show the dock properly. The dock in the apps display has a different 'Show Apps' icon than the one on the dock. The dock should be exactly the same in the apps display as it is on the desktop. The screenshots can be referred for this. The Bin icon doesnot even appear on the dock in the apps display. 
- In the `screenshots-of-implementation/Screenshot From 2026-12-01 22-02-09.png` screenshot you can see that on the left side of the dock, it appears that there is a sharp corners of rectangle poking out from behing the round corners of the dock. On the other side of the dock, the right side this problem doesnot exist and it appears all normal???
- The Show apps icon IS NOT THE LEFT MOST APP ON THE DOCK AND IT IS ON THE LEFT SIDE OF THE BIN? ATTACHED TO THAT PLACE FOR SOME REASON. IN THE `screenshots-of-implementation/Screenshot From 2026-12-01 22-20-28.png` FILE IT CAN BE SEEN THAT EVEN WHEN A NON-PINNED APP IS OPEN, IT IS ADDED TO THE LEFT OF THE SHOW APPS ICONS PRESENT POSITION INSTEAD OF BEING AFTER IT?? THIS IS A VERY HUGE BUG. THIS NEEDS TO BE SOLVED. THE SHOW APPS ICON NEEDS TO BE THE LEFT MOST ICON ON THE DOCK AND ALL OPEN APPS NEED TO BE ADDED TO THE RIGHT OF IT.
- The Show Apps icon needs to be this icon `media/logo.png` instead of any other icon.
- The dock as can be seen in all screenshots is currently fixed at it's position like the ubuntu dock when it is set to be on the bottom of the screen and it doesnot go under the screen and is fixed. I need it to take that setting where the dock goes under the screen and only comes out when mouse is taken to the end of the screen where the dock is present. This is a very important feature and needs to be implemented. 

## Implementation status after `b175766` (see `WORKLOG.md`)

- Implemented in the current working branch: Show Apps first and running apps after it; packaged `media/logo.png`; custom image path setting; the same actor tree in the applications overview with the built-in dash hidden; running dot on the first app; edge reveal with the dock below the display; no space reservation while auto-hide is on. Existing browser-calibrated magnification and timings remain intact.
- Still needs a GNOME desktop visual check: square blur at rounded corners, momentary grey squares behind some themed app icons, and the tooltip appearance over VS Code. Stand-in tests cannot detect GPU and theme rendering artifacts. Check GNOME 45–50 separately before claiming full cross-version support.

## Follow-up on `codex/general-dock-backend`

- The Show Apps logo remains leftmost, with favourites and then unpinned running apps to its right. The first running app retains its indicator, and the same dock actor, including the Bin, moves into the applications overview.
- Autohide reads Ubuntu Dock's pressure and timing settings when present, and the 20 px gap still counts as hover. Timeline and blur actors are detached cleanly on overview changes and disable.
- Application icons have an explicit transparent paint style during hover. The tooltip arrow no longer applies a rectangular backdrop blur to a triangular drawing. These are targeted changes for the brief grey tile and tooltip artifacts; the final result still needs observation on GNOME 50 over contrasting backgrounds.
- The native backend branch has its own ID and installation guide. Follow `INSTALLATION.md` in this branch to install the general extension; a Git switch alone does not change the active Shell extension.

## It's 2026-12-10 04:26:36 in PKT on my PC but dec 9 6:26pm on my visual box VM so now here are the problems as of now:
- Go through `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_14_11.png` - `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_15_17.png` where you can clearly see how the dock has transclucent squres behind it when the mouse is taken to hover over it.
- From `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_24_11.png`, `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_24_17.png` you can see how when hovering over the middle icons the squares are forming behind the icons. Then you can also see when i hover over the Vscode icon in `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_24_17.png` that how the dot under it is blurred and is appearing in 3 places simulatenously horizontally around the location of the most prominent dot. 
- `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_26_01.png` shows how the terminal is open yet the dot under the terminal is just not there????? The terminal is open right there in the screenshot yet no dot under the icon??
- From `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_27_49.png` - `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_31_02.png` are screenshots of the dock on the desktop on top of many different backgrounds. It appears as if the dock has a blurred rectangle going through the dock from one side to the other horizontally and the blur of every icon's square on top of it. It can be seen in many view in those screenshots.
- From `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_33_55.png` - `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_34_14.png` are screenshots of the dock on top of a fully white background to make you see more clearly the problems in the visual implementation. 
- The screenshot `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_29_02.png` shows how vscode is open yet there is no dot under it's icon on the dock. The dot is just not there. It is also not present under the temrinal at that point and the terminal was also open so 7 apps open, 5 of them were pinned and 2 of them didnot have the dot under them?? This is while there are 7 app icons on the dock and 2 of them are the non-pinned apps that are open. erhaps it is because of the fact that there are 7 apps on the dock at that point? `screenshots-of-implementation/VirtualBox_Archlinux_09_12_2026_22_26_01.png` shows that the terminal is open and also vscode but only the terminal's icon is missing and at that point there are 6 apps on the dock. Maybe there is a problem that the more apps are open, then the apps on the left-to-middle will loose there icons?? Becuase nautilus is also open and it's icon has dot under it no matter what but in `screenshots-of-implementation/VirtualBox_Archlinux_10_12_2026_04_09_42.png` I have shown you by pressing the 'Alt+Tab' all the open tabs and how all the apps on the dock were open and still nothing under any of the pinned apps on the dock. The settings for the dock can be seen in `screenshots-of-implementation/VirtualBox_Archlinux_10_12_2026_04_09_19.png` . 

- Go through all the screenshots and see the visual inconsistensies in the dock's implementation. 
- The logs are present in `PRESENT_LOGS.txt` file with time and the screenshot's names also have the timings of the VM as you can see in the screenshots. `screenshots-of-implementation/VirtualBox_Archlinux_10_12_2026_04_09_19.png` and `screenshots-of-implementation/VirtualBox_Archlinux_10_12_2026_04_09_42.png` carry the timings of my PC as you can see the time in the VM is different and different on the name of the screenshot. Adjust timings please and check accordngly and match with the logs. Then you can accurately see everything.

## Earlier checklist before GNOME 48 X11 testing

Updated 2026-12-10 (Pakistan time). These items are based on the Arch GNOME 48.5 X11 VirtualBox captures in `screenshots-of-implementation/` and `PRESENT_LOGS.txt`. The code changes in the latest dock and `archRicePack` commits still need to be installed and checked in GNOME.

- [ ] **Horizontal blur band and sharp/rectangular edges.** The current view paints background blur with three rectangular sibling actors. Compare the same maximized white window with **Background blur** on and off, including during magnification, then correct the rendering without losing the intended blur or rounded glass.
- [ ] **Transient translucent squares behind icons.** Reproduce while moving across Files, Ptyxis, VS Code, Chrome and Bin. Use the blur on/off comparison and, if needed, compare the icon theme's textures to identify which layer paints the squares. Verify the result over light and dark backgrounds.
- [ ] **Tooltip appearance.** Inspect the VS Code tooltip and arrow during hover against the reference HTML; check that the font warning no longer appears after the CSS change.
- [ ] **Running indicators after installation.** Open, close and reopen pinned Files, Ptyxis and VS Code alongside unpinned apps. Confirm that every open app has exactly one crisp dot at the correct position, including with seven apps open. The placement-cache and running-list fixes pass offline tests but have not been checked in the VM.
- [ ] **Shell stability after installation.** Restart the Arch GNOME X11 session, enable/disable the extension, enter/leave overview and use edge reveal. Confirm no missing Ubuntu Dock schema crash, detached timeline warning, or new dock error in the guest journal. Check the GNOME 45–50 versions listed in the dock's metadata before claiming cross-version support; the Arch installer itself targets GNOME 48.

See `WORKLOG.md` for the screenshot and journal correlation, local verification, and a focused VM reproduction procedure.

## Update 2026-12-12 (Pakistan time): causes found, fixes written, waiting for the VM

When this was written none of it had run in a real GNOME Shell; the 2026-12-14 update below says what a headless Shell 46 has shown since. The offline suite proves the logic and the cleanup, not the picture. Tick an item above only after the VM check named here. `WORKLOG.md` has the evidence, the changes and the full retest.

- **Most likely one cause for the horizontal band, the grey squares behind icons and the blurred ghost dots.** `Shell.BlurEffect` in background mode copies the pixels that are in the frame buffer under its own actor and blurs them, but Mutter repaints only the part of the screen that was damaged. When an icon scales or a dot moves, only a small rectangle is repainted. The rest of the blur box still holds the last frame's picture, with the glass, the icons and the dots in it, and the blur mixes that back in: squares the size of the hovered icon, a band across the glass, and dots repeated to the left and right. The three horizontal regions added seams of their own.
  - Change: the blur is painted in three boxes that never overlap (`blurBoxes` in `src/lib/dockView.ts`: a block as tall as the glass and as wide as the glass between its rounded corners, and one strip down each end). Each box is repainted whole, by `queue_redraw()`, in every frame the dock draws and whenever a window under the dock is redrawn, moved, added or removed (`src/lib/backdropDamage.ts`).
  - VM check: the same hover positions over a maximised white window with **Background blur** on and off. The squares, the band and the ghost dots must be gone and the glass must still look like the reference.
- **Missing dots.** The cause (a recreated dot kept the old, cached box, so it had no size) was fixed in `2b012b7` and is covered by an offline test, but it has never run on the VM. The dot is again the reference's own: 5 px, 50 % white, no dark ring (`.macos-dock-dot` in `stylesheet.css`). It can look faint over a light window. The previous values (white at 0.85 with a dark 1 px ring) are in `git show 7d3789b:stylesheet.css`.
- **"Timelines with detached actors are not supported" in the journal (22:26:17 and 23:06:23 guest time), most likely from this.** Mutter logs it when a timeline is playing as its actor is detached from the stage. While the shell unmaps and detaches the dock (overview, disable), it can send crossing events to the dock's children, and they can ask for frames just before the detach. `FrameTicker` now follows `notify::mapped`: it pauses as the dock is unmapped, which Clutter does before it detaches it, and carries on when the dock is mapped again while frames are wanted. The offline suite reproduces the exact warning with the previous ticker and shows none with this one. VM check: open the Extensions app, toggle the extension and open and close the overview a few times with the pointer over the dock, then `journalctl --user -b --no-pager | grep -E 'detached actors|parse family'`.
- **"Couldn't parse family in font property".** It repeats at every stylesheet reload in the journal. The dock's stylesheet names one family only (`"San Francisco"`), so this is probably the MacTahoe theme. Confirm on the VM: if it appears when the theme loads and not when this extension loads, it is not ours.

Known limits of the blur change, and what to do if the VM still shows an artefact:

- Damage that does not come from a window in the window group is not watched: the on-screen display, the Alt+Tab switcher, menus and notifications over the dock, and windows in the top window group. A square can still show for a moment while one of those overlaps the glass.
- Each box blurs only its own pixels, so on a busy backdrop there is a faint vertical seam where the block meets an end strip, 16 px from each end of the glass.
- If squares or a band remain, do not try masks or shaders first. Draw the backdrop from a `Clutter.Clone` of the window group and wallpaper blurred in actor mode (it does not read the frame buffer, so it does not depend on the damage), then compare again with the blur on and off.

## Update 2026-12-14 (Pakistan time): run in a real Shell, one more fix, waiting for the VM

The changes of 2026-12-12 have now run in a real GNOME Shell: a headless 46.0 in the sandbox, with a virtual pointer, comparing the frame buffer as it is with a fresh full repaint (`tests/real-shell/`, method and numbers in `WORKLOG.md`). It is not the VM's GNOME 48.5 on X11 with VirtualBox graphics, so every item above still waits for the VM. The checks were not all clean, and one more fix followed.

- **The squares, the band and the ghost dots reproduce there** with `7d3789b`: 29 of 30 settled states differ from a fresh repaint, 69,497 px.
- **`3f8423d` still left a stale halo.** After the dock's last frame another partial paint can meet the blur boxes and they are painted with a clip that does not cover them (dark halos in 4 of 30 rests; a grey square behind the Bin after hovering the revealed dock in 1 of 12 auto-hide cycles).
  - Change: `src/lib/backdropRepair.ts`. An effect in front of each blur box notices a paint that the dock did not ask for (Clutter's `ACTOR_DIRTY` flag is not set) and, once that frame is painted, has the boxes repainted whole.
  - Result in the same Shell: no stale halo in 30 + 30 rests (two seeds, animations off and on), none in overview, window drag, blur toggling and disable/enable (animations off and on), and none in 12 auto-hide cycles with real slide animations; no frames drawn while idle, hidden or revealed; a smear of 5,112 px left by a foreign animation in the previous build is gone (0 px).
  - What is left in those pictures is the rig's pointer: this Shell paints its software cursor into the frame (sprites, and ghosts of older ones; reproduced without the extension). The X server draws the pointer outside the frame on the VM.
- **The missing dots reproduce there too, and are fixed** (added 2026-12-15): with `6d943f1`, the commit before this list was written, 8 of 21 states of `scenario-dots.mjs` fail (a pinned app closed and opened again has a dot at the strip's corner and none under its icon: a running app without a dot, the symptom in the screenshots); with `2b012b7` and with this commit 0 fail, in the actors and in the pixels (129 dots), up to eight apps running, through the overview and through disabling and enabling the extension.
- **Not covered, and for the VM:** GNOME 48.5 on X11 in VirtualBox, how the dot looks (size, colour, position against the reference), the borders and how the blur looks next to the reference, the edge sensor and the pressure barrier (a pointer cannot press the barrier in the rig; `reveal()` was called directly), and Shells other than 46.
- **Known, left as it is:** at 2 to 8 px inside the right edge of the Bin the reference page's `:hover` flips every frame (measured in Chromium), and the extension copies it, so a pointer parked there makes the Bin twitch. While something else animates over the glass, a partial blur can show on every other frame; it does not build up and the frame after is whole.
- **VM check, in addition to the one above:** rest on each icon over a white window and look for a dark halo or square that stays until the pointer moves; `journalctl --user -b --no-pager | grep -E 'StrayPaintEffect|backdrop-watch|vfunc_paint_node|JS ERROR'` should show nothing from this extension; and the machine should be idle at rest (if not, turn **Background blur** off and report it).
