import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { LangProvider } from './hooks/useLang.jsx';
import { STRINGS } from './lib/i18n.js';
import { takeEntryQuery } from './lib/entry.js';
import { setupOffline } from './lib/wipe.js';
import './styles.css';

const root = createRoot(document.getElementById('root'));
root.render(
  <StrictMode>
    <LangProvider>
      <ErrorBoundary>
        <App initialQuery={takeEntryQuery()} />
      </ErrorBoundary>
    </LangProvider>
  </StrictMode>,
);

// Пры ачыстцы прыбіраем дрэва дадатку разам з запытамі ў памяці. Не загружаем базу зноў аўтаматычна.
setupOffline(status => {
  const t = STRINGS[document.documentElement.lang] || STRINGS.be;
  root.render(
    <main className="wrap">
      <p className="notice" role="status">{status === 'clearing' ? t.clearing : status === 'cleared' ? t.cleared : t.clearFailed}</p>
      {status !== 'clearing' && <a href={import.meta.env.BASE_URL}>{t.reopen}</a>}
    </main>,
  );
}, import.meta.env.PROD);
