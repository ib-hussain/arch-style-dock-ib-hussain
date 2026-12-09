# The UUID comes from metadata.json so the build and local extension directory cannot diverge.
UUID = $(shell node -p "require('./metadata.json').uuid")
INSTALL_DIR = $(HOME)/.local/share/gnome-shell/extensions/$(UUID)
VERSION = $(shell node -p "require('./metadata.json').version")
# Ubuntu ships its own dock as a system extension. Two docks at the bottom of the screen is never what you want.
UBUNTU_DOCK = ubuntu-dock@ubuntu.com

.PHONY: build sync-runtime install uninstall enable disable status prefs disable-ubuntu-dock enable-ubuntu-dock clean lint test zip

# Dependencies are locked; no package lifecycle scripts are needed to build the extension.
node_modules: package.json package-lock.json
	npm ci --ignore-scripts
	@touch node_modules

# Compile maintained TypeScript into dist/ and validate the user settings schema.
build: node_modules
	npm run clean
	npm run build
	glib-compile-schemas --strict schemas/

# Keep the checked-in extension runtime aligned with the TypeScript used by
# make install. The Arch installer bundles a separate copy of these files.
sync-runtime: build
	cp dist/extension.js dist/prefs.js ./
	cp dist/lib/*.js lib/

lint: node_modules
	npx biome check src/

# The offline suite needs fresh dist/ output, including Shell stand-in lifecycle checks.
test: build
	node tests/run.mjs

# Install only the fresh build and its runtime resources into the user's GNOME directory.
install: build
	rm -rf $(INSTALL_DIR)
	mkdir -p $(INSTALL_DIR)
	cp -r dist/* $(INSTALL_DIR)/
	cp metadata.json $(INSTALL_DIR)/
	cp stylesheet.css $(INSTALL_DIR)/
	mkdir -p $(INSTALL_DIR)/media
	cp media/logo.png $(INSTALL_DIR)/media/
	cp -r schemas $(INSTALL_DIR)/
	@echo "Installed. Log out and back in (Wayland cannot restart the shell), then run: make enable"

uninstall:
	-gnome-extensions disable $(UUID)
	rm -rf $(INSTALL_DIR)

enable:
	gnome-extensions enable $(UUID)

disable:
	gnome-extensions disable $(UUID)

status:
	gnome-extensions info $(UUID)

prefs:
	gnome-extensions prefs $(UUID)

# Turn Ubuntu's own dock off (and back on) for the current user. This does not touch the system package.
disable-ubuntu-dock:
	gnome-extensions disable $(UBUNTU_DOCK)

enable-ubuntu-dock:
	gnome-extensions enable $(UBUNTU_DOCK)

# Source schemas go into the distributable zip; an installer compiles them for the target machine.
zip: build
	@cp metadata.json dist/
	@cp stylesheet.css dist/
	@mkdir -p dist/media
	@cp media/logo.png dist/media/
	@mkdir -p dist/schemas
	@cp schemas/*.gschema.xml dist/schemas/
	@rm -f dist/schemas/gschemas.compiled
	@rm -f $(UUID).v$(VERSION).zip
	@cd dist && zip -r ../$(UUID).v$(VERSION).zip . -x '*.map' -x 'schemas/gschemas.compiled'
	@echo "Created $(UUID).v$(VERSION).zip"

clean:
	npm run clean
	rm -f schemas/gschemas.compiled
