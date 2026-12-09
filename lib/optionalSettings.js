export function optionalSettings(gio, schemaId, keys) {
    const schema = gio.SettingsSchemaSource.get_default()?.lookup(schemaId, true);
    if (!schema?.get_path() || keys.some((key) => !schema.has_key(key)))
        return null;
    // Gio.Settings.new(schemaId) logs a fatal GLib error if the schema is absent.
    return gio.Settings.new_full(schema, null, null);
}
