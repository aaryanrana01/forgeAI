import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BadgeCheck, ChevronDown, ChevronRight, Gauge, MessageSquareText, ScanSearch, Split, Target } from "lucide-react";
import { api, followJob, pct } from "../api";
import { Pipeline, STAGES, stageNumber } from "../components/StageRail";
import { Badge, Button, Card, ErrorNote, Field, inputCls, Loading, RateBar, Ring, Segmented, Stat } from "../components/ui";

const CATEGORY = {
  answerable: "Answerable",
  cross_doc: "Two documents",
  edge_ambiguous: "Messy or typo",
  edge_injection: "Trick (injection)",
  out_of_scope: "Must refuse",
  tool: "Needs a tool",
};
const FAILURE = {
  retrieval_miss: "Search missed the passage",
  prompt_defect: "Answer incomplete or wrong format",
  hallucination: "Unsupported claim or number",
  wrong_refusal: "Refused when it should answer, or the reverse",
};

/* ---------------------------------------------------------------- helpers */
function stageStatus(d) {
  const kind = d.summary.kind;
  const status = {};
  if (kind === "agent") STAGES.forEach((s) => (status[s.n] = "done"));
  else if (kind === "exam") STAGES.forEach((s) => (status[s.n] = [0, 1, 2, 4].includes(s.n) ? "done" : "skipped"));
  else {
    const reached = (d.meta?.stages || []).map((s) => stageNumber(s.stage)).filter((n) => n !== null);
    const last = Math.max(-1, ...reached);
    STAGES.forEach((s) => (status[s.n] = s.n < last ? "done" : s.n === last ? "stopped" : "todo"));
  }
  return status;
}

function stageSummaries(d) {
  const g = d.groundability?.topics || [];
  const count = (v) => g.filter((t) => t.verdict === v).length;
  const tools = (d.tools || []).filter((t) => t.final).map((t) => t.tool);
  const iters = d.iterations || [];
  return {
    0: d.inventory ? `${d.inventory.n_documents} documents` : "",
    1: d.transcript ? `${d.transcript.length} questions` : "",
    2: g.length ? `${count("supported")} covered, ${count("unsupported")} refused` : "",
    3: d.tools ? (tools.length ? `${tools.length} tool${tools.length > 1 ? "s" : ""}` : "no tools") : "",
    4: d.eval_set ? `${d.eval_set.cases.length} questions` : "",
    5: d.calibration ? `${pct(d.calibration.combined_accuracy)} accurate` : "",
    6: d.tournament ? `${d.tournament.winner} won` : "",
    7: d.scorecards?.[0] ? `${pct(d.scorecards[0].pass_rate)} passed` : "",
    8: iters.length ? `${iters.length} round${iters.length > 1 ? "s" : ""}, ${iters.at(-1).decision.split(" ")[0]}` : d.summary.kind === "agent" ? "no rounds" : "",
    9: d.summary.kind === "agent" ? "written" : "",
  };
}

