// Messages from the main process to the window, with throttled message updates
// (agents stream dozens of events per second; the UI only needs ~16 updates/s).
class Bus {
  constructor({ onFlush } = {}) {
    this.win = null;
    this.dirty = new Map(); // `${threadId}:${msgId}` -> { threadId, msg }
    this.timer = null;
    this.onFlush = onFlush ?? (() => {});
  }

  setWindow(win) { this.win = win; }

  send(channel, payload) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, payload);
  }

  /** Queue a chat message update; sent at most every 60 ms per message. */
  publishMessage(threadId, msg) {
    this.dirty.set(`${threadId}:${msg.id}`, { threadId, msg });
    if (!this.timer) this.timer = setTimeout(() => this.flush(), 60);
  }

  flush() {
    this.timer = null;
    for (const { threadId, msg } of this.dirty.values()) this.send('thread:message', { threadId, message: msg });
    this.dirty.clear();
    this.onFlush();
  }
}

module.exports = { Bus };
