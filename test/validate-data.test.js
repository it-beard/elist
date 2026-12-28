import { describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDatabase, sourceIssues, staleAttempt, validateList } from '../scripts/validate-data.mjs';

const row = { id: '123456789abc', name: 'Запіс' };
const meta = { total: 1, checked: '2026-12-28', checkedAt: '2026-12-28T12:00:00.000Z', updated: '2026-09-10' };
const persons = { ...meta, parts: 2, partCounts: [1, 1] };

describe('Праверка базы перад публікацыяй', () => {
  it('правярае пяць спісаў разам, унікальнасць ID паміж імі і гісторыю дайджэсту', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'elist-check-'));
    const save = (name, value) => writeFile(join(dir, name + '.json'), JSON.stringify(value));
    try {
      const lists = ['materials', 'formations', 'persons', 'wanted', 'terror'];
      for (const [i, kind] of lists.entries()) {
        await save(kind, [{ ...row, id: String(i).padStart(12, '0'), part: 1 }]);
        const extra = {
          persons: { parts: 1, partCounts: [1] }, wanted: { removedTotal: 0 }, terror: { sourceDate: meta.updated },
        };
        await save(kind === 'materials' ? 'meta' : kind + '-meta', { ...meta, ...extra[kind] });
      }
      await save('notified', { sent: {} });
      await expect(readDatabase(dir)).rejects.toThrow(/notified/);
      await save('notified', { sent: { '000000000000': meta.updated } });
      expect(Object.keys(await readDatabase(dir)).sort()).toEqual([...lists].sort());
      await save('formations', [{ ...row, id: '000000000000' }]);
      await expect(readDatabase(dir)).rejects.toThrow(/ID/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('адхіляе пустыя спісы, дрэнныя ідэнтыфікатары і сапсаваныя спасылкі на версіі', () => {
    for (const rows of [[], [row, row], [{ ...row, name: '  ' }], [{ ...row, id: 'bad' }],
      [{ ...row, editOf: '000000000000' }], [{ ...row, replacedBy: row.id }]]) {
      expect(() => validateList('materials', rows, meta)).toThrow();
    }
  });

  it('правярае колькасць актыўных і выдаленых', () => {
    const rows = [row, { ...row, id: '000000000000', removed: meta.updated }];
    expect(() => validateList('wanted', rows, { ...meta, removedTotal: 1 })).not.toThrow();
    expect(() => validateList('wanted', rows, { ...meta, removedTotal: 0 })).toThrow();
    expect(() => validateList('formations', rows, { ...meta, total: 2 })).toThrow();
  });

  it('адхіляе прыватныя палі ў абедзвюх базах асоб, у тым ліку ў выдаленых запісах', () => {
    for (const kind of ['persons', 'terror']) {
      const m = kind === 'persons' ? persons : { ...meta, sourceDate: meta.updated };
      for (const key of ['address', 'info']) {
        const removed = { ...row, id: '000000000000', removed: meta.updated, [key]: '' };
        expect(() => validateList(kind, [{ ...row, part: 1 }, removed], m)).toThrow(/прыватныя/);
      }
    }
  });

  it('не прымае лакальны шлях, параметры ці ўліковыя даныя ў спасылках на крыніцы', () => {
    for (const address of ['file:///tmp/doc', 'http://example.org/', 'https://example.org/doc?rev=1',
      'https://example.org/doc#part', 'https://user@example.org/']) {
      for (const url of [{ sourceFile: address }, { sourceFiles: [address] }, { sourcePage: address }]) {
        expect(() => validateList('formations', [row], { ...meta, ...url })).toThrow();
      }
    }
  });

  it('правярае нумар часткі і цэлыя дадатныя памеры па кожнай частцы МУС', () => {
    const rows = [{ ...row, part: 1 }, { ...row, id: '000000000000', part: 2 }];
    const m = { ...persons, total: 2 };
    expect(() => validateList('persons', rows, m)).not.toThrow();
    for (const part of [0, -1, 3, 1.5, '1', null]) {
      expect(() => validateList('persons', [{ ...row, part }], persons)).toThrow();
    }
    for (const partCounts of [[1], [1, 1, 1], [0, 3], [-1, 3], [1.5, 1], ['2', 1], [null, 2]]) {
      expect(() => validateList('persons', rows, { ...m, partCounts })).toThrow();
    }
    expect(() => validateList('persons', rows.map(x => ({ ...x, part: 1 })), m)).toThrow();
  });

  it('правярае каляндарныя даты і адпаведнасць дня часу праверкі', () => {
    for (const fields of [
      { updated: '2026-02-29' }, { checked: '2026-12-27' }, { checkedAt: 'невядома' },
      { sourceDate: '2026-12-32' }, { availableDate: '2026-12' }, { failingSince: '2026-04-31' },
      { lastSuccessAt: 'невядома' }, { lastSuccessAt: '2026-12-28T12:00:00.001Z' },
      { previewCheckedAt: '2026-13-01' }, { importedAt: '2026-12-28T25:00:00Z' },
    ]) expect(() => validateList('materials', [row], { ...meta, ...fields })).toThrow();
    expect(() => validateList('materials', [row], { ...meta, lastSuccessAt: meta.checkedAt })).not.toThrow();
  });

  it('наяўнасць новай публікацыі КДБ мусіць адпавядаць пазнацы чакання', () => {
    const m = { ...meta, sourceDate: '2026-11-10', availableDate: '2026-12-10', pendingImport: true };
    expect(() => validateList('terror', [row], m)).not.toThrow();
    for (const fields of [{ sourceDate: null }, { availableDate: m.sourceDate }, { pendingImport: false }]) {
      expect(() => validateList('terror', [row], { ...m, ...fields })).toThrow();
    }
  });
});

describe('Дыягностыка свежасці крыніц', () => {
  const now = Date.parse(meta.checkedAt);
  it('бачыць збоі, люстэрка, стары змест і яшчэ не імпартаваны файл нават пасля нядаўняй спробы', () => {
    expect(sourceIssues(meta, now)).toEqual([]);
    const issues = sourceIssues({ ...meta, sourceError: 'timeout', fallback: true, publicationStale: true,
      sourceDate: '2026-11-10', availableDate: '2026-12-10' }, now);
    expect(issues).toEqual(expect.arrayContaining([
      expect.stringMatching(/збой/), expect.stringMatching(/запасная/),
      expect.stringMatching(/публікацыі/), expect.stringMatching(/2026-12-10/),
    ]));
  });

  it('прымае спробу да 36 гадзін таму і разыходжанне гадзіннікаў да 15 хвілін', () => {
    const maxAge = 36 * 3600_000, skew = 15 * 60_000;
    expect(staleAttempt(meta, now + maxAge)).toBe(false);
    expect(staleAttempt(meta, now - skew)).toBe(false);
    expect(staleAttempt(meta, now - skew - 1)).toBe(true);
    expect(staleAttempt({}, now)).toBe(true);
    expect(sourceIssues(meta, now + maxAge + 1)).toEqual([expect.stringMatching(/спробы/)]);
  });
});
