import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, ChevronDown, FileText, FolderOpen, Hammer, MessageSquareText, ScanSearch, Terminal, Upload, XCircle } from "lucide-react";
import { api, followJob, pct } from "../api";
import { STAGES, stageNumber, Timeline } from "../components/StageRail";
import { Badge, Button, Card, ErrorNote, Field, inputCls, PageHeader, Ring } from "../components/ui";

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
const pretty = (name) => name.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function timelineFrom(stages, status, examOnly) {
  const reached = stages.map(stageNumber).filter((n) => n !== null);
  const last = reached.length ? Math.max(...reached) : -1;
  const out = {};
  STAGES.forEach((s) => {
    if (examOnly && ![0, 1, 2, 4].includes(s.n)) out[s.n] = "skipped";
    else if (s.n < last) out[s.n] = "done";
    else if (s.n === last) out[s.n] = status === "running" ? "live" : status === "done" ? "done" : "stopped";
    else out[s.n] = "todo";
  });
  return out;
}

function Step({ n, title, sub, children }) {
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-start gap-3 mb-5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-fg text-bg text-[13px] font-semibold tabular-nums">{n}</span>
        <div>
          <h2 className="font-semibold leading-7">{title}</h2>
          {sub && <p className="text-sm text-muted">{sub}</p>}
        </div>
      </div>
      <div className="grid gap-4">{children}</div>
    </Card>
  );
}

