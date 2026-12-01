/**
 * Remembers every signal connection its owner makes so that `disconnectAll()` can undo all of them.
 * Every `connect()` here is paired with a `disconnectAll()` in the owner's `destroy()`; a connection that is only wanted
 * for a while is undone early with `disconnect(source, id)`.
 */

interface Emitter {
  // biome-ignore lint/suspicious/noExplicitAny: handlers are annotated at the call site, as with GObject's own connect()
  connect(signal: string, callback: (...args: any[]) => any): number;
  disconnect(id: number): void;
}

export class SignalManager {
  private connections: { source: Emitter; id: number }[] = [];

  // biome-ignore lint/suspicious/noExplicitAny: see Emitter
  connect(source: Emitter, signal: string, callback: (...args: any[]) => unknown): number {
    const id = source.connect(signal, callback);
    this.connections.push({ source, id });
    return id;
  }

  /** Undo one connection made through this manager. A connection it does not own is ignored. */
  disconnect(source: Emitter, id: number): void {
    // Ids are only unique per emitter for the shell's own EventEmitter, so the source is part of the key.
    const index = this.connections.findIndex(
      (connection) => connection.source === source && connection.id === id,
    );
    if (index === -1) return;
    this.connections.splice(index, 1);
    source.disconnect(id);
  }

  /** Disconnect and release every connection owned on one source. */
  disconnectSource(source: Emitter): void {
    const owned = this.connections.filter((connection) => connection.source === source);
    this.connections = this.connections.filter((connection) => connection.source !== source);
    for (const { id } of owned) source.disconnect(id);
  }

  disconnectAll(): void {
    const connections = this.connections;
    this.connections = [];
    for (const { source, id } of connections) {
      source.disconnect(id);
    }
  }
}
