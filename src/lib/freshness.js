// Адной спробай нельга пацвердзіць ні абнаўленне базы, ні атрыманне новага файла.
export function pendingImport(m) {
  return Boolean(m?.pendingImport || (m?.availableDate && m.availableDate > (m.sourceDate || '')));
}

export function lastSuccess(m) {
  if (!m) return '';
  if ('lastSuccessAt' in m) {
    if (typeof m.lastSuccessAt !== 'string') return '';
    const success = Date.parse(m.lastSuccessAt);
    if (!Number.isFinite(success) || (m.sourceError && success >= Date.parse(m.checkedAt))) return '';
    return m.lastSuccessAt;
  }
  // Старыя копіі не мелі lastSuccessAt. Пры збоі checkedAt — толькі час спробы.
  if (m.sourceError || m.fallback || pendingImport(m)) return '';
  return m.checkedAt || m.checked || '';
}

export const attemptDay = (m) => (m?.checked || m?.checkedAt || '').slice(0, 10);
