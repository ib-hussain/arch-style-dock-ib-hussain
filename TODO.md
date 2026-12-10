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

# Outstanding dock work

Updated 2026-12-10 (Pakistan time). These items are based on the Arch GNOME 48.5 X11 VirtualBox captures in `screenshots-of-implementation/` and `PRESENT_LOGS.txt`. The code changes in the latest dock and `archRicePack` commits still need to be installed and checked in GNOME.

- [ ] **Horizontal blur band and sharp/rectangular edges.** The current view paints background blur with three rectangular sibling actors. Compare the same maximized white window with **Background blur** on and off, including during magnification, then correct the rendering without losing the intended blur or rounded glass.
- [ ] **Transient translucent squares behind icons.** Reproduce while moving across Files, Ptyxis, VS Code, Chrome and Bin. Use the blur on/off comparison and, if needed, compare the icon theme's textures to identify which layer paints the squares. Verify the result over light and dark backgrounds.
- [ ] **Tooltip appearance.** Inspect the VS Code tooltip and arrow during hover against the reference HTML; check that the font warning no longer appears after the CSS change.
- [ ] **Running indicators after installation.** Open, close and reopen pinned Files, Ptyxis and VS Code alongside unpinned apps. Confirm that every open app has exactly one crisp dot at the correct position, including with seven apps open. The placement-cache and running-list fixes pass offline tests but have not been checked in the VM.
- [ ] **Shell stability after installation.** Restart the Arch GNOME X11 session, enable/disable the extension, enter/leave overview and use edge reveal. Confirm no missing Ubuntu Dock schema crash, detached timeline warning, or new dock error in the guest journal. Check the GNOME 45–50 versions listed in the dock's metadata before claiming cross-version support; the Arch installer itself targets GNOME 48.

See `WORKLOG.md` for the screenshot and journal correlation, local verification, and a focused VM reproduction procedure.