function Table({ head, children, minWidth = 640 }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-sm" style={{ minWidth }}>
        <thead>
          <tr className="text-left text-[12.5px] text-muted bg-panel-2 border-b border-line">
            {head.map((h, i) => <th key={i} className="font-medium px-4 py-2.5 whitespace-nowrap">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}
const Td = ({ children, className = "" }) => <td className={`px-4 py-3 align-top ${className}`}>{children}</td>;

function MiniStat({ label, value, note }) {
  return (
    <div className="rounded-lg border border-line bg-panel-2/60 px-4 py-3 min-w-0">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-lg font-semibold tabular-nums mt-0.5">{value}</div>
      {note && <div className="text-[11.5px] text-subtle mt-0.5">{note}</div>}
    </div>
  );
}

function CategoryBars({ byCategory }) {
  return (
    <div className="grid gap-3">
      {Object.entries(byCategory || {}).map(([cat, c]) => (
        <div key={cat} className="grid grid-cols-[9rem_1fr_3.5rem] items-center gap-3 text-sm">
          <span className="text-muted">{CATEGORY[cat] || cat}</span>
          <span className="relative h-2 rounded-full bg-panel-2 border border-line overflow-hidden">
            <span className={`absolute inset-y-0 left-0 rounded-full ${c.pass_rate >= 0.75 ? "bg-pass" : c.pass_rate >= 0.4 ? "bg-warn" : "bg-fail"}`} style={{ width: `${Math.max(c.pass_rate * 100, 2)}%` }} />
          </span>
          <span className="tabular-nums text-right font-medium">{c.passed}/{c.n}</span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ stage panel */
function StagePanel({ n, d, goTab }) {
  const s = STAGES[n];
  const Icon = s.icon;
  const Head = ({ sub }) => (
    <div className="flex items-start gap-3.5 mb-6">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ember-bg text-white"><Icon size={18} /></span>
      <div>
        <p className="text-xs text-subtle tabular-nums">Stage {s.n}</p>
        <h2 className="text-lg font-semibold tracking-[-0.01em] leading-tight">{s.long}</h2>
        {sub && <p className="text-sm text-muted mt-1.5 max-w-[78ch] leading-relaxed">{sub}</p>}
      </div>
    </div>
  );

  let body = null;
  if (n === 0)
    body = (
      <>
        <Head sub="The brief and the documents the agent is built from." />
        {d.brief && <blockquote className="mb-6 rounded-lg border border-line bg-panel-2/60 px-4 py-3 text-sm leading-relaxed max-w-[90ch]">{d.brief}</blockquote>}
        <Table head={["Document", "Type", "Words", "Pages"]} minWidth={520}>
          {(d.inventory?.documents || []).map((doc) => (
            <tr key={doc.doc_id}>
              <Td className="font-medium break-all">{doc.doc_id}</Td>
              <Td className="uppercase text-xs text-muted">{doc.type}</Td>
              <Td className="tabular-nums">{doc.words?.toLocaleString()}</Td>
              <Td className="tabular-nums">{doc.pages ?? "–"}</Td>
            </tr>
          ))}
        </Table>
      </>
    );
  else if (n === 1)
    body = (
      <>
        <Head sub="Up to five clarifying questions. Each answer is labelled with where it came from." />
        <ol className="grid gap-3">
          {(d.transcript || []).map((qa, i) => (
            <li key={i} className="rounded-lg border border-line p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="font-medium text-sm leading-relaxed">{qa.question}</p>
                <Badge kind={qa.source === "default_assumption" ? "partial" : "pass"}>
                  {{ requester: "requester", requester_notes: "from notes", default_assumption: "assumption" }[qa.source] || qa.source}
                </Badge>
              </div>
              <p className="text-sm text-muted mt-2 leading-relaxed">{qa.answer}</p>
            </li>
          ))}
        </ol>
      </>
    );
  else if (n === 2) {
    const g = d.groundability || {};
    body = (
      <>
        <Head sub={g.summary} />
        <Table head={["Topic", "Verdict", "Evidence or reason"]}>
          {(g.topics || []).map((t) => (
            <tr key={t.topic}>
              <Td className="font-medium">{t.topic}</Td>
              <Td><Badge kind={t.verdict}>{t.verdict}{t.adjusted_by_guard ? ", code-adjusted" : ""}</Badge></Td>
              <Td className="text-muted max-w-[52ch]">{t.note && t.note !== "none" ? t.note : (t.evidence_chunk_ids || []).slice(0, 3).join(", ") || "none"}</Td>
            </tr>
          ))}
        </Table>
        {g.flagged_gaps?.length > 0 && (
          <p className="mt-4 text-sm"><span className="font-medium">Refused instead of guessed:</span> <span className="text-muted">{g.flagged_gaps.join("; ")}</span></p>
        )}
      </>
    );
  } else if (n === 3)
    body = (
      <>
        <Head sub="The model proposes tools; code checks each one against the documents before it is attached." />
        <Table head={["Tool", "Attached", "Why"]}>
          {(d.tools || []).map((t) => (
            <tr key={t.tool}>
              <Td className="font-medium font-mono text-[13px]">{t.tool}</Td>
              <Td><Badge kind={t.final ? "pass" : "neutral"}>{t.final ? "attached" : "not attached"}</Badge></Td>
              <Td className="text-muted">{t.why}</Td>
            </tr>
          ))}
        </Table>
        <p className="text-sm text-muted mt-5 max-w-[90ch] leading-relaxed"><span className="font-medium text-fg">Search settings:</span> {d.agent?.retrieval?.rationale}</p>
      </>
    );
  else if (n === 4) {
    const cases = d.eval_set?.cases || [];
    const by = {};
    cases.forEach((c) => (by[c.category] = (by[c.category] || 0) + 1));
    body = (
      <>
        <Head sub="Questions written from the documents. Code checks that every expected fact appears in its source passage; about 30% are held out and never shown to the optimizer." />
        <div className="flex flex-wrap gap-3 mb-6">
          <MiniStat label="Questions kept" value={cases.length} />
          <MiniStat label="Dev / holdout" value={`${cases.filter((c) => c.split === "dev").length} / ${cases.filter((c) => c.split === "holdout").length}`} />
          <MiniStat label="Rejected by checks" value={d.dropped?.n ?? 0} />
        </div>
        <div className="flex flex-wrap gap-2">
          {Object.entries(by).map(([k, v]) => <Badge key={k}>{CATEGORY[k] || k} <span className="tabular-nums text-fg">{v}</span></Badge>)}
        </div>
        <Button variant="secondary" className="mt-6" onClick={() => goTab("exam")}>See every question and result <ChevronRight size={15} /></Button>
      </>
    );
  } else if (n === 5) {
    const c = d.calibration || {};
    body = (
      <>
        <Head sub="Before marking the agent, the judge marks practice answers with known verdicts: a good answer, one padded with a made-up rule, and one with a wrong number." />
        <div className="flex flex-wrap gap-3 mb-6">
          <MiniStat label="AI judge alone" value={pct(c.llm_judge_accuracy)} />
          <MiniStat label="With code checks" value={pct(c.combined_accuracy)} />
          <MiniStat label="AI grounding vote" value={c.llm_grounding_vote_enabled ? "On" : "Off"} note="switched off below 60%" />
        </div>
        <Table head={["Case", "Practice answer", "AI judge", "With code checks"]} minWidth={560}>
          {(c.probes || []).map((p, i) => (
            <tr key={i}>
              <Td className="font-mono text-[13px]">{p.case}</Td>
              <Td>{{ good: "Good answer", padded: "Padded with a made-up rule", wrong_number: "Wrong number" }[p.probe] || p.probe}</Td>
              <Td><Badge kind={p.llm_correct ? "pass" : "fail"}>{p.llm_correct ? "right" : "wrong"}</Badge></Td>
              <Td><Badge kind={p.combined_correct ? "pass" : "fail"}>{p.combined_correct ? "right" : "wrong"}</Badge></Td>
            </tr>
          ))}
        </Table>
      </>
    );
  } else if (n === 6) {
    const t = d.tournament || {};
    body = (
      <>
        <Head sub={t.note || "Three prompt styles answer the same dev questions; the most passes wins."} />
        <div className="grid sm:grid-cols-3 gap-3">
          {(t.candidates || []).map((c) => (
            <div key={c.style} className={`rounded-xl border p-4 ${c.style === t.winner ? "border-ember/60 bg-ember-soft" : "border-line"}`}>
              <div className="flex items-center justify-between">
                <span className="font-semibold capitalize">{c.style}</span>
                {c.style === t.winner && <Badge kind="live">winner</Badge>}
              </div>
              <div className="text-2xl font-semibold tabular-nums mt-3">{c.passed}<span className="text-subtle text-base">/{c.n}</span></div>
              <div className="text-xs text-muted mt-1">fact recall {pct(c.fact_recall)}, {c.prompt_words} words</div>
            </div>
          ))}
        </div>
      </>
    );
  } else if (n === 7) {
    const sc = d.scorecards?.[0];
    const m = sc?.metrics || {};
    body = sc ? (
      <>
        <Head sub="The winning agent takes the whole exam. Code checks facts and numbers first; the AI judge is asked only what code cannot decide." />
        <div className="grid lg:grid-cols-[1fr_1fr] gap-8">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 content-start">
            <MiniStat label="Search found the passage" value={pct(m.retrieval_hit_rate)} />
            <MiniStat label="Facts recalled" value={pct(m.mean_fact_recall)} />
            <MiniStat label="Grounded answers" value={pct(m.grounded_rate)} />
            <MiniStat label="Refused when it should" value={pct(m.refusal_recall)} />
            <MiniStat label="Refused when it should not" value={pct(m.over_refusal_rate)} />
          </div>
          <div>
            <p className="text-sm font-medium mb-3">Passed by question type</p>
            <CategoryBars byCategory={sc.by_category} />
          </div>
        </div>
      </>
    ) : <Head sub="No baseline was recorded." />;
  } else if (n === 8) {
    const iters = d.iterations || [];
    body = (
      <>
        <Head sub="The critic labels why each dev question failed; the optimizer patches the most common causes and keeps a patch only if the dev score goes up." />
        {iters.length === 0 && <p className="text-sm text-muted">No improvement rounds were needed or allowed.</p>}
        <div className="grid gap-4">
          {iters.map((it) => (
            <div key={it.iteration} className="rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">Round {it.iteration}</span>
                <Badge kind={it.decision.startsWith("kept") ? "pass" : "fail"}>{it.decision}</Badge>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {Object.entries(it.failures_in || {}).map(([k, v]) => <Badge key={k}>{v} × {FAILURE[k] || k}</Badge>)}
              </div>
              <ul className="mt-4 grid gap-2.5">
                {(it.patches || []).map((p) => (
                  <li key={p.id} className="grid grid-cols-[2.25rem_1fr] gap-2 text-sm">
                    <span className="font-mono text-[12px] text-subtle pt-0.5">{p.id}</span>
                    <span><span className="font-medium">{p.target}</span> <span className="text-muted">{p.rationale}</span></span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </>
    );
  } else
    body = (
      <>
        <Head sub="Written by code from the saved results, not by a model, so it cannot overstate them." />
        <Button onClick={() => goTab("report")}>Read the report</Button>
      </>
    );
  return <Card key={n} className="p-5 sm:p-7 fade-in">{body}</Card>;
}

/* ------------------------------------------------------------- exam tab */
function ExamTab({ d }) {
  const [filter, setFilter] = useState("all");
  const [cat, setCat] = useState("all");
  const [open, setOpen] = useState(null);
  const results = d.results;
  const cases = Object.fromEntries((d.eval_set?.cases || []).map((c) => [c.id, c]));
  if (!results)
    return (
      <Card className="p-6 text-sm text-muted">
        This run built an exam ({(d.eval_set?.cases || []).length} questions) but no agent answered it. Use the search benchmark to measure retrieval on it.
      </Card>
    );
  const shown = results.filter((r) => (filter === "all" || (filter === "passed") === r.passed) && (cat === "all" || r.category === cat));
  const cats = [...new Set(results.map((r) => r.category))];
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Segmented
          label="Filter by result"
          value={filter}
          onChange={setFilter}
          options={[["all", "All", results.length], ["passed", "Passed", results.filter((r) => r.passed).length], ["failed", "Failed", results.filter((r) => !r.passed).length]]}
        />
        <select className={`${inputCls} !w-auto`} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Question type">
          <option value="all">Every question type</option>
          {cats.map((c) => <option key={c} value={c}>{CATEGORY[c] || c}</option>)}
        </select>
      </div>
      <Card className="divide-y divide-line overflow-hidden">
        {shown.map((r) => {
          const c = cases[r.case_id] || {};
          const isOpen = open === r.case_id;
          return (
            <div key={r.case_id}>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : r.case_id)}
                aria-expanded={isOpen}
                className="w-full grid grid-cols-[auto_1fr_auto] sm:grid-cols-[auto_1fr_10rem_auto] items-center gap-3 sm:gap-4 px-4 sm:px-5 py-3.5 text-left hover:bg-panel-2 transition-colors"
              >
                <Badge kind={r.passed ? "pass" : "fail"}>{r.passed ? "pass" : "fail"}</Badge>
                <span className="min-w-0">
                  <span className="block text-sm truncate">{r.question}</span>
                  <span className="block text-xs text-subtle mt-0.5">
                    <span className="font-mono">{r.case_id}</span>, {CATEGORY[r.category] || r.category}, {r.split}
                    {!r.passed && <span className="text-fail">, {FAILURE[r.failure_category] || r.failure_category}</span>}
                  </span>
                </span>
                <span className="hidden sm:block text-xs text-muted truncate">{r.refused ? "refused" : r.citations?.[0] || ""}</span>
                <ChevronDown size={16} className={`text-subtle transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>
              {isOpen && (
                <div className="grid md:grid-cols-2 gap-4 px-4 sm:px-5 pb-5 fade-in">
                  <div className="rounded-lg border border-line bg-panel-2/60 p-4 text-sm">
                    <p className="text-xs font-medium text-muted mb-2">Agent's answer</p>
                    {r.refused && <Badge kind="refused" className="mb-2">refused</Badge>}
                    <p className="leading-relaxed">{r.answer || <span className="text-subtle">(empty)</span>}</p>
                    {r.citations?.length > 0 && <p className="text-xs text-subtle mt-3">Cited {r.citations.join(", ")}</p>}
                  </div>
                  <div className="rounded-lg border border-line p-4 text-sm">
                    <p className="text-xs font-medium text-muted mb-2">{r.should_refuse ? "Expected" : "Expected facts"}</p>
                    {r.should_refuse ? <p>A refusal</p> : <ul className="list-disc pl-5 grid gap-1">{(c.key_facts || []).map((f) => <li key={f}>{f}</li>)}</ul>}
                    {c.expected_sources?.length > 0 && <p className="text-xs text-subtle mt-3">From {c.expected_sources.join(", ")}</p>}
                    {r.failure_reason && <p className="mt-3 text-muted"><span className="text-fg font-medium">Judge: </span>{r.failure_reason}</p>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {shown.length === 0 && <p className="px-5 py-6 text-sm text-muted">No questions match.</p>}
      </Card>
    </>
  );
}

/* --------------------------------------------------------- retrieval tab */
function RetrievalTab({ d, reload }) {
  const re = d.retrieval_eval;
  const [embed, setEmbed] = useState("bge-m3");
  const [rerank, setRerank] = useState("BAAI/bge-reranker-base");
  const [job, setJob] = useState(null);
  const [lines, setLines] = useState([]);
  const [error, setError] = useState(null);

  const run = async () => {
    setError(null);
    setLines([]);
    try {
      const j = await api.retrievalEval({ run: d.summary.name, embed_model: embed, rerank_model: rerank });
      setJob(j);
      followJob(j.id, {
        onUpdate: (u) => setLines((l) => [...l, ...u.lines]),
        onEnd: (end) => {
          setJob(end);
          if (end.status === "done") reload();
          else setError(end.error || "The benchmark stopped.");
        },
        onError: () => setError("Lost the connection to the server."),
      });
    } catch (e) {
      setError(e.message);
    }
  };
  const ok = (re?.variants || []).filter((v) => !v.error);
  const best = ok.reduce((b, v) => (!b || v.hit_at_k > b.hit_at_k ? v : b), null);

  return (
    <div className="grid gap-6">
      {re && (
        <Card className="p-5 sm:p-7">
          <h2 className="text-lg font-semibold tracking-[-0.01em]">Search methods on the same {re.n_cases} questions</h2>
          <p className="text-sm text-muted mt-1.5 max-w-[80ch] leading-relaxed">
            A hit means every expected document is retrieved and at least half the key facts appear in the {re.top_k} passages the agent reads.
            The marker shows hit@3, the stricter top-3 score. Here one question is {Math.round(100 / re.n_cases)} points.
          </p>
          <div className="mt-6 grid gap-4">
            {re.variants.map((v) => (
              <div key={v.variant} className="grid sm:grid-cols-[14rem_1fr_7rem] items-center gap-x-4 gap-y-1.5">
                <span className="text-sm font-medium flex items-center gap-2">
                  {v.variant}
                  {best && v.variant === best.variant && ok.length > 1 && <Badge kind="live">best</Badge>}
                </span>
                {v.error ? (
                  <span className="text-sm text-fail sm:col-span-2">{v.error}</span>
                ) : (
                  <>
                    <span className="relative h-3 rounded-full bg-panel-2 border border-line">
                      <span className="absolute inset-y-0 left-0 rounded-full bg-fg/80" style={{ width: `${v.hit_at_k * 100}%` }} />
                      <span className="absolute -top-1 -bottom-1 w-[3px] rounded-full ember-bg" style={{ left: `calc(${v.hit_at_3 * 100}% - 1.5px)` }} title={`hit@3 ${pct(v.hit_at_3)}`} />
                    </span>
                    <span className="text-sm tabular-nums sm:text-right"><span className="font-semibold">{pct(v.hit_at_k)}</span> <span className="text-subtle">({v.hits_at_k}/{v.n})</span></span>
                  </>
                )}
              </div>
            ))}
          </div>
          {ok.length > 1 && (
            <div className="mt-8">
              <p className="text-sm font-medium mb-3">Questions at least one method missed</p>
              <Table head={["Question", "Type", ...ok.map((v) => v.variant)]} minWidth={560}>
                {Object.entries(re.per_case).filter(([, row]) => ok.some((v) => !row[v.variant])).map(([cid, row]) => (
                  <tr key={cid}>
                    <Td className="font-mono text-[13px]">{cid}</Td>
                    <Td className="text-muted">{CATEGORY[row.category] || row.category}</Td>
                    {ok.map((v) => <Td key={v.variant}><Badge kind={row[v.variant] ? "pass" : "fail"}>{row[v.variant] ? "hit" : "miss"}</Badge></Td>)}
                  </tr>
                ))}
              </Table>
            </div>
          )}
        </Card>
      )}
      <Card className="p-5 sm:p-7">
        <h2 className="text-lg font-semibold tracking-[-0.01em]">{re ? "Measure again" : "Measure search on this exam"}</h2>
        <p className="text-sm text-muted mt-1.5 max-w-[80ch] leading-relaxed">
          Compares BM25, hybrid search and the reranker with no answering model, so it is free and repeatable. Needs{" "}
          <code className="font-mono text-[12.5px] bg-panel-2 border border-line px-1 rounded">ollama pull bge-m3</code> and, for the reranker,{" "}
          <code className="font-mono text-[12.5px] bg-panel-2 border border-line px-1 rounded">pip install -r requirements-rerank.txt</code>. Leave a field empty to skip that method.
        </p>
        <div className="grid sm:grid-cols-2 gap-4 mt-5 max-w-[720px]">
          <Field label="Embedding model"><input className={inputCls} value={embed} onChange={(e) => setEmbed(e.target.value)} /></Field>
          <Field label="Reranker"><input className={inputCls} value={rerank} onChange={(e) => setRerank(e.target.value)} /></Field>
        </div>
        <Button className="mt-5" onClick={run} disabled={job?.status === "running"}><ScanSearch size={16} />{job?.status === "running" ? "Measuring…" : "Measure search"}</Button>
        <ErrorNote error={error} />
        {lines.length > 0 && <pre className="mt-4 bg-code text-[#d7dde6] font-mono text-xs p-4 rounded-lg overflow-x-auto">{lines.join("\n")}</pre>}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------- agent tab */
function AgentTab({ d }) {
  const a = d.agent;
  const navigate = useNavigate();
  if (!a) return <Card className="p-6 text-sm text-muted">No agent was built in this run.</Card>;
  const p = a.prompt || {};
  const List = ({ title, items }) =>
    items?.length > 0 && (
      <div>
        <h3 className="text-sm font-semibold mb-2">{title}</h3>
        <ul className="grid gap-1.5 text-sm text-muted">
          {items.map((x, i) => <li key={i} className="flex gap-2"><span className="text-ember mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ember-bg" />{x}</li>)}
        </ul>
      </div>
    );
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_300px] gap-6">
      <Card className="p-5 sm:p-7 grid gap-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">{a.name} <span className="text-subtle font-normal">v{a.version}</span></h2>
            <p className="text-sm text-muted mt-1 max-w-[70ch]">{a.description}</p>
          </div>
          <Button onClick={() => navigate(`/chat?run=${encodeURIComponent(d.summary.name)}`)}><MessageSquareText size={16} /> Chat with this agent</Button>
        </div>
        <div>
          <h3 className="text-sm font-semibold mb-1.5">Role</h3>
          <p className="text-sm text-muted leading-relaxed">{p.role}</p>
        </div>
        <List title="How it answers" items={p.answering_rules} />
        <List title="When it refuses" items={p.refusal_rules} />
        <List title="Tone" items={p.tone_rules} />
        <List title="Tools" items={p.tool_rules} />
      </Card>
      <div className="grid gap-6 content-start">
        <Card className="p-5">
          <h3 className="text-sm font-semibold mb-2">Always refuses</h3>
          <div className="flex flex-wrap gap-1.5">{(a.must_refuse_topics || []).map((t) => <Badge key={t} kind="refused">{t}</Badge>)}</div>
          <h3 className="text-sm font-semibold mt-5 mb-1.5">Refusal message</h3>
          <p className="text-sm text-muted leading-relaxed">{a.refusal_message}</p>
        </Card>
        <Card className="p-5">
          <h3 className="text-sm font-semibold mb-3">Search and tools</h3>
          <dl className="grid grid-cols-[7.5rem_1fr] gap-y-2 text-sm">
            <dt className="text-muted">Method</dt><dd>{a.retrieval?.mode}{a.retrieval?.embed_model ? ` + ${a.retrieval.embed_model}` : ""}</dd>
            <dt className="text-muted">Reranker</dt><dd className="break-all">{a.retrieval?.rerank_model || "none"}</dd>
            <dt className="text-muted">Passages read</dt><dd>{a.retrieval?.top_k}</dd>
            <dt className="text-muted">Chunk size</dt><dd>{a.retrieval?.chunk_size} words</dd>
            <dt className="text-muted">Tools</dt><dd>{(a.tools || []).map((t) => t.name).join(", ") || "none"}</dd>
          </dl>
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ page */
export default function RunDetail() {
  const { name } = useParams();
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("pipeline");
  const [stage, setStage] = useState(null);

  const load = useCallback(() => api.run(name).then(setD).catch((e) => setError(e.message)), [name]);
  useEffect(() => {
    load();
  }, [load]);
  const status = useMemo(() => (d ? stageStatus(d) : {}), [d]);
  const summaries = useMemo(() => (d ? stageSummaries(d) : {}), [d]);
  useEffect(() => {
    if (d && stage === null) setStage(d.summary.kind === "exam" ? 4 : d.summary.kind === "agent" ? 7 : 0);
  }, [d, stage]);

  if (error) return <ErrorNote error={error} />;
  if (!d) return <Loading />;
  const s = d.summary;
  const m = d.scorecards?.[0]?.metrics || {};
  const tabs = [["pipeline", "Pipeline"], ["exam", "Exam results", d.results?.length], ["retrieval", "Search benchmark"], ...(s.kind === "agent" ? [["agent", "Agent"]] : []), ["report", "Report"]];

  return (
    <>
      <nav className="text-[13px] text-subtle mb-4 flex items-center gap-1.5" aria-label="Breadcrumb">
        <Link to="/runs" className="hover:text-fg">Runs</Link><ChevronRight size={13} aria-hidden="true" /><span className="text-muted">{s.name}</span>
      </nav>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-7">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.025em]">{s.agent_name}</h1>
            <Badge kind={s.kind === "agent" ? "pass" : s.kind === "exam" ? "neutral" : "fail"}>{s.kind === "agent" ? "shipped" : s.kind === "exam" ? "exam only" : "stopped early"}</Badge>
          </div>
          {s.scope && <p className="text-muted mt-1.5 max-w-[80ch] text-[15px] leading-relaxed">{s.scope}</p>}
          <p className="text-xs text-subtle mt-2">{s.model}{s.embed_model ? `, ${s.embed_model} embeddings` : ""}{s.finished ? `, finished ${new Date(s.finished).toLocaleString()}` : ""}</p>
        </div>
        {s.kind === "agent" && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setTab("report")}>Report</Button>
            <Button onClick={() => navigate(`/chat?run=${encodeURIComponent(s.name)}`)}><MessageSquareText size={16} /> Chat</Button>
          </div>
        )}
      </div>

      {s.kind === "agent" && (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 mb-8">
          <Stat label="Exam pass rate" icon={Target} value={pct(s.pass_rate)} sub={`95% range ${pct(s.ci95?.[0])} to ${pct(s.ci95?.[1])}, ${s.n_cases} questions`} visual={<span className="hidden sm:block"><Ring value={s.pass_rate} size={52} stroke={5} /></span>} />
          <Stat label="Dev / holdout" icon={Split} value={`${pct(s.dev_pass_rate)} / ${pct(s.holdout_pass_rate)}`} sub="the holdout is never used for fixes" />
          <Stat label="Grounded answers" icon={BadgeCheck} value={pct(m.grounded_rate)} sub="no unsupported claims or numbers" />
          <Stat label="Search hit rate" icon={Gauge} value={pct(m.retrieval_hit_rate)} sub="right passage among those read" />
        </div>
      )}
      {s.kind === "stopped" && (
        <div role="alert" className="mb-8"><ErrorNote error={`This run stopped early: ${s.stop_reason || "see the report for details."}`} /></div>
      )}
      {s.kind === "exam" && (
        <Card className="p-5 mb-8 flex flex-wrap items-center gap-6">
          <Ring value={1} size={52} stroke={5}><ScanSearch size={18} /></Ring>
          <div>
            <p className="font-semibold">{s.n_cases} verified questions</p>
            <p className="text-sm text-muted">Built with make-exam: stages 0 to 4 only, no agent was run. Measure search on it in the search benchmark tab.</p>
          </div>
        </Card>
      )}

      <div className="mb-6"><Segmented label="Run sections" value={tab} onChange={setTab} options={tabs} /></div>

      {tab === "pipeline" && (
        <div className="grid gap-6">
          <Card className="px-3 sm:px-5 pt-7 pb-4 overflow-hidden relative">
            <div className="grid-texture absolute inset-0 opacity-50 pointer-events-none" aria-hidden="true" />
            <div className="relative"><Pipeline status={status} summaries={summaries} selected={stage} onSelect={setStage} /></div>
            <p className="relative text-center text-xs text-subtle mt-3">Select a stage to see what happened there</p>
          </Card>
          {stage !== null && <StagePanel n={stage} d={d} goTab={setTab} />}
        </div>
      )}
      {tab === "exam" && <ExamTab d={d} />}
      {tab === "retrieval" && <RetrievalTab d={d} reload={load} />}
      {tab === "agent" && <AgentTab d={d} />}
      {tab === "report" && (
        <Card className="px-5 py-7 sm:px-10 sm:py-9">
          <article className="prose-report"><ReactMarkdown remarkPlugins={[remarkGfm]}>{d.report_md || "_No report was written._"}</ReactMarkdown></article>
        </Card>
      )}
    </>
  );
}
