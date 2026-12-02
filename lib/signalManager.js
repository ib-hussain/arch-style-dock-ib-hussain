/**
 * Remembers every signal connection its owner makes so that `disconnectAll()` can undo all of them.
 * Every `connect()` here is paired with a `disconnectAll()` in the owner's `destroy()`; a connection that is only wanted
 * for a while is undone early with `disconnect(source, id)`.
 */
export class SignalManager {
    connections = [];
    // biome-ignore lint/suspicious/noExplicitAny: see Emitter
    connect(source, signal, callback) {
        const id = source.connect(signal, callback);
        this.connections.push({ source, id });
        return id;
    }
    /** Undo one connection made through this manager. A connection it does not own is ignored. */
    disconnect(source, id) {
        // Ids are only unique per emitter for the shell's own EventEmitter, so the source is part of the key.
        const index = this.connections.findIndex((connection) => connection.source === source && connection.id === id);
        if (index === -1)
            return;
        this.connections.splice(index, 1);
        source.disconnect(id);
    }
    /** Disconnect and release every connection owned on one source. */
    disconnectSource(source) {
        const owned = this.connections.filter((connection) => connection.source === source);
        this.connections = this.connections.filter((connection) => connection.source !== source);
        for (const { id } of owned)
            source.disconnect(id);
    }
    disconnectAll() {
        const connections = this.connections;
        this.connections = [];
        for (const { source, id } of connections) {
            source.disconnect(id);
        }
    }
}
