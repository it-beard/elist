import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Header, { listStamps } from '../src/components/Header.jsx';
import { LangContext } from '../src/hooks/useLang.jsx';
import { LANGS, STRINGS } from '../src/lib/i18n.js';
import { lastSuccess, pendingImport } from '../src/lib/freshness.js';

const checkedAt = '2026-12-28T15:00:00Z';
const lastSuccessAt = '2026-10-22T09:22:54Z';
const failed = { checkedAt, sourceError: 'HTTP 503', failingSince: '2026-10-23', updated: '2026-09-04' };

it('спроба, анонс, люстэрка і невядомая дата не падмяняюць паспяховую праверку', () => {
  expect(lastSuccess({ checkedAt })).toBe(checkedAt);
  expect(lastSuccess({ checkedAt, lastSuccessAt: null })).toBe('');
  expect(lastSuccess({ checkedAt, fallback: true })).toBe('');
  expect(lastSuccess({ checkedAt, pendingImport: true })).toBe('');
  expect(lastSuccess(failed)).toBe('');
  expect(lastSuccess({ ...failed, lastSuccessAt })).toBe(lastSuccessAt);
  expect(lastSuccess({ ...failed, lastSuccessAt: checkedAt })).toBe('');
  expect(lastSuccess({ checkedAt, lastSuccessAt: 'bad date' })).toBe('');
  expect(lastSuccess({ updated: '2026-09-10' })).toBe('');
  expect(pendingImport({ availableDate: '2026-11-11', sourceDate: '2026-11-11' })).toBe(false);
  expect(pendingImport({ availableDate: '2026-11-11', sourceDate: '2026-12-11' })).toBe(false);
  expect(pendingImport({ availableDate: '2026-11-11' })).toBe(true);
});

describe.each(LANGS)('%s', (lang) => {
  const t = STRINGS[lang];
  const render = (meta) => renderToStaticMarkup(
    <LangContext.Provider value={{ t, lang, setLang: () => {} }}>
      <Header meta={meta} online onHelp={() => {}} />
    </LangContext.Provider>,
  );

  it('папярэджвае пра старую версію КДБ незалежна ад наяўнасці сцяга', () => {
    for (const flag of [false, true, undefined]) {
      const terror = { checkedAt, lastSuccessAt, pendingImport: flag, availableDate: '2026-12-11', sourceDate: '2026-11-10' };
      const head = render({ terror });
      expect(head).toContain(t.pendingSource(t.terrorChecked, '10.11.2026', '11.12.2026'));
      expect(head).not.toContain(checkedAt);
      expect(head).toContain(lastSuccessAt);
    }
    const head = render({ terror: { checkedAt, pendingImport: true } });
    expect(head).toContain(t.pendingSource(t.terrorChecked, '', ''));
    expect(head).not.toMatch(/undefined|<time/);
  });

  it('пры збоі імпарту КДБ тлумачыць і збой, і затрымку абвешчанай версіі', () => {
    const head = render({ terror: { ...failed, lastSuccessAt, sourceDate: '2026-11-10', availableDate: '2026-12-11' } });
    expect(head).toContain(t.terrorDown('23.10.2026', '28.12.2026'));
    expect(head).toContain(`<summary>${t.pendingSource(t.terrorChecked, '10.11.2026', '11.12.2026')}</summary>`);
    expect(head).not.toContain('HTTP 503');
  });

  it('адрознівае запасную крыніцу ад свежай арыгінальнай публікацыі', () => {
    const head = render({ formations: { checkedAt, fallback: true, lastSuccessAt: checkedAt } });
    expect(head).toContain(t.mirrorSource(t.formationsChecked));
    expect(head).not.toContain(t.fallbackSrc);
    expect(render({ checkedAt, fallback: true })).toContain(t.fallbackSrc);
    expect(render({ persons: { updated: '2026-09-10' } })).toContain(t.unknownCheck(t.personsChecked));
  });

  it('пры працяглым збоі МУС адрознівае першую памылку, спробу, паспяховую праверку і змену запісаў', () => {
    vi.useFakeTimers({ now: Date.parse(checkedAt), toFake: ['Date'] });
    try {
      const formations = { ...failed, lastSuccessAt };
      const meta = { formations, persons: failed };
      const head = render(meta);
      const { latest, lists } = listStamps(meta, t, lang);
      expect(latest).toMatchObject({ key: 'f', iso: lastSuccessAt, sub: t.lastChanged('04.09.2026') });
      expect(lists[1].iso).toBe('');
      expect(head).toContain(t.formationsDown('23.10.2026', '28.12.2026'));
      expect(head).toContain(`<summary>${t.mvdFailure(t.formationsChecked)} ${t.lastSuccess(latest.value)}</summary>`);
      expect(head).toContain(t.unknownSuccess);
      expect(head).toContain('04.09.2026');
      expect(head.split(t.incompleteMvd)).toHaveLength(2);
      expect(head).not.toMatch(/HTTP 503|undefined/);
      expect(render({ persons: failed })).not.toContain('<time');
      expect(render({ persons: { ...failed, failingSince: '2026-12-28' } })).not.toContain(t.incompleteMvd);
    } finally { vi.useRealTimers(); }
  });

  it('папярэджвае пра даўнюю публікацыю нават пасля паспяховай праверкі', () => {
    const head = render({ persons: { checkedAt, lastSuccessAt: checkedAt, publicationStale: true, sourceDate: '2026-09-01' } });
    expect(head).toContain(t.oldPublication(t.personsChecked));
    expect(head).toContain(t.incompleteMvd);
    expect(head).toContain('01.09.2026');
    expect(head).toContain(checkedAt);
  });

  it('свежая праверка адной крыніцы не хавае запазненне другой', () => {
    const recent = new Date().toISOString();
    const old = new Date(Date.now() - 37 * 36e5).toISOString();
    const meta = { checkedAt: recent, terror: { checkedAt: old } };
    const { lists, latest } = listStamps(meta, t, lang);
    expect(latest).toMatchObject({ key: 'm', notice: '' });
    expect(lists[1].notice).toBe(t.stale(t.terrorChecked, lists[1].value));
  });
});
