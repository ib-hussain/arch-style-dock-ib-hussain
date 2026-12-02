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