function Choice({ checked, onClick, title, sub, icon: Icon }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors ${
        checked ? "border-ember bg-ember-soft ring-2 ring-ember/15" : "border-line hover:border-line-strong bg-panel"
      }`}
    >
      {Icon && <Icon size={17} className={`mt-0.5 shrink-0 ${checked ? "text-ember" : "text-muted"}`} aria-hidden="true" />}
      <span>
        <span className="block text-sm font-medium">{title}</span>
        {sub && <span className="block text-xs text-muted mt-0.5">{sub}</span>}
      </span>
    </button>
  );
}

export default function Build() {
  const navigate = useNavigate();
  const [demos, setDemos] = useState([]);
  const [source, setSource] = useState("demo");
  const [demo, setDemo] = useState("");
  const [upload, setUpload] = useState(null);
  const [brief, setBrief] = useState("");
  const [mode, setMode] = useState("notes");
  const [notes, setNotes] = useState("");
  const [questions, setQuestions] = useState(null);
  const [answers, setAnswers] = useState({});
  const [examOnly, setExamOnly] = useState(false);
  const [nQuestions, setNQuestions] = useState(120);
  const [cand, setCand] = useState(3);
  const [iters, setIters] = useState(3);
  const [minutes, setMinutes] = useState(240);
  const [runName, setRunName] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState(null);
  const [job, setJob] = useState(null);
  const [lines, setLines] = useState([]);
  const [stages, setStages] = useState([]);
  const [showLog, setShowLog] = useState(false);
  const logRef = useRef(null);
  const stop = useRef(null);

  const watch = (j) => {
    setJob(j);
    setLines(j.lines || []);
    setStages(j.stages || []);
    stop.current?.();
    stop.current = followJob(j.id, {
      onUpdate: (u) => {
        setLines((l) => [...l, ...u.lines].slice(-600));
        setStages(u.stages);
      },
      onEnd: (end) => {
        setJob(end);
        setStages(end.stages);
      },
      onError: () => setError("Lost the connection to the server. The build may still be running; reload this page to reattach."),
    });
  };

  useEffect(() => {
    api.demos().then((ds) => {
      setDemos(ds);
      if (ds[0]) pickDemo(ds[0], ds);
    }).catch((e) => setError(e.message));
    api.jobs().then((js) => { // reattach to a build that is still running
      const running = js.find((j) => j.status === "running" && j.kind !== "retrieval");
      if (running) api.job(running.id).then(watch);
    }).catch(() => {});
    return () => stop.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [lines, showLog]);

  function pickDemo(dm, list = demos) {
    const d = typeof dm === "string" ? list.find((x) => x.name === dm) : dm;
    if (!d) return;
    setDemo(d.name);
    setBrief(d.brief);
    setNotes(d.notes);
    setQuestions(null);
    setRunName(`web_${d.name}_${stamp()}`);
  }

  const current = demos.find((d) => d.name === demo);
  const docsReady = source === "demo" ? current?.docs?.length > 0 : !!upload;
  const running = job?.status === "running";

  async function onUpload(e) {
    setError(null);
    if (!e.target.files?.length) return;
    try {
      setBusy("upload");
      const u = await api.upload(e.target.files);
      setUpload(u);
      if (!runName || runName.startsWith("web_")) setRunName(`web_custom_${stamp()}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function askQuestions() {
    setError(null);
    try {
      setBusy("questions");
      const r = await api.questions({ brief, demo: source === "demo" ? demo : null, upload_id: source === "upload" ? upload?.upload_id : null });
      setQuestions(r.questions);
      setAnswers({});
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function start() {
    setError(null);
    try {
      const body = {
        brief, run_name: runName, intake_mode: mode, notes: mode === "notes" ? notes : "",
        demo: source === "demo" ? demo : null, upload_id: source === "upload" ? upload?.upload_id : null,
        answers: mode === "answers" ? (questions || []).map((q, i) => ({ question: q.question, answer: answers[i] || "", default_assumption: q.default_assumption })) : [],
        n_candidates: cand, max_iterations: iters, max_minutes: minutes,
        exam_only: examOnly, n_questions: examOnly ? nQuestions : null,
      };
      watch(await api.build(body));
    } catch (err) {
      setError(err.message);
    }
  }

  const tl = useMemo(() => timelineFrom(stages, job?.status, job?.kind === "exam"), [stages, job]);
  const doneCount = Object.values(tl).filter((v) => v === "done").length;
  const totalCount = Object.values(tl).filter((v) => v !== "skipped").length || 10;
  const res = job?.result;
  const canStart = !running && docsReady && brief.length >= 10 && runName && !(mode === "answers" && !questions);

  return (
    <>
      <PageHeader
        title="Build an agent"
        sub="Give ForgeAI a brief and documents. It asks a few questions, checks what the documents cover, builds the agent, writes its own exam, and reports how the agent did."
      />

      <div className="grid lg:grid-cols-[minmax(0,1fr)_400px] gap-6 items-start">
        {/* ------------------------------------------------------------ form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            start();
          }}
          aria-label="Build settings"
          className="grid gap-5"
        >
          <fieldset disabled={running} className="grid gap-5 disabled:opacity-60 min-w-0">
            <Step n={1} title="Brief and documents" sub="What the agent is for, and the documents it may answer from.">
              <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Documents">
                <Choice checked={source === "demo"} onClick={() => setSource("demo")} icon={FolderOpen} title="Use a demo" sub="HR policy, ship spares or maritime safety" />
                <Choice checked={source === "upload"} onClick={() => setSource("upload")} icon={Upload} title="Upload my own" sub="PDF, DOCX, TXT, MD, CSV or JSON" />
              </div>
              {source === "demo" ? (
                <Field
                  label="Demo"
                  hint={current ? (current.docs.length ? `${current.docs.length} documents ready` : "No documents yet. Download them first (see the demo's SOURCES.md).") : ""}
                >
                  <select className={inputCls} value={demo} onChange={(e) => pickDemo(e.target.value)}>
                    {demos.map((d) => <option key={d.name} value={d.name}>{pretty(d.name)}</option>)}
                  </select>
                </Field>
              ) : (
                <label className="flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-line-strong bg-panel-2/50 px-4 py-8 text-center cursor-pointer hover:border-ember transition-colors">
                  <Upload size={20} className="text-muted" aria-hidden="true" />
                  <span className="text-sm font-medium">{busy === "upload" ? "Uploading…" : upload ? `${upload.files.length} files uploaded` : "Choose documents"}</span>
                  <span className="text-xs text-subtle max-w-[48ch]">{upload ? upload.files.join(", ") : "Select several files at once"}</span>
                  <input type="file" multiple accept=".pdf,.docx,.txt,.md,.csv,.json" onChange={onUpload} className="sr-only" />
                </label>
              )}
              {source === "demo" && current?.docs?.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-[5.5rem] overflow-y-auto">
                  {current.docs.slice(0, 30).map((d) => (
                    <span key={d} className="inline-flex items-center gap-1 rounded-md border border-line bg-panel-2 px-2 py-0.5 text-xs text-muted">
                      <FileText size={11} aria-hidden="true" />{d}
                    </span>
                  ))}
                </div>
              )}
              <Field label="Brief" hint="One paragraph: who the agent is for and what it should answer.">
                <textarea className={`${inputCls} min-h-[7.5rem] leading-relaxed`} value={brief} onChange={(e) => setBrief(e.target.value)} />
              </Field>
            </Step>

            <Step n={2} title="Clarifying questions" sub="ForgeAI asks up to five questions before it builds anything.">
              <div className="grid sm:grid-cols-3 gap-3" role="radiogroup" aria-label="How to answer the clarifying questions">
                <Choice checked={mode === "notes"} onClick={() => setMode("notes")} title="Requester's notes" sub="Answered from a notes file" />
                <Choice checked={mode === "answers"} onClick={() => setMode("answers")} title="I'll answer" sub="Type the answers here" />
                <Choice checked={mode === "unattended"} onClick={() => setMode("unattended")} title="Assume defaults" sub="Each assumption is reported" />
              </div>
              {mode === "notes" && (
                <Field label="Requester notes" hint="One note per bullet. ForgeAI matches each question to the best note.">
                  <textarea className={`${inputCls} min-h-[9rem] font-mono text-[12.5px] leading-relaxed`} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </Field>
              )}
              {mode === "answers" && (
                <div>
                  <Button type="button" variant="secondary" onClick={askQuestions} disabled={!docsReady || busy === "questions" || brief.length < 10}>
                    <MessageSquareText size={15} />{busy === "questions" ? "Reading the documents…" : questions ? "Ask again" : "Ask me the questions"}
                  </Button>
                  {questions && (
                    <ol className="mt-5 grid gap-4">
                      {questions.map((q, i) => (
                        <li key={i}>
                          <Field label={`${i + 1}. ${q.question}`} hint={q.why_it_matters}>
                            <input
                              className={inputCls}
                              placeholder={`Leave empty to assume: ${q.default_assumption}`}
                              value={answers[i] || ""}
                              onChange={(e) => setAnswers({ ...answers, [i]: e.target.value })}
                            />
                          </Field>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
              {mode === "unattended" && <p className="text-sm text-muted">Every question is answered with its default assumption, and the report lists each one.</p>}
            </Step>

            <Step n={3} title="Run settings">
              <div className="grid sm:grid-cols-2 gap-3" role="radiogroup" aria-label="What to build">
                <Choice checked={!examOnly} onClick={() => setExamOnly(false)} icon={Hammer} title="Full agent" sub="All ten stages" />
                <Choice checked={examOnly} onClick={() => setExamOnly(true)} icon={ScanSearch} title="Exam only" sub="Stages 0 to 4, for benchmarking search" />
              </div>
              {examOnly ? (
                <Field label="Questions to aim for" hint="Bigger exams make search results more reliable but take more model calls.">
                  <input type="number" min={10} max={400} className={`${inputCls} sm:max-w-[12rem]`} value={nQuestions} onChange={(e) => setNQuestions(Number(e.target.value))} />
                </Field>
              ) : (
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Prompt styles"><input type="number" min={1} max={3} className={inputCls} value={cand} onChange={(e) => setCand(Number(e.target.value))} /></Field>
                  <Field label="Fix rounds"><input type="number" min={0} max={3} className={inputCls} value={iters} onChange={(e) => setIters(Number(e.target.value))} /></Field>
                  <Field label="Time limit (min)"><input type="number" min={1} max={480} className={inputCls} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></Field>
                </div>
              )}
              <Field label="Run name" hint="The folder in runs/ where every artifact is saved.">
                <input className={`${inputCls} font-mono text-[13px]`} value={runName} onChange={(e) => setRunName(e.target.value)} />
              </Field>
            </Step>
          </fieldset>
          <ErrorNote error={error} />
          <div className="flex items-center gap-3">
            <Button type="submit" size="lg" disabled={!canStart}>
              <Hammer size={17} />{running ? "Building…" : examOnly ? "Build the exam" : "Build the agent"}
            </Button>
            {!docsReady && <span className="text-sm text-subtle">Add documents to start.</span>}
          </div>
        </form>

        {/* ------------------------------------------------------------ live */}
        <div className="lg:sticky lg:top-6 grid gap-4" aria-live="polite">
          <Card className="p-5">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="font-semibold">{job ? job.label : "Factory line"}</h2>
                <p className="text-xs text-subtle mt-0.5">
                  {!job
                    ? "Stages light up here as the build runs."
                    : `${job.status === "running" ? "Running" : job.status === "done" ? "Finished" : job.status === "stopped" ? "Stopped" : "Failed"}, ${Math.round(job.elapsed_s)}s`}
                </p>
              </div>
              {job && <Ring value={doneCount / totalCount} size={44} stroke={4}><span className="text-[11px]">{doneCount}/{totalCount}</span></Ring>}
            </div>
            <Timeline status={job ? tl : {}} examOnly={job?.kind === "exam" || (!job && examOnly)} />
          </Card>

          {job && job.status !== "running" && (
            <Card className={`p-5 fade-in border-l-4 ${job.status === "done" ? "!border-l-pass" : "!border-l-fail"}`}>
              {job.status === "done" && job.kind === "build" && res && (
                <div className="flex items-center gap-4">
                  <Ring value={res.pass_rate} size={60} stroke={6}>{pct(res.pass_rate)}</Ring>
                  <div>
                    <p className="font-semibold flex items-center gap-1.5"><CheckCircle2 size={16} className="text-pass" /> Agent shipped</p>
                    <p className="text-sm text-muted mt-0.5">passed {pct(res.pass_rate)} of its exam{res.holdout_pass_rate != null ? `, holdout ${pct(res.holdout_pass_rate)}` : ""}</p>
                  </div>
                </div>
              )}
              {job.status === "done" && job.kind === "exam" && res && (
                <p className="font-semibold flex items-center gap-1.5"><CheckCircle2 size={16} className="text-pass" /> Exam ready: {res.n_cases} questions, {res.n_document_questions} need a passage</p>
              )}
              {job.status !== "done" && <p className="font-semibold text-fail flex items-start gap-1.5"><XCircle size={16} className="mt-0.5 shrink-0" />{res?.reason || job.error || "The run stopped."}</p>}
              {job.run_name && (
                <div className="flex flex-wrap gap-2 mt-4">
                  <Button size="sm" onClick={() => navigate(`/runs/${encodeURIComponent(job.run_name)}`)}>Open the run</Button>
                  {job.status === "done" && job.kind === "build" && (
                    <Button size="sm" variant="secondary" onClick={() => navigate(`/chat?run=${encodeURIComponent(job.run_name)}`)}>Chat with it</Button>
                  )}
                </div>
              )}
            </Card>
          )}

          {job && (
            <Card className="overflow-hidden">
              <button
                type="button"
                onClick={() => setShowLog((x) => !x)}
                aria-expanded={showLog}
                className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium hover:bg-panel-2"
              >
                <span className="flex items-center gap-2"><Terminal size={15} className="text-muted" /> Build log <Badge>{lines.length} lines</Badge></span>
                <ChevronDown size={16} className={`text-subtle transition-transform ${showLog ? "rotate-180" : ""}`} />
              </button>
              {showLog && (
                <pre ref={logRef} className="bg-code text-[#d7dde6] font-mono text-[11.5px] leading-relaxed p-4 h-[22rem] overflow-auto whitespace-pre-wrap" aria-label="Build log">
                  {lines.join("\n") || "starting…"}
                </pre>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
