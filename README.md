# Dash to Dock
![screenshot](https://github.com/micheleg/dash-to-dock/raw/master/media/screenshot.jpg)

## Arch glass variant for Ubuntu Dock

The `codex/ubuntu-dock-native` branch starts from Ubuntu's `ubuntu-dock-resolute`
source (commit `a17dcd923b224d16fcf8b0375cc169ca7111e492`, version 105).
It styles the existing Ubuntu Dock dash and adds in-place icon magnification.
Ubuntu Dock still owns the pressure barrier, autohide timers, slide, overview,
launchers, menus, drag and drop, and application state. The logo is shown on
the bottom dock's Show Apps button. New settings `arch-style` and
`arch-magnify` default to true; disabling either setting leaves the stock dash
logic intact.

On Ubuntu, install from this branch with `make install` (the build uses `sassc`
and `gettext`). This installs a local extension with Ubuntu Dock's existing
UUID, `ubuntu-dock@ubuntu.com`. Disable the separate custom extension with
`gnome-extensions disable arch-style-dock@ib-hussain` before testing. Log out
and back in on Wayland, then enable Ubuntu Dock with
`gnome-extensions enable ubuntu-dock@ubuntu.com` if it is disabled. The
compiled `stylesheet.css` is committed, so applying only the branch's changed
files to a full Ubuntu Dock checkout also carries the glass style.

For rollback, remove the local copy at
`~/.local/share/gnome-shell/extensions/ubuntu-dock@ubuntu.com`, log out and
back in, and enable the system Ubuntu Dock again. Do not delete the system
extension in `/usr/share/gnome-shell/extensions`.

## A dock for the GNOME Shell
This extension enhances the dash moving it out of the overview and transforming it in a dock for an easier launching of applications and a faster switching between windows and desktops without having to leave the desktop view.

For additional installation instructions and more information visit [https://micheleg.github.io/dash-to-dock/](https://micheleg.github.io/dash-to-dock/).

## Installation from source

The extension can be installed directly from source, either for the convenience of using git or to test the latest development version. Clone the desired branch with git

<pre>git clone https://github.com/micheleg/dash-to-dock.git -b ubuntu-dock</pre>
or download the branch from github. A simple Makefile is included. Then run
<pre>make</pre>

### Build Dependencies

To compile the stylesheet you'll need an implementation of SASS. Dash to Dock supports `dart-sass` (`sass`), `sassc`, and `ruby-sass`. Every distro should have at least one of these implementations, we recommend using `dart-sass` (`sass`) or `sassc` over `ruby-sass` as `ruby-sass` is deprecated.

By default, Dash to Dock will attempt to build with `sassc`. To change this behavior set the `SASS` environment variable to either `dart` or `ruby`.

```bash
export SASS=dart
# or...
export SASS=ruby
```

### Building

Clone the repository or download the branch from github. A simple Makefile is included.

Next use `make` to install the extension into your home directory. A Shell reload is required <kbd>Alt</kbd> + <kbd>F2</kbd> <kbd>r</kbd> <kbd>Enter</kbd> under Xorg or under Wayland you may have to logout and login. The extension has to be enabled  with *gnome-extensions-app* (GNOME Extensions) or with *dconf*.

```bash
git clone https://github.com/micheleg/dash-to-dock.git
make -C dash-to-dock install
```

If `msgfmt` is not available on your system, you will see an error message like the following:

```bash
make: msgfmt: No such file or directory
```

In this case install the `gettext` package from your distribution's repository.


## Bug Reporting

Bugs should be reported to the Github bug tracker [https://github.com/micheleg/dash-to-dock/issues](https://github.com/micheleg/dash-to-dock/issues).

## License
Dash to Dock Gnome Shell extension is distributed under the terms of the GNU General Public License,
version 2 or later. See the COPYING file for details.
