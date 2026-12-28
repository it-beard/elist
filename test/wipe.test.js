import { describe, it, expect, vi, afterEach } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

function fixture() {
  const origin = 'https://x.test';
  const replaceState = vi.fn();
  const ls = new Map([['watch', 'abc'], ['theme', 'light'], ['unrelated', 'keep']]);
  const ss = new Map([['elist-links-ok', '1'], ['other', 'keep']]);
  const storage = map => ({ removeItem: k => map.delete(k), getItem: k => map.get(k), setItem: (k, v) => map.set(k, v) });
  const keys = new Set(['elist-shell:/:v5', 'elist-data:/', 'shell-v4', 'data-v4', 'unrelated', 'elist-shell:/other/:v6']);
  let registered = true;
  const unregister = vi.fn(async () => { registered = false; return true; }), other = vi.fn();
  const remove = vi.fn(async key => keys.delete(key));
  vi.stubGlobal('localStorage', storage(ls));
  vi.stubGlobal('sessionStorage', storage(ss));
  vi.stubGlobal('history', { replaceState });
  vi.stubGlobal('location', { origin });
  vi.stubGlobal('caches', { keys: async () => [...keys], delete: remove });
  vi.stubGlobal('navigator', { serviceWorker: { getRegistrations: async () => [
    ...(registered ? [{ scope: origin + '/', active: { scriptURL: origin + '/sw.js' }, unregister }] : []),
    { scope: origin + '/other/', active: { scriptURL: origin + '/other/sw.js' }, unregister: other },
  ] } });
  return { replaceState, ls, ss, keys, unregister, other, remove };
}

describe('Ачысціць даныя праграмы', () => {
  it('прыбірае толькі ўласныя даныя, версіі старых кэшаў і рэгістрацыю разам з гісторыяй бягучага запісу', async () => {
    const { replaceState, ls, ss, keys, unregister, other } = fixture();
    const { wipeBrowserData } = await import('../src/lib/wipe.js');
    expect(await wipeBrowserData()).toBe(true);
    expect(ls).toEqual(new Map([['unrelated', 'keep']]));
    expect(ss).toEqual(new Map([['other', 'keep']]));
    expect(replaceState).toHaveBeenCalledWith(null, '', '/');
    expect([...keys]).toEqual(['unrelated', 'elist-shell:/other/:v6']);
    expect(unregister).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
  });

  it('памылкі выдалення не спыняюць астатнія крокі і не даюць паказаць поспех', async () => {
    const { ss, unregister, remove } = fixture();
    vi.stubGlobal('localStorage', { removeItem: () => { throw new Error('denied'); } });
    remove.mockRejectedValueOnce(new Error('quota'));
    const { wipeBrowserData } = await import('../src/lib/wipe.js');
    expect(await wipeBrowserData()).toBe(false);
    expect(ss.has('elist-links-ok')).toBe(false);
    expect(unregister).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledTimes(4);
  });

  it('без Cache API і service worker астатнія даныя выдаляюцца', async () => {
    const { ls } = fixture();
    vi.stubGlobal('navigator', {});
    delete globalThis.caches;
    const { wipeBrowserData } = await import('../src/lib/wipe.js');
    expect(await wipeBrowserData()).toBe(true);
    expect(ls.has('watch')).toBe(false);
  });

  it('калі адклікаць worker немагчыма, кэшы ўсё роўна выдаляюцца', async () => {
    const { remove } = fixture();
    vi.stubGlobal('navigator', { serviceWorker: { getRegistrations: async () => { throw new Error('no SW'); } } });
    const { wipeBrowserData } = await import('../src/lib/wipe.js');
    expect(await wipeBrowserData()).toBe(false);
    expect(remove).toHaveBeenCalledWith('elist-data:/');
  });
});
