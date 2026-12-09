/** Only construct an optional Gio.Settings after checking its installed schema. */
import type Gio from "gi://Gio";

export function optionalSettings(
  gio: typeof Gio,
  schemaId: string,
  keys: string[],
): Gio.Settings | null {
  const schema = gio.SettingsSchemaSource.get_default()?.lookup(schemaId, true);
  if (!schema?.get_path() || keys.some((key) => !schema.has_key(key))) return null;
  // Gio.Settings.new(schemaId) logs a fatal GLib error if the schema is absent.
  return gio.Settings.new_full(schema, null, null);
}
