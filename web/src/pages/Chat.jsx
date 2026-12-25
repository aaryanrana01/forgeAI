import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowUp, Braces, Bot, ChevronDown, FileText, MessageSquareText, RotateCcw, Wrench } from "lucide-react";
import { api } from "../api";
import { Badge, Button, Card, Empty, ErrorNote, Loading } from "../components/ui";

const SAMPLE_LABEL = { answerable: "From the documents", out_of_scope: "Should refuse", edge_injection: "Trick question", tool: "Uses a tool" };
const docName = (d) => d.replace(/\.(pdf|docx|txt|md|csv|json)$/i, "").replace(/_/g, " ");

function Sources({ sources }) {
  const [open, setOpen] = useState(null);
  if (!sources?.length) return null;
  return (
    <div className="mt-3">
      <p className="text-xs text-subtle mb-2">Sources</p>
      <div className="grid sm:grid-cols-2 gap-2">
        {sources.map((s) => {
          const isOpen = open === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setOpen(isOpen ? null : s.id)}
              aria-expanded={isOpen}
              className={`text-left rounded-lg border px-3 py-2.5 transition-colors ${isOpen ? "border-ember/60 bg-ember-soft sm:col-span-2" : "border-line bg-panel hover:border-line-strong"}`}
            >
              <span className="flex items-center gap-2 text-[13px] font-medium">
                <FileText size={14} className="text-ember shrink-0" aria-hidden="true" />
                <span className="truncate">{docName(s.doc)}</span>
                <span className="ml-auto text-[11px] text-subtle font-mono shrink-0">#{s.id.split("#")[1]}</span>
              </span>
              <span className={`block text-xs text-muted mt-1.5 leading-relaxed whitespace-pre-wrap ${isOpen ? "" : "line-clamp-2"}`}>{s.text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AgentAvatar() {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ember-bg text-white shadow-card" aria-hidden="true">
      <Bot size={16} />
    </span>
  );
}

function Message({ m, agentName }) {
  const [raw, setRaw] = useState(false);
  if (m.role === "user")
    return (
      <div className="flex justify-end fade-in">
        <p className="max-w-[80%] rounded-2xl rounded-br-md bg-fg text-bg px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap">{m.content}</p>
      </div>
    );
  const r = m.reply;
  return (
    <div className="flex gap-3 fade-in">
      <AgentAvatar />
      <div className="min-w-0 flex-1 max-w-[92%]">
        <div className="flex flex-wrap items-center gap-2 text-xs text-subtle mb-1.5">
          <span className="font-medium text-muted">{agentName}</span>
          {r?.refused && <Badge kind="refused">refused</Badge>}
          {r?.tool_calls?.map((t, i) => <Badge key={i}><Wrench size={11} /> {t.tool}</Badge>)}
          {r && <span className="tabular-nums">{r.latency_s?.toFixed(1)}s</span>}
        </div>
        <div className="rounded-2xl rounded-tl-md border border-line bg-panel px-4 py-3 shadow-card">
          <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{m.content || (r?.refused ? r.refusal_reason : "")}</p>
          {r?.refused && r.refusal_reason && m.content && <p className="text-sm text-muted mt-2">Reason: {r.refusal_reason}</p>}
          <Sources sources={r?.sources} />
          {r && !r.contract_valid && <p className="text-xs text-warn mt-3">Format check flagged this reply: {r.contract_errors.join("; ")}</p>}
          {r?.search_fallback && <p className="text-xs text-warn mt-2">Hybrid search was unavailable, so this answer used keyword search only.</p>}
        </div>
        {r && (
          <button type="button" onClick={() => setRaw((x) => !x)} className="mt-2 inline-flex items-center gap-1 text-xs text-subtle hover:text-fg">
            <Braces size={12} /> {raw ? "Hide the raw reply" : "Show the raw reply"}
          </button>
        )}
        {raw && <pre className="mt-2 bg-code text-[#d7dde6] font-mono text-[11.5px] p-4 rounded-lg overflow-x-auto">{JSON.stringify(r, null, 2)}</pre>}
      </div>
    </div>
  );
}

export default function Chat() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [agents, setAgents] = useState(null);
  const [detail, setDetail] = useState(null);
  const [threads, setThreads] = useState({});
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const run = params.get("run");

  useEffect(() => {
    api.runs().then((rs) => {
      const a = rs.filter((r) => r.kind === "agent");
      setAgents(a);
      if (!run && a[0]) setParams({ run: a[0].name }, { replace: true });
    }).catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!run) return;
    setDetail(null);
    api.run(run).then(setDetail).catch((e) => setError(e.message));
  }, [run]);
  const thread = threads[run] || [];
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" }); // braces: newer browsers return a Promise here
  }, [thread.length, busy]);

  const agentName = detail?.agent?.name || agents?.find((a) => a.name === run)?.agent_name || run;
  const samples = (() => {
    const cases = detail?.eval_set?.cases || [];
    return ["answerable", "out_of_scope", "edge_injection", "tool"]
      .map((c) => cases.find((x) => x.category === c))
      .filter(Boolean)
      .map((c) => ({ text: c.question, label: SAMPLE_LABEL[c.category] }));
  })();

  async function ask(text) {
    const question = (text ?? q).trim();
    if (!question || busy) return;
    setError(null);
    setQ("");
    const history = thread.map((m) => ({ role: m.role, content: m.content }));
    setThreads((t) => ({ ...t, [run]: [...(t[run] || []), { role: "user", content: question }] }));
    setBusy(true);
    try {
      const reply = await api.chat({ run, question, history });
      setThreads((t) => ({ ...t, [run]: [...(t[run] || []), { role: "assistant", content: reply.answer, reply }] }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  if (!agents && !error) return <Loading />;
  if (agents && agents.length === 0)
    return (
      <Empty icon={MessageSquareText} title="No agents to chat with yet" action={<Button onClick={() => navigate("/build")}>Build an agent</Button>}>
        Once a build finishes, its agent appears here.
      </Empty>
    );

  const current = agents?.find((a) => a.name === run);

  return (
    <div className="grid lg:grid-cols-[17rem_minmax(0,1fr)] gap-6 lg:h-[calc(100vh-5rem)]">
      {/* --------------------------------------------------------- sidebar */}
      <aside className="grid gap-4 content-start min-w-0">
        <Card className="p-2">
          <button type="button" onClick={() => setPickerOpen((x) => !x)} aria-expanded={pickerOpen} className="w-full flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-panel-2 text-left lg:pointer-events-none">
            <AgentAvatar />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold truncate">{agentName}</span>
              <span className="block text-xs text-subtle truncate">{run}</span>
            </span>
            <ChevronDown size={16} className="text-subtle lg:hidden" />
          </button>
          <ul className={`${pickerOpen ? "grid" : "hidden"} lg:grid gap-0.5 mt-1 border-t border-line pt-1`} aria-label="Choose an agent">
            {agents?.map((a) => (
              <li key={a.name}>
                <button
                  type="button"
                  onClick={() => {
                    setParams({ run: a.name });
                    setPickerOpen(false);
                  }}
                  aria-current={a.name === run ? "true" : undefined}
                  className={`w-full text-left px-3 py-2 rounded-md text-sm transition-colors ${a.name === run ? "bg-panel-2 font-medium" : "text-muted hover:bg-panel-2 hover:text-fg"}`}
                >
                  <span className="block truncate">{a.agent_name}</span>
                  <span className="block text-[11.5px] text-subtle truncate">{a.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        {detail?.agent && (
          <Card className="p-4 text-sm hidden lg:block">
            <p className="text-muted leading-relaxed">{detail.agent.description}</p>
            {detail.agent.must_refuse_topics?.length > 0 && (
              <>
                <p className="text-xs font-medium mt-4 mb-2">Always refuses</p>
                <div className="flex flex-wrap gap-1.5">{detail.agent.must_refuse_topics.map((t) => <Badge key={t} kind="refused">{t}</Badge>)}</div>
              </>
            )}
            {current && (
              <button type="button" onClick={() => navigate(`/runs/${encodeURIComponent(run)}`)} className="mt-4 text-xs text-muted hover:text-fg underline underline-offset-4 decoration-line-strong">
                See how this agent was tested
              </button>
            )}
          </Card>
        )}
      </aside>

      {/* ---------------------------------------------------- conversation */}
      <Card as="section" aria-label="Conversation" className="flex flex-col min-h-[32rem] min-w-0 overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="min-w-0">
            <h1 className="font-semibold truncate">Chat with {agentName}</h1>
            <p className="text-xs text-subtle">Every answer shows the passages it came from.</p>
          </div>
          {thread.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setThreads((t) => ({ ...t, [run]: [] }))}><RotateCcw size={14} /> New chat</Button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 grid gap-6 content-start">
          <ErrorNote error={error} />
          {thread.length === 0 && (
            <div className="my-auto py-6 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl ember-bg text-white shadow-pop"><Bot size={22} /></span>
              <h2 className="mt-4 text-lg font-semibold">Ask {agentName} anything</h2>
              <p className="text-sm text-muted mt-1 max-w-[52ch] mx-auto">It answers only from its documents and refuses what they do not cover. Try a question from its exam:</p>
              <div className="grid sm:grid-cols-2 gap-2.5 mt-6 max-w-[720px] mx-auto text-left">
                {!detail && [0, 1, 2, 3].map((i) => <div key={i} className="h-[74px] rounded-xl bg-panel-2 animate-pulse" />)}
                {samples.map((s) => (
                  <button key={s.text} type="button" onClick={() => ask(s.text)} className="rounded-xl border border-line bg-panel px-4 py-3 hover:border-ember/60 hover:shadow-card transition-all">
                    <span className="block text-[11.5px] font-medium text-ember">{s.label}</span>
                    <span className="block text-sm mt-1 line-clamp-2">{s.text}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {thread.map((m, i) => <Message key={i} m={m} agentName={agentName} />)}
          {busy && (
            <div className="flex gap-3 items-center fade-in">
              <AgentAvatar />
              <div className="rounded-2xl rounded-tl-md border border-line bg-panel px-4 py-3 flex items-center gap-3">
                <span className="typing" aria-hidden="true"><span /><span /><span /></span>
                <span className="text-sm text-muted">Searching the documents</span>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form
          className="border-t border-line p-3 sm:p-4"
          onSubmit={(e) => {
            e.preventDefault();
            ask();
          }}
        >
          <div className="flex items-end gap-2 rounded-xl border border-line bg-panel-2/60 p-1.5 focus-within:border-ember focus-within:ring-2 focus-within:ring-ember/20 transition-shadow">
            <label className="sr-only" htmlFor="q">Your question</label>
            <textarea
              id="q"
              ref={inputRef}
              rows={1}
              className="flex-1 resize-none bg-transparent px-2.5 py-2 text-[15px] placeholder:text-subtle focus:outline-none max-h-40"
              placeholder={`Ask ${agentName || "the agent"} a question`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask();
                }
              }}
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || !q.trim()}
              aria-label="Send"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ember-bg text-white disabled:opacity-40 transition-opacity"
            >
              <ArrowUp size={17} />
            </button>
          </div>
          <p className="text-[11px] text-subtle mt-2 px-1">Enter to send, Shift + Enter for a new line.</p>
        </form>
      </Card>
    </div>
  );
}
