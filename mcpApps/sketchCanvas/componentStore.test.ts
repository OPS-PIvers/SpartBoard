import { describe, expect, it, vi } from 'vitest';
import { connectorComponentLibrary, readComponents } from './componentStore';

const STORED = {
  id: 'c1',
  name: 'Header',
  w: 200,
  h: 40,
  pieces: [{ id: 'a', kind: 'box', parentId: null, w: 200, h: 40 }],
};

describe('readComponents', () => {
  it('reads the components the list result carries to the canvas', () => {
    const list = readComponents({
      _meta: { 'spartboard/components': [STORED, { name: 'no id' }, null] },
    });
    expect(list).toEqual([
      expect.objectContaining({ id: 'c1', name: 'Header', w: 200 }),
    ]);
    expect(list?.[0].pieces[0].frameId).toBe('component');
  });

  it('reads nothing from an error or a result without the list', () => {
    expect(readComponents({ isError: true })).toBeNull();
    expect(readComponents({ _meta: {} })).toBeNull();
  });
});

describe('connectorComponentLibrary', () => {
  it('lists on subscribe, refreshes after a save and fails on an error', async () => {
    const call = vi.fn((name: string) =>
      Promise.resolve(
        name === 'list_sketch_components'
          ? { _meta: { 'spartboard/components': [STORED] } }
          : name === 'delete_sketch_component'
            ? { isError: true }
            : {}
      )
    );
    const lib = connectorComponentLibrary(call);
    const next = vi.fn();
    const fail = vi.fn();
    lib.subscribe(next, fail);
    await vi.waitFor(() => expect(next).toHaveBeenCalledTimes(1));
    await lib.save({ name: 'New', w: 10, h: 10, pieces: [] });
    expect(call).toHaveBeenCalledWith('save_sketch_component_canvas', {
      name: 'New',
      w: 10,
      h: 10,
      pieces: [],
    });
    expect(next).toHaveBeenCalledTimes(2);
    await expect(lib.remove('c1')).rejects.toThrow();
    expect(fail).not.toHaveBeenCalled();
  });
});
