export type UndoKind =
  | 'item.quantity'
  | 'item.create'
  | 'item.update'
  | 'item.move'
  | 'item.delete'
  | 'container.create'
  | 'container.update'
  | 'container.move'
  | 'container.delete'
  | 'category.create'
  | 'category.update'
  | 'category.delete'
  | 'category.restore-presets'
  | 'container.starter-pack';

export interface QuantitySession {
  itemId: string;
  itemName: string;
  unit: string;
  fromQty: number;
  toQty: number;
}

export interface UndoEntry {
  id: string;
  kind: UndoKind;
  label: string;
  undoToastText: string;
  redoToastText: string;
  quantitySession?: QuantitySession;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export interface RecordQuantityStepInput {
  id: string;
  itemId: string;
  itemName: string;
  unit: string;
  prevQty: number;
  nextQty: number;
  makeHandlers: (
    fromQty: number,
    toQty: number,
  ) => {
    undo: () => Promise<void>;
    redo: () => Promise<void>;
  };
}

export interface RecordQuantityStepResult {
  status: 'started' | 'coalesced' | 'net-zero';
  entry: UndoEntry | null;
  session: QuantitySession;
  delta: number;
}

export interface QuantityBadgeSpec {
  text: string;
  tone: 'positive' | 'neutral' | 'danger';
}

export function formatQtyValue(qty: number, unit: string): string {
  const cleanUnit = unit.trim();
  return cleanUnit ? `${qty} ${cleanUnit}` : String(qty);
}

export function formatQuantityBadge(toQty: number, delta: number): QuantityBadgeSpec | undefined {
  if (delta === 0) return undefined;
  if (toQty === 0 && delta < 0) {
    return { text: 'Sin stock', tone: 'danger' };
  }
  if (delta > 0) {
    return { text: `+${delta}`, tone: 'positive' };
  }
  return { text: String(delta), tone: 'neutral' };
}

export function formatQuantityDetail(session: QuantitySession): string {
  const delta = session.toQty - session.fromQty;
  if (delta === 0) {
    return `Sin cambios (${formatQtyValue(session.toQty, session.unit)})`;
  }
  const cleanUnit = session.unit.trim();
  return cleanUnit
    ? `${session.fromQty} → ${session.toQty} ${cleanUnit}`
    : `${session.fromQty} → ${session.toQty}`;
}

export class UndoHistory {
  private readonly maxEntries: number;
  private undoStack: UndoEntry[] = [];
  private redoStack: UndoEntry[] = [];
  private activeQtyEntryId: string | null = null;

  constructor(maxEntries = 20) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  get lastUndo(): UndoEntry | null {
    return this.undoStack[this.undoStack.length - 1] ?? null;
  }

  get lastRedo(): UndoEntry | null {
    return this.redoStack[this.redoStack.length - 1] ?? null;
  }

  push(entry: UndoEntry): void {
    this.activeQtyEntryId = null;
    this.redoStack = [];
    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.splice(0, this.undoStack.length - this.maxEntries);
    }
  }

  sealQuantitySession(): void {
    this.activeQtyEntryId = null;
  }

  recordQuantityStep(input: RecordQuantityStepInput): RecordQuantityStepResult {
    const top = this.lastUndo;
    const canCoalesce =
      top !== null &&
      top.id === this.activeQtyEntryId &&
      top.kind === 'item.quantity' &&
      top.quantitySession?.itemId === input.itemId;

    this.redoStack = [];

    if (canCoalesce && top.quantitySession) {
      const fromQty = top.quantitySession.fromQty;
      const toQty = input.nextQty;
      const delta = toQty - fromQty;
      const session: QuantitySession = {
        itemId: input.itemId,
        itemName: input.itemName,
        unit: input.unit,
        fromQty,
        toQty,
      };

      if (delta === 0) {
        this.undoStack.pop();
        this.activeQtyEntryId = null;
        return { status: 'net-zero', entry: null, session, delta: 0 };
      }

      const handlers = input.makeHandlers(fromQty, toQty);
      top.quantitySession = session;
      top.label = `${input.itemName} (${fromQty} → ${toQty})`;
      top.undoToastText = `Deshecho: "${input.itemName}" volvió a ${formatQtyValue(fromQty, input.unit)}`;
      top.redoToastText = `Rehecho: "${input.itemName}" en ${formatQtyValue(toQty, input.unit)}`;
      top.undo = handlers.undo;
      top.redo = handlers.redo;

      return { status: 'coalesced', entry: top, session, delta };
    }

    const fromQty = input.prevQty;
    const toQty = input.nextQty;
    const delta = toQty - fromQty;
    const session: QuantitySession = {
      itemId: input.itemId,
      itemName: input.itemName,
      unit: input.unit,
      fromQty,
      toQty,
    };

    if (delta === 0) {
      this.activeQtyEntryId = null;
      return { status: 'net-zero', entry: null, session, delta: 0 };
    }

    const handlers = input.makeHandlers(fromQty, toQty);
    const entry: UndoEntry = {
      id: input.id,
      kind: 'item.quantity',
      label: `${input.itemName} (${fromQty} → ${toQty})`,
      undoToastText: `Deshecho: "${input.itemName}" volvió a ${formatQtyValue(fromQty, input.unit)}`,
      redoToastText: `Rehecho: "${input.itemName}" en ${formatQtyValue(toQty, input.unit)}`,
      quantitySession: session,
      undo: handlers.undo,
      redo: handlers.redo,
    };

    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.splice(0, this.undoStack.length - this.maxEntries);
    }
    this.activeQtyEntryId = entry.id;

    return { status: 'started', entry, session, delta };
  }

  popUndo(): UndoEntry | null {
    this.activeQtyEntryId = null;
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    if (this.redoStack.length > this.maxEntries) {
      this.redoStack.splice(0, this.redoStack.length - this.maxEntries);
    }
    return entry;
  }

  popUndoById(id: string): UndoEntry | null {
    const top = this.lastUndo;
    if (!top || top.id !== id) return null;
    return this.popUndo();
  }

  popRedo(): UndoEntry | null {
    this.activeQtyEntryId = null;
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.splice(0, this.undoStack.length - this.maxEntries);
    }
    return entry;
  }

  popRedoById(id: string): UndoEntry | null {
    const top = this.lastRedo;
    if (!top || top.id !== id) return null;
    return this.popRedo();
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.activeQtyEntryId = null;
  }
}
