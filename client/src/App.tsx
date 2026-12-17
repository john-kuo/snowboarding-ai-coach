import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { endSession, forgetMe, ping, sendAsk } from "./api";
import { DRILLS, matchDrill } from "./drills";
import { LANG_LABEL, T } from "./i18n";
import { openQueue, type Item, type Lang, type Level, type Queue } from "./queue";
import { createSyncer } from "./sync";

const pref = <K extends string>(key: string, fallback: K) => (localStorage.getItem(key) as K) ?? fallback;

/** Real reachability: browser online flag AND a health ping, re-checked on a timer. */
function useReachable() {
  const [up, setUp] = useState(navigator.onLine);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      const ok = navigator.onLine && (await ping());
      if (alive) setUp(ok);
    };
    void check();
    const poll = setInterval(check, up ? 20_000 : 5_000);
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    return () => {
      alive = false;
      clearInterval(poll);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
    };
  }, [up, nonce]);
  return [up, () => setNonce((n) => n + 1)] as const;
}

export function App() {
  const [lang, setLang] = useState<Lang>(pref("lang", "en"));
  const [level, setLevel] = useState<Level>(pref("level", "unknown"));
  const [lowBw, setLowBw] = useState(localStorage.getItem("lowBw") === "1");
  const [items, setItems] = useState<Item[]>([]);
  const [partial, setPartial] = useState<Record<string, string>>({});
  const [text, setText] = useState("");
  const [up] = useReachable();
  const queueRef = useRef<Queue | undefined>(undefined);
  const syncerRef = useRef<ReturnType<typeof createSyncer> | undefined>(undefined);
  const t = T[lang];

  const refresh = useCallback(async () => {
    if (queueRef.current) setItems(await queueRef.current.list());
  }, []);

  const flush = useCallback(async () => {
    const r = await syncerRef.current?.flush();
    setPartial({});
    if (r?.retryAt) setTimeout(flush, Math.max(r.retryAt - Date.now(), 500) + 50);
  }, []);

  useEffect(() => {
    void (async () => {
      const queue = await openQueue();
      queueRef.current = queue;
      syncerRef.current = createSyncer({
        queue,
        send: sendAsk,
        onChange: () => void refresh(),
        onDelta: (id, txt) => setPartial((p) => ({ ...p, [id]: txt })),
      });
      await refresh();
      void flush();
    })();
  }, [refresh, flush]);

  // App closing/backgrounded: let the server summarize the session now.
  useEffect(() => {
    const h = () => document.visibilityState === "hidden" && endSession();
    document.addEventListener("visibilitychange", h);
    return () => document.removeEventListener("visibilitychange", h);
  }, []);

  // Back online (or first reachable): send whatever is waiting.
  useEffect(() => {
    if (up) void flush();
  }, [up, flush]);

  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem("lang", lang);
    localStorage.setItem("level", level);
    localStorage.setItem("lowBw", lowBw ? "1" : "0");
  }, [lang, level, lowBw]);

  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => bottom.current?.scrollIntoView?.({ block: "end" }), [items, partial]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const question = text.trim();
    if (!question || !queueRef.current) return;
    setText("");
    await queueRef.current.add({ question, lang, level, lowBandwidth: lowBw });
    await refresh();
    void flush(); // if we're offline this fails fast, backs off, and stays queued
  }

  const open = items.filter((i) => i.status === "pending" || i.status === "sending");
  const sending = items.some((i) => i.status === "sending");
  const status = !up ? "offline" : sending ? "syncing" : "online";

  return (
    <div className="app">
      <header>
        <h1>{t.title}</h1>
        <span className={`status ${status}`} role="status" aria-live="polite">
          <i /> {status === "offline" ? t.offline : status === "syncing" ? t.syncing : t.online}
          {open.length > 0 && ` · ${t.queued(open.length)}`}
        </span>
      </header>

      <div className="controls">
        <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label="Language">
          {(Object.keys(LANG_LABEL) as Lang[]).map((l) => (
            <option key={l} value={l}>{LANG_LABEL[l]}</option>
          ))}
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value as Level)} aria-label={t.level}>
          {(Object.keys(t.levels) as Level[]).map((l) => (
            <option key={l} value={l}>{t.level}: {t.levels[l]}</option>
          ))}
        </select>
        <label className="toggle" title={t.lowBandwidthHint}>
          <input type="checkbox" checked={lowBw} onChange={(e) => setLowBw(e.target.checked)} /> {t.lowBandwidth}
        </label>
      </div>

      <main>
        {items.length === 0 && <p className="empty">{t.empty}</p>}
        {items.map((it) => (
          <Turn key={it.id} it={it} partial={partial[it.id]} lang={lang} onRetry={async () => {
            await syncerRef.current?.retry(it.id);
            void flush();
          }} />
        ))}
        <div ref={bottom} />
      </main>

      <form onSubmit={submit}>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t.placeholder}
          rows={2}
          maxLength={1000}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
          }}
        />
        <button type="submit" disabled={!text.trim()}>{t.ask}</button>
      </form>

      <details className="library">
        <summary>{t.drills}</summary>
        {DRILLS.map((d) => (
          <article key={d.id} className={d.safety ? "safety" : ""}>
            <h3>{d.title[lang]}</h3>
            <p>{d.tip[lang]}</p>
          </article>
        ))}
      </details>
      <footer>
        <small>{t.disclaimer}</small>
        {items.length > 0 && (
          <button className="link" onClick={async () => (await queueRef.current?.clear(), refresh())}>{t.clear}</button>
        )}
        <button
          className="link"
          onClick={async () => {
            if (confirm(t.forgetConfirm)) alert((await forgetMe()) ? t.forgotten : t.forgetFailed);
          }}
        >
          {t.forget}
        </button>
      </footer>
    </div>
  );
}

function Turn({ it, partial, lang, onRetry }: { it: Item; partial?: string; lang: Lang; onRetry: () => void }) {
  const t = T[lang];
  // The tip is matched in the rider's current UI language, so a language switch is respected.
  const tip = useMemo(() => (it.status === "done" ? undefined : matchDrill(it.question, lang)), [it, lang]);
  const body = it.status === "done" ? it.answer : partial;
  return (
    <section>
      <p className="bubble you"><b>{t.you}</b>{it.question}</p>
      {body ? (
        <p className="bubble coach"><b>{t.coach}</b>{body}</p>
      ) : (
        <p className="bubble wait">{it.status === "failed" ? `${t.failed} (${it.error ?? ""})` : t.waiting}</p>
      )}
      {it.status === "failed" && <button className="link" onClick={onRetry}>{t.retry}</button>}
      {tip && !body && (
        <aside className={tip.safety ? "safety" : ""}>
          <b>{t.offlineTip}: {tip.title[lang]}</b>
          <p>{tip.tip[lang]}</p>
        </aside>
      )}
    </section>
  );
}
