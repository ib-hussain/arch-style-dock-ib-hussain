#!/usr/bin/python3.12
"""A window for the dock to show: `dockapp.py <application id>` opens one small GTK 4 window and quits when it is closed.

The scenarios write a desktop file for each id, so that the Shell takes the window for an app of its own.
(Needs PyGObject for the interpreter that runs it, python3.12 on Ubuntu 24.04.)
"""
import sys

import gi

gi.require_version("Gtk", "4.0")
from gi.repository import Gtk  # noqa: E402

APP_ID = sys.argv[1] if len(sys.argv) > 1 else "org.dockrig.Test"


class App(Gtk.Application):
    def do_activate(self):
        window = Gtk.ApplicationWindow(application=self, title=APP_ID)
        window.set_default_size(360, 220)
        window.set_child(Gtk.Label(label=APP_ID))
        window.present()


raise SystemExit(App(application_id=APP_ID).run([sys.argv[0]]))
