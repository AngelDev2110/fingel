import { describe, expect, it } from 'vitest';
import { formatQuantityBadge, formatQuantityDetail, UndoHistory, type UndoEntry } from './undo';

function noopHandlers() {
  return {
    undo: async () => {},
    redo: async () => {},
  };
}

describe('UndoHistory & quantity coalescing', () => {
  it('records a single quantity adjustment and supports undo/redo cleanly', async () => {
    const history = new UndoHistory();
    let qty = 2;

    const result = history.recordQuantityStep({
      id: 'q1',
      itemId: 'item-1',
      itemName: 'Cable HDMI',
      unit: 'pzas',
      prevQty: 2,
      nextQty: 3,
      makeHandlers: (fromQty, toQty) => ({
        undo: async () => {
          qty = fromQty;
        },
        redo: async () => {
          qty = toQty;
        },
      }),
    });
    qty = 3;

    expect(result.status).toBe('started');
    expect(result.delta).toBe(1);
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);
    expect(history.undoCount).toBe(1);

    // Idempotent pop by ID prevents double-undo
    const undone = history.popUndoById('q1');
    expect(undone).not.toBeNull();
    await undone!.undo();
    expect(qty).toBe(2);
    expect(history.popUndoById('q1')).toBeNull();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);

    const redone = history.popRedoById('q1');
    expect(redone).not.toBeNull();
    await redone!.redo();
    expect(qty).toBe(3);
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);
  });

  it('coalesces rapid taps on the same item into one undo entry restoring the original baseline', async () => {
    const history = new UndoHistory();
    let qty = 2;

    const makeHandlers = (fromQty: number, toQty: number) => ({
      undo: async () => {
        qty = fromQty;
      },
      redo: async () => {
        qty = toQty;
      },
    });

    const step1 = history.recordQuantityStep({
      id: 'q1',
      itemId: 'item-1',
      itemName: 'Pilas AA',
      unit: '',
      prevQty: 2,
      nextQty: 3,
      makeHandlers,
    });
    const step2 = history.recordQuantityStep({
      id: 'q2',
      itemId: 'item-1',
      itemName: 'Pilas AA',
      unit: '',
      prevQty: 3,
      nextQty: 4,
      makeHandlers,
    });
    const step3 = history.recordQuantityStep({
      id: 'q3',
      itemId: 'item-1',
      itemName: 'Pilas AA',
      unit: '',
      prevQty: 4,
      nextQty: 5,
      makeHandlers,
    });
    qty = 5;

    expect(step1.status).toBe('started');
    expect(step2.status).toBe('coalesced');
    expect(step3.status).toBe('coalesced');
    expect(step3.delta).toBe(3);
    expect(step3.session.fromQty).toBe(2);
    expect(step3.session.toQty).toBe(5);
    expect(history.undoCount).toBe(1);
    expect(history.lastUndo?.id).toBe('q1');

    const popped = history.popUndo();
    await popped!.undo();
    expect(qty).toBe(2);

    const redone = history.popRedo();
    await redone!.redo();
    expect(qty).toBe(5);
  });

  it('removes the active quantity entry when rapid adjustments cancel out to net-zero', () => {
    const history = new UndoHistory();

    history.recordQuantityStep({
      id: 'q1',
      itemId: 'item-1',
      itemName: 'Cinta',
      unit: 'rollos',
      prevQty: 4,
      nextQty: 5,
      makeHandlers: noopHandlers,
    });

    const back = history.recordQuantityStep({
      id: 'q2',
      itemId: 'item-1',
      itemName: 'Cinta',
      unit: 'rollos',
      prevQty: 5,
      nextQty: 4,
      makeHandlers: noopHandlers,
    });

    expect(back.status).toBe('net-zero');
    expect(back.delta).toBe(0);
    expect(back.entry).toBeNull();
    expect(history.canUndo).toBe(false);
    expect(formatQuantityDetail(back.session)).toBe('Sin cambios (4 rollos)');
  });

  it('starts a separate entry when switching items or after sealing the quantity session', () => {
    const history = new UndoHistory();

    history.recordQuantityStep({
      id: 'a1',
      itemId: 'item-a',
      itemName: 'Tornillos',
      unit: '',
      prevQty: 10,
      nextQty: 11,
      makeHandlers: noopHandlers,
    });
    history.recordQuantityStep({
      id: 'b1',
      itemId: 'item-b',
      itemName: 'Clavos',
      unit: '',
      prevQty: 5,
      nextQty: 4,
      makeHandlers: noopHandlers,
    });
    expect(history.undoCount).toBe(2);

    history.sealQuantitySession();
    const b2 = history.recordQuantityStep({
      id: 'b2',
      itemId: 'item-b',
      itemName: 'Clavos',
      unit: '',
      prevQty: 4,
      nextQty: 3,
      makeHandlers: noopHandlers,
    });
    expect(b2.status).toBe('started');
    expect(history.undoCount).toBe(3);
  });

  it('enforces maxEntries limit, clears redo stack on new mutations, and formats badges', () => {
    const history = new UndoHistory(3);
    for (let i = 1; i <= 4; i += 1) {
      const entry: UndoEntry = {
        id: `e${i}`,
        kind: 'item.update',
        label: `Edit ${i}`,
        undoToastText: `Undo ${i}`,
        redoToastText: `Redo ${i}`,
        ...noopHandlers(),
      };
      history.push(entry);
    }

    expect(history.undoCount).toBe(3);
    expect(history.lastUndo?.id).toBe('e4');

    history.popUndo();
    expect(history.canRedo).toBe(true);

    history.push({
      id: 'e5',
      kind: 'category.delete',
      label: 'Delete cat',
      undoToastText: 'Restored',
      redoToastText: 'Deleted',
      ...noopHandlers(),
    });
    expect(history.canRedo).toBe(false);

    expect(formatQuantityBadge(3, 1)).toEqual({ text: '+1', tone: 'positive' });
    expect(formatQuantityBadge(2, -1)).toEqual({ text: '-1', tone: 'neutral' });
    expect(formatQuantityBadge(0, -1)).toEqual({ text: 'Sin stock', tone: 'danger' });
    expect(formatQuantityBadge(2, 0)).toBeUndefined();

    history.clear();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });
});
