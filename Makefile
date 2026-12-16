# Refuse to touch the extensions directory if the manifest cannot be parsed.
.DEFAULT_GOAL := build
UUID := $(shell node -p "require('./metadata.json').uuid")
ifneq ($(UUID),arch-style-dock@ib-hussain)
$(error Missing or unexpected extension UUID in metadata.json)
endif
VERSION := $(shell node -p "require('./package.json').version")
ARCHIVE := $(UUID).v$(VERSION).zip
INSTALL_DIR = $(if $(XDG_DATA_HOME),$(XDG_DATA_HOME),$(HOME)/.local/share)/gnome-shell/extensions/$(UUID)
UBUNTU_DOCK = ubuntu-dock@ubuntu.com

.PHONY: build sync-runtime stage install uninstall enable disable status prefs disable-ubuntu-dock enable-ubuntu-dock clean lint test zip

node_modules: package.json package-lock.json
	npm ci --ignore-scripts
	@touch node_modules

build: node_modules
	npm run clean
	npm run build
	glib-compile-schemas --strict schemas/

# The root JavaScript snapshot and the Arch installer follow the TypeScript build.
sync-runtime: build
	cp dist/extension.js dist/prefs.js ./
	cp dist/lib/*.js lib/

lint: node_modules
	npx biome check src/

test: build
	node tests/run.mjs

# One payload for source installs and GitHub releases. Ship only the launcher
# from media/. GNOME compiles the XML on the machine installing the ZIP.
stage: build
	mkdir -p dist/media dist/schemas
	cp metadata.json stylesheet.css LICENSE LICENSE.MacOSDock dist/
	node tools/stage-fonts.mjs assets dist/assets
	cp media/logo.png dist/media/
	cp schemas/*.gschema.xml dist/schemas/

install: stage
	mkdir -p "$(INSTALL_DIR)"
	cp -R dist/. "$(INSTALL_DIR)/"
	glib-compile-schemas --strict "$(INSTALL_DIR)/schemas"
	@echo "Installed. Log out, sign back in, then run make enable."

uninstall:
	-gnome-extensions disable $(UUID)
	@test "$(notdir $(INSTALL_DIR))" = "$(UUID)"
	rm -rf -- "$(INSTALL_DIR)"

enable:
	gnome-extensions enable $(UUID)

disable:
	gnome-extensions disable $(UUID)

status:
	gnome-extensions info $(UUID)

prefs:
	gnome-extensions prefs $(UUID)

disable-ubuntu-dock:
	gnome-extensions disable $(UBUNTU_DOCK)

enable-ubuntu-dock:
	gnome-extensions enable $(UBUNTU_DOCK)

zip: stage
	rm -f "$(ARCHIVE)" "$(ARCHIVE).sha256"
	cd dist && zip -q -X -r -D "../$(ARCHIVE)" .
	node tests/archive.mjs "$(ARCHIVE)"
	sha256sum "$(ARCHIVE)" > "$(ARCHIVE).sha256"

clean:
	npm run clean
	rm -f schemas/gschemas.compiled "$(ARCHIVE)" "$(ARCHIVE).sha256"
