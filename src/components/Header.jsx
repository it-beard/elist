import { useState, useRef, useEffect, useId } from 'react';
import { fmtDate, fmtLocalDate, fmtTime, relDay, STALE_HOURS, hoursSince, daysAgo } from '../lib/format.js';
import { attemptDay, lastSuccess as stampOf, pendingImport } from '../lib/freshness.js';
import { useLang } from '../hooks/useLang.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import LangToggle from './LangToggle.jsx';

export { stampOf };

/**
 * Даты для папярэджання пра збой праверкі (failingSince — першы збой запар; старая мета
 * без поля — дата апошняй праверкі, як раней) і дата апошняй спробы, калі яна іншая (у першы дзень збою яе няма чаго
 * паўтараць). Чыстая функцыя.
 */
export function downDates(m) {
  const tried = attemptDay(m);
  const since = m.failingSince || tried;
  return [fmtDate(since), tried && tried !== since ? fmtDate(tried) : ''];
}

/** Дата паспяховай праверкі і дата файла — асобныя палі. Пры збоі спроба бачная ў папярэджанні. */
export function listStamps(meta, t, lang) {
  const sources = [
    ['m', t.updatedMaterials, meta, t.sourceDown],
    ['f', t.formationsChecked, meta?.formations, t.formationsDown],
    ['p', t.personsChecked, meta?.persons, t.personsDown],
    ['t', t.terrorChecked, meta?.terror, t.terrorDown],
    ['w', t.wantedChecked, meta?.wanted, t.wantedDown],
  ];
  const lists = [];
  let latest = null;
  for (const [key, label, m, down] of sources) {
    if (!m || !(m.total || m.updated || attemptDay(m) || m.lastSuccessAt || m.sourceDate || m.sourceError || m.publicationStale || pendingImport(m))) continue;
    const iso = stampOf(m);
    const value = updatedLabel(iso, t, lang);
    const versionLabel = key === 'w' ? t.wantedSource : t.terrorSource;
    const mvd = key === 'f' || key === 'p';
    const sub = m.sourceDate ? versionLabel(fmtDate(m.sourceDate)) : mvd && m.updated ? t.lastChanged(fmtDate(m.updated)) : '';
    const pending = pendingImport(m);
    const notices = [], details = [];
    if (pending) notices.push(t.pendingSource(label, fmtDate(m.sourceDate), fmtDate(m.availableDate)));
    if (m.sourceError) {
      const [since, tried] = downDates(m);
      const failure = down(since || '—', tried);
      const success = iso ? t.lastSuccess(value) : t.unknownSuccess;
      // Асноўная дата бачная адразу, падрабязнасці збою раскрываюцца па націску.
      if (pending) details.push(failure, success);
      else if (mvd) {
        notices.push(t.mvdFailure(label), success);
        details.push(failure);
      } else notices.push(failure, success);
    }
    if (m.fallback) notices.push(key === 'm' ? t.fallbackSrc : t.mirrorSource(label));
    if (m.publicationStale && !m.sourceError) notices.push(t.oldPublication(label));
    if (mvd && (m.sourceError || m.publicationStale) && sub) {
      (m.sourceError ? details : notices).push(sub[0].toUpperCase() + sub.slice(1) + '.');
    }
    if (!m.sourceError && !m.publicationStale && !pending && !m.fallback) {
      if (!iso) notices.push(t.unknownCheck(label));
      else if (hoursSince(iso) > STALE_HOURS) notices.push(t.stale(label, value));
    }
    const row = { key, label, iso, value, sub, notice: notices.join(' '), details: details.join(' ') };
    lists.push(row);
    if (iso && (!latest || Date.parse(iso) > Date.parse(latest.iso))) latest = row;
  }
  return { lists, latest };
}

export default function Header({ meta, online, onHelp }) {
  const { t, lang } = useLang();
  const [showTip, setShowTip] = useState(false);
  const wrapRef = useRef(null);
  const tipId = useId();

  const { lists, latest } = listStamps(meta, t, lang);
  const mvdWarning = [meta?.formations, meta?.persons].some((m) =>
    m?.publicationStale || (m?.sourceError && daysAgo(m.failingSince || m.lastSuccessAt || m.updated) > 30));

  // Папоў з датамі па кожным спісе: адкрываецца кнопкай, зачыняецца ёю ж, Escape ці націскам па-за ім;
  // сам не знікае, пакуль чытаюць (даступнасць: hoverable, persistent, dismissible).
  useEffect(() => {
    if (!showTip) return;
    const onDocClick = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setShowTip(false); };
    const onKey = (e) => { if (e.key === 'Escape') setShowTip(false); };
    document.addEventListener('pointerdown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [showTip]);

  return (
    <header className="top wrap">
      <div className="top-row">
        <h1>{t.title}</h1>
        <button type="button" className="theme help-btn" title={t.help} aria-label={t.help} onClick={onHelp}>?</button>
        <LangToggle />
        <ThemeToggle />
      </div>
      <p className="sub">
        {lists.length ? (
          <span className="updated-wrap" ref={wrapRef}>
            <button
              type="button"
              className="updated-btn"
              onClick={() => setShowTip((v) => !v)}
              aria-expanded={showTip}
              aria-describedby={showTip ? tipId : undefined}
            >
              {latest ? <>{t.updated} · {latest.label} <time dateTime={latest.iso}>{latest.value}</time></> : t.unknownSuccess}
            </button>
            {showTip && (
              <span id={tipId} className="updated-tip" role="tooltip">
                <span className="updated-tip-desc">{t.updatedTipHint}</span>
                <span className="updated-tip-list">
                  {lists.map((it) => (
                    <span key={it.key} className={`updated-tip-item${it.sub ? ` with-sub ${it.key}` : ''}`}>
                      <span className="updated-tip-row">
                        <span className="tip-label">
                          <span className={`tip-dot ${it.key}`} aria-hidden="true" />
                          <span>{it.label}:</span>
                        </span>
                        <span className="tip-val">{it.value}</span>
                      </span>
                      {it.sub && <span className="updated-tip-sub">{it.sub}</span>}
                    </span>
                  ))}
                </span>
              </span>
            )}
          </span>
        ) : ' '}
      </p>
      {lists.map(({ key, notice, details }) => details ? (
        <details className="notice warn" key={key}>
          <summary>{notice}</summary>
          {details}
        </details>
      ) : notice && <p className="notice warn" key={key}>{notice}</p>)}
      {mvdWarning && <p className="notice warn"><strong>{t.incompleteMvd}</strong></p>}
      {!online && meta && <p className="notice">{t.offline}</p>}
    </header>
  );
}

function updatedLabel(iso, t, lang) {
  if (!iso) return '—';
  if (!iso.includes('T')) return fmtDate(iso);
  const rel = relDay(iso);
  const time = fmtTime(iso, lang);
  if (rel) return `${t[rel]} ${t.at} ${time}`;
  return `${fmtLocalDate(iso)} ${time}`;
}
