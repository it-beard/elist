import { useEffect, useState } from 'react';
import { takeEntryQuery } from '../lib/entry.js';

/** Не запісваем запыт у гісторыю, сховішча ці адрас. */
export function useQuery(initialQuery) {
  const [value, setValue] = useState(initialQuery || '');
  useEffect(() => {
    const read = () => {
      const q = takeEntryQuery();
      if (q !== null) setValue(q);
    };
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);
  return [value, setValue];
}
