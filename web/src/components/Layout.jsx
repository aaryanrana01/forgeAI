import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Hammer, LayoutGrid, ListChecks, Menu, MessageSquareText, Monitor, Moon, Sun, X } from "lucide-react";
import { api } from "../api";
import { useTheme } from "../theme";

export function Logo({ size = 28 }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="ember-bg flex items-center justify-center rounded-lg text-white shadow-[0_2px_10px_-2px_rgb(255_95_31_/_0.6)]" style={{ width: size, height: size }}>
        <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 20h16" />
          <path d="M7 16l5-11 5 11" />
          <path d="M9.2 11.5h5.6" />
        </svg>
      </span>
      <span className="text-[17px] font-semibold tracking-[-0.03em]">ForgeAI</span>
    </span>
  );
}

function ThemeSwitch() {
  const [theme, setTheme] = useTheme();
  const opts = [["light", Sun, "Light"], ["dark", Moon, "Dark"], ["system", Monitor, "System"]];
  return (
    <div role="radiogroup" aria-label="Colour theme" className="flex p-0.5 rounded-lg bg-panel-2 border border-line">
      {opts.map(([id, Icon, label]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={theme === id}
          aria-label={label}
          title={label}
          onClick={() => setTheme(id)}
          className={`flex-1 h-7 flex items-center justify-center rounded-md transition-colors ${
            theme === id ? "bg-panel text-fg shadow-card border border-line" : "text-subtle hover:text-fg border border-transparent"
          }`}
        >
          <Icon size={14} />
        </button>
      ))}
    </div>
  );
}

function ModelStatus() {
  const [h, setH] = useState(null);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    api.health().then(setH).catch((e) => setH({ ok: false, message: e.message, settings: {} }));
  }, []);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const s = h?.settings || {};
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-panel-2"
      >
        <span className="relative flex h-2 w-2">
          {h?.ok && <span className="absolute inline-flex h-full w-full rounded-full bg-pass opacity-50 animate-ping motion-reduce:animate-none" />}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${h === null ? "bg-subtle" : h.ok ? "bg-pass" : "bg-fail"}`} />
        </span>
        <span className="min-w-0">
          <span className="block text-xs text-subtle">{h === null ? "Checking model" : h.ok ? "Model connected" : "Model unreachable"}</span>
          <span className="block text-[13px] font-medium truncate">{s.model || "–"}</span>
        </span>
      </button>
      {open && h && (
        <div className="absolute bottom-full left-0 mb-2 w-[19rem] bg-panel border border-line rounded-xl p-4 text-sm z-40 shadow-pop fade-in">
          <p className={`font-medium ${h.ok ? "text-pass" : "text-fail"}`}>{h.ok ? "The model backend is reachable" : "The model backend is not reachable"}</p>
          <p className="text-muted mt-1 text-[13px] break-words">{h.message}</p>
          <dl className="mt-3 grid grid-cols-[6.5rem_1fr] gap-y-1.5 text-[13px]">
            <dt className="text-subtle">Backend</dt><dd>{s.backend}</dd>
            <dt className="text-subtle">Agent model</dt><dd className="break-all">{s.model}</dd>
            <dt className="text-subtle">Judge model</dt><dd className="break-all">{s.judge_model}</dd>
            <dt className="text-subtle">Embeddings</dt><dd>{s.embed_model || "none (BM25)"}</dd>
            <dt className="text-subtle">Reranker</dt><dd className="break-all">{s.rerank_model || "none"}</dd>
          </dl>
          <p className="text-subtle text-xs mt-3">Set these in .env and restart the server.</p>
        </div>
      )}
    </div>
  );
}

const NAV = [
  ["/", "Overview", LayoutGrid, true],
  ["/runs", "Runs", ListChecks, false],
  ["/build", "Build an agent", Hammer, false],
  ["/chat", "Chat", MessageSquareText, false],
];

function Sidebar({ onNavigate }) {
  return (
    <div className="flex h-full flex-col gap-6 px-3 py-5">
      <div className="px-2"><Logo /></div>
      <nav aria-label="Main" className="grid gap-0.5">
        {NAV.map(([to, label, Icon, end]) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex items-center gap-2.5 rounded-lg px-2.5 h-9 text-sm transition-colors ${
                isActive ? "bg-panel-2 text-fg font-medium border border-line" : "text-muted hover:text-fg hover:bg-panel-2 border border-transparent"
              }`
            }
          >
            <Icon size={16} strokeWidth={2} />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto grid gap-3">
        <ModelStatus />
        <ThemeSwitch />
      </div>
    </div>
  );
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="hidden lg:block border-r border-line bg-panel/60">
        <div className="sticky top-0 h-screen">
          <Sidebar />
        </div>
      </aside>

      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg/85 backdrop-blur px-4 h-14">
        <Logo size={26} />
        <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" className="p-2 rounded-lg hover:bg-panel-2">
          <Menu size={20} />
        </button>
      </header>
      {open && (
        <div className="lg:hidden fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[264px] bg-panel border-r border-line fade-in">
            <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="absolute right-3 top-4 p-1.5 rounded-lg hover:bg-panel-2">
              <X size={18} />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}

      <main className="min-w-0">
        <div className="max-w-[1180px] mx-auto px-5 sm:px-8 py-8 sm:py-10">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
