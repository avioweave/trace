// Undo/redo of whole-project snapshots. Snapshots are JSON strings so later
// edits can't mutate history by reference.

export class History {
  constructor(limit = 200) {
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
  }

  // Record the state BEFORE a change.
  push(state, label = '') {
    this.undoStack.push({ s: JSON.stringify(state), label });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }

  // Pass the CURRENT state; returns {state, label} to restore, or null.
  undo(current) {
    const e = this.undoStack.pop();
    if (!e) return null;
    this.redoStack.push({ s: JSON.stringify(current), label: e.label });
    return { state: JSON.parse(e.s), label: e.label };
  }

  redo(current) {
    const e = this.redoStack.pop();
    if (!e) return null;
    this.undoStack.push({ s: JSON.stringify(current), label: e.label });
    return { state: JSON.parse(e.s), label: e.label };
  }

  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}
