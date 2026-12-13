export interface TextHistorySnapshot {
  content: string;
  selectionStart: number;
  selectionEnd: number;
}

export class SplitUndoManager {
  private undoStack: TextHistorySnapshot[] = [];
  private redoStack: TextHistorySnapshot[] = [];
  private lastEditAt = 0;
  private readonly maxEntries: number;
  private readonly coalesceMs: number;

  constructor(maxEntries = 150, coalesceMs = 400) {
    this.maxEntries = maxEntries;
    this.coalesceMs = coalesceMs;
  }

  reset(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.lastEditAt = 0;
  }

  recordChange(prev: TextHistorySnapshot, next: TextHistorySnapshot, forceNewEntry = false): void {
    if (prev.content === next.content) return;
    const now = Date.now();
    const shouldCoalesce =
      !forceNewEntry &&
      this.undoStack.length > 0 &&
      now - this.lastEditAt < this.coalesceMs &&
      Math.abs(next.content.length - prev.content.length) <= 4;

    if (!shouldCoalesce) {
      this.undoStack.push({ ...prev });
      if (this.undoStack.length > this.maxEntries) {
        this.undoStack.shift();
      }
    }
    this.redoStack = [];
    this.lastEditAt = now;
  }

  undo(current: TextHistorySnapshot): TextHistorySnapshot | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    this.redoStack.push({ ...current });
    this.lastEditAt = 0;
    return prev;
  }

  redo(current: TextHistorySnapshot): TextHistorySnapshot | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.undoStack.push({ ...current });
    this.lastEditAt = 0;
    return next;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }
}
