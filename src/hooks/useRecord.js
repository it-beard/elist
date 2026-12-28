import { createContext, useContext, useEffect, useState } from 'react';
import { fetchChunk } from '../lib/api.js';

export const SnapshotContext = createContext(null);

/** Правяраем і версію фрагмента, і ID канкрэтнай карткі. Пры змене запісу хаваем стары вынік яшчэ да useEffect. */
export function useRecord(i, chunkSize, id) {
  const snapshot = useContext(SnapshotContext);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!snapshot || !id) return;
    let alive = true;
    const n = Math.floor(i / chunkSize), k = i % chunkSize;
    const update = rec => { if (alive) setResult({ snapshot, id, rec }); };
    fetchChunk(snapshot, n)
      .then(async rows => {
        if (rows[k]?.id === id) return rows[k];
        const fresh = await fetchChunk(snapshot, n, true);
        return fresh[k]?.id === id ? fresh[k] : { stale: true };
      })
      .then(update)
      .catch(error => update(error.message === 'Snapshot mismatch' ? { stale: true } : { error: error.message }));
    return () => { alive = false; };
  }, [snapshot, i, chunkSize, id]);
  return result?.snapshot === snapshot && result?.id === id ? result?.rec : null;
}
