import { DATA_CACHE, stopDataCache } from './api.js';

const BASE = import.meta.env.BASE_URL;
const SCOPE = 'elist-wipe:' + BASE;
const LOCAL = ['watch', 'watchOpen', 'watchNotify', 'theme', 'lang', 'sort'];
const appCache = key => key === DATA_CACHE || key.startsWith('elist-shell:' + BASE + ':') || /^(?:shell|data)-v[1-4]$/.test(key);
let registration;
let channel;
let onWipe;
let pending;

export function setupOffline(onClear, register) {
  onWipe = onClear;
  try {
    channel = new BroadcastChannel(SCOPE);
    channel.onmessage = event => {
      if (event.data === 'clear') wipeBrowserData(false);
    };
  } catch { /* у старых браўзерах слухаем storage */ }
  addEventListener('storage', event => {
    if (event.key === SCOPE && event.newValue) wipeBrowserData(false);
  });
  if (register && 'serviceWorker' in navigator) {
    registration = navigator.serviceWorker.register(BASE + 'sw.js', { updateViaCache: 'none' }).catch(() => null);
  }
}

/** Ачыстка пачынаецца сінхронна, каб адкрытыя ўкладкі не запісалі запыты назад са свайго стану. */
export function wipeBrowserData(broadcast = true) {
  return pending ??= clear(broadcast);
}

async function clear(broadcast) {
  onWipe?.('clearing');
  const stopped = stopDataCache();
  let ok = true;
  if (broadcast) {
    try { channel?.postMessage('clear'); } catch { ok = false; }
    try {
      localStorage.setItem(SCOPE, '1');
      localStorage.removeItem(SCOPE);
    } catch { if (!channel) ok = false; }
  }
  for (const [area, keys] of [['localStorage', LOCAL], ['sessionStorage', ['elist-links-ok']]]) {
    try {
      const store = globalThis[area];
      for (const key of keys) {
        store?.removeItem(key);
        if (store?.getItem(key) != null) ok = false;
      }
    } catch { ok = false; }
  }
  try { history.replaceState(null, '', BASE); } catch { ok = false; }
  await stopped;
  try {
    await registration;
    const sw = navigator.serviceWorker;
    if (sw) {
      const scope = new URL(BASE, location.origin).href;
      const owns = reg => reg.scope === scope && [reg.active, reg.installing, reg.waiting].some(w => w?.scriptURL === scope + 'sw.js');
      const regs = (await sw.getRegistrations()).filter(owns);
      for (const reg of regs) await reg.unregister();
      if ((await sw.getRegistrations()).some(owns)) ok = false;
    }
  } catch { ok = false; }
  try {
    if ('caches' in globalThis) {
      const keys = (await caches.keys()).filter(appCache);
      await Promise.allSettled(keys.map(key => caches.delete(key)));
      if ((await caches.keys()).some(appCache)) ok = false;
    }
  } catch { ok = false; }
  onWipe?.(ok ? 'cleared' : 'incomplete');
  return ok;
}
