import { describe, expect, it, vi } from 'vitest';
import { checkedSent, deliverDigest } from '../scripts/notify.mjs';

const today = '2026-09-10';

describe('Гісторыя адпраўкі', () => {
  it('спыняе рассылку пры страчаным ці пашкоджаным стане', () => {
    for (const sent of [null, undefined, {}, [], 'x', { invalid: today }, { '123456789abc': '2026-02-29' }]) {
      expect(() => checkedSent({ sent })).toThrow(/notified/);
    }
    const sent = { '123456789abc': today };
    expect(checkedSent({ sent })).toEqual(sent);
  });
});

describe('Дайджэст без сеткі', () => {
  const digest = { messages: ['A', 'B'], ids: [['a'], ['b']] };
  const makeOpts = () => ({
    sent: {}, byId: new Map([['a', { editOf: 'old' }], ['b', {}]]), today,
    send: vi.fn(async () => Response.json({ ok: true })),
    saveState: vi.fn(async () => {}),
  });
  it('захоўвае толькі пацверджаныя часткі, адразу пасля кожнай адпраўкі', async () => {
    const opts = makeOpts();
    opts.send.mockImplementationOnce(async () => Response.json({ ok: true }))
      .mockImplementationOnce(async () => Response.json({ ok: false }));
    await expect(deliverDigest(digest, opts)).rejects.toThrow(/не пацвердзіў/);
    expect(opts.sent).toEqual({ a: today, old: today });
    expect(opts.saveState).toHaveBeenCalledTimes(1);
    expect(opts.saveState.mock.invocationCallOrder[0]).toBeLessThan(opts.send.mock.invocationCallOrder[1]);
  });
  it('збой запісу спыняе далейшую адпраўку, у пробным рэжыме стан не змяняецца', async () => {
    const opts = makeOpts();
    opts.saveState.mockRejectedValueOnce(new Error('disk'));
    await expect(deliverDigest(digest, opts)).rejects.toThrow('disk');
    expect(opts.send).toHaveBeenCalledTimes(1);
    const test = { ...makeOpts(), test: true };
    await deliverDigest(digest, test);
    expect(test.sent).toEqual({});
    expect(test.saveState).not.toHaveBeenCalled();
  });
  it('пустая чарга або невядомы ID у любой частцы спыняюць адпраўку да пачатку', async () => {
    const opts = makeOpts();
    await expect(deliverDigest({ messages: [], ids: [] }, opts)).rejects.toThrow(/чарга/);
    await expect(deliverDigest({ ...digest, ids: [['a'], ['c']] }, opts)).rejects.toThrow(/чарга/);
    expect(opts.send).not.toHaveBeenCalled();
  });
  it('не піша ў журнал цела адказу і не ставіць пазнаку пасля HTTP-памылкі', async () => {
    const opts = makeOpts();
    opts.send.mockImplementationOnce(async () => new Response('sensitive', { status: 500 }));
    await expect(deliverDigest(digest, opts)).rejects.toThrow(/^Telegram HTTP 500$/);
    expect(opts.saveState).not.toHaveBeenCalled();
    expect(opts.sent).toEqual({});
  });
});
