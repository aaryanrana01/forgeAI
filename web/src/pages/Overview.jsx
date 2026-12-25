import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowUpRight, FlaskConical, Hammer, MessageSquareText, ScanSearch, ShieldCheck, Sparkles, Split } from "lucide-react";
import { api, pct } from "../api";
import { STAGES } from "../components/StageRail";
import { Badge, Button, Card, ErrorNote, RateBar, Ring, Skeleton } from "../components/ui";

const PHASES = [
  { title: "Understand", stages: [0, 1, 2], text: "Reads the brief and documents, asks up to five questions, and checks which requested topics the documents really cover." },
  { title: "Build", stages: [3], text: "Writes the agent: three prompt styles, search settings, and only the tools the documents justify." },
  { title: "Test", stages: [4, 5, 6, 7], text: "Generates an exam from the documents, verifies every answer key in code, calibrates the judge, and runs the agent." },
  { title: "Improve and report", stages: [8, 9], text: "Labels each failure, tries targeted fixes, keeps one only if the score improves, and writes the report." },
];

function LatestResult({ run, detail }) {
  const navigate = useNavigate();
  if (!run) return null;
  const m = detail?.scorecards?.[0]?.metrics || {};
  return (
    <Card className="p-5 sm:p-6 shadow-pop">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] text-muted">Latest agent</span>
        <Badge kind="pass">shipped</Badge>
      </div>
      <div className="mt-4 flex items-center gap-4">
        <Ring value={run.pass_rate} size={76} stroke={7}>{pct(run.pass_rate)}</Ring>
        <div className="min-w-0">
          <div className="font-semibold text-lg leading-tight truncate">{run.agent_name}</div>
          <div className="text-[13px] text-muted mt-1">
            passed {pct(run.pass_rate)} of {run.n_cases} exam questions
          </div>
          <div className="text-xs text-subtle mt-0.5">95% range {pct(run.ci95?.[0])} to {pct(run.ci95?.[1])}</div>
        </div>
      </div>
      <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4 text-center">
        {[
          ["Grounded", m.grounded_rate],
          ["Search hit", m.retrieval_hit_rate],
          ["Holdout", run.holdout_pass_rate],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-subtle">{k}</dt>
            <dd className="font-semibold tabular-nums mt-0.5">{pct(v)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => navigate(`/runs/${encodeURIComponent(run.name)}`)}>Open run</Button>
        <Button variant="secondary" onClick={() => navigate(`/chat?run=${encodeURIComponent(run.name)}`)}>Chat with it</Button>
      </div>
    </Card>
  );
}

export default function Overview() {
  const navigate = useNavigate();
  const [runs, setRuns] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.runs().then((rs) => {
      setRuns(rs);
      const latest = rs.find((r) => r.kind === "agent");
      if (latest) api.run(latest.name).then(setDetail).catch(() => {});
    }).catch((e) => setError(e.message));
  }, []);

  const latest = runs?.find((r) => r.kind === "agent");
  const cal = detail?.calibration;
  const gaps = (detail?.groundability?.topics || []).filter((t) => t.verdict === "unsupported").map((t) => t.topic);

  return (
    <>
      {/* ---------------------------------------------------------- hero */}
      <section className="forge-glow -mx-5 sm:-mx-8 px-5 sm:px-8 -mt-8 sm:-mt-10 pt-12 sm:pt-16 pb-12 border-b border-line">
        <div className="grid lg:grid-cols-[minmax(0,1fr)_380px] gap-10 items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1 text-xs text-muted shadow-card">
              <Sparkles size={13} className="text-ember" aria-hidden="true" />
              The agent that builds agents
            </span>
            <h1 className="mt-5 text-[2.4rem] sm:text-[3.1rem] leading-[1.05] font-semibold tracking-[-0.04em] max-w-[16ch]">
              From a brief and a folder of documents to a <span className="ember-text">tested agent</span>.
            </h1>
            <p className="mt-5 text-[17px] text-muted max-w-[58ch] leading-relaxed">
              ForgeAI interviews the requester, checks what the documents can support, builds a document-answering agent,
              writes its own verified exam, fixes what fails, and reports the result with its uncertainty.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button size="lg" onClick={() => navigate("/build")}><Hammer size={17} /> Build an agent</Button>
              <Button size="lg" variant="secondary" onClick={() => navigate(latest ? `/chat?run=${encodeURIComponent(latest.name)}` : "/chat")}>
                <MessageSquareText size={17} /> Chat with an agent
              </Button>
            </div>
          </div>
          <div>
            {!runs && !error && <Skeleton className="h-[300px]" />}
            {latest && <LatestResult run={latest} detail={detail} />}
            {runs && !latest && (
              <Card className="p-6 text-sm text-muted">No agent has been built on this machine yet. Start with one of the demos.</Card>
            )}
          </div>
        </div>
      </section>

      <ErrorNote error={error} />

      {/* ------------------------------------------------- how a run works */}
      <section className="pt-14">
        <h2 className="text-xl font-semibold tracking-[-0.02em]">How a run works</h2>
        <p className="text-muted mt-1 max-w-[70ch]">Ten stages in four phases. Every model output that matters is checked by code before it is trusted.</p>
        <div className="mt-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {PHASES.map((ph) => (
            <Card key={ph.title} className="p-5">
              <div className="flex -space-x-1.5">
                {ph.stages.map((n) => {
                  const Icon = STAGES[n].icon;
                  return (
                    <span key={n} title={`${n}. ${STAGES[n].long}`} className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-panel-2 text-fg ring-2 ring-panel">
                      <Icon size={16} />
                    </span>
                  );
                })}
              </div>
              <h3 className="mt-4 font-semibold">{ph.title}</h3>
              <p className="text-xs text-subtle mt-0.5 tabular-nums">Stages {ph.stages[0]}{ph.stages.length > 1 ? `–${ph.stages.at(-1)}` : ""}</p>
              <p className="text-sm text-muted mt-2.5 leading-relaxed">{ph.text}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* ----------------------------------------------- why trust it */}
      <section className="pt-14">
        <h2 className="text-xl font-semibold tracking-[-0.02em]">Why the numbers can be trusted</h2>
        <div className="mt-6 grid md:grid-cols-3 gap-4">
          <Card className="p-5">
            <FlaskConical size={18} className="text-ember" aria-hidden="true" />
            <h3 className="mt-3 font-semibold">The judge is tested first</h3>
            <p className="text-sm text-muted mt-1.5 leading-relaxed">
              Before marking the agent, the judge marks practice answers with known verdicts.
              {cal ? ` In the latest run: ${pct(cal.llm_judge_accuracy)} for the AI alone, ${pct(cal.combined_accuracy)} with the code checks.` : ""}
            </p>
          </Card>
          <Card className="p-5">
            <Split size={18} className="text-ember" aria-hidden="true" />
            <h3 className="mt-3 font-semibold">A holdout no fix ever sees</h3>
            <p className="text-sm text-muted mt-1.5 leading-relaxed">
              About 30% of the exam is kept aside. Fixes are judged only on the rest, so the holdout score shows whether a gain is real.
              {latest ? ` Latest holdout: ${pct(latest.holdout_pass_rate)}.` : ""}
            </p>
          </Card>
          <Card className="p-5">
            <ShieldCheck size={18} className="text-ember" aria-hidden="true" />
            <h3 className="mt-3 font-semibold">It refuses instead of guessing</h3>
            <p className="text-sm text-muted mt-1.5 leading-relaxed">
              Topics the documents do not cover are found before the agent is built, and the agent refuses them.
              {gaps.length ? ` In the latest run, ${gaps.length} requested topic${gaps.length > 1 ? "s were" : " was"} marked unsupported: ${gaps.slice(0, 2).join(", ")}.` : ""}
            </p>
          </Card>
        </div>
      </section>

      {/* ------------------------------------------------- recent runs */}
      <section className="pt-14">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold tracking-[-0.02em]">Recent runs</h2>
            <p className="text-muted mt-1">Every run saves all its artifacts, so any result can be checked.</p>
          </div>
          <Link to="/runs" className="text-sm text-muted hover:text-fg inline-flex items-center gap-1 whitespace-nowrap shrink-0">All runs <ArrowUpRight size={14} /></Link>
        </div>
        <Card className="mt-5 divide-y divide-line overflow-hidden">
          {!runs && <div className="p-5"><Skeleton className="h-10" /></div>}
          {runs?.slice(0, 4).map((r) => (
            <Link key={r.name} to={`/runs/${encodeURIComponent(r.name)}`} className="flex items-center gap-4 px-5 py-4 hover:bg-panel-2 transition-colors">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-panel-2 text-muted">
                {r.kind === "exam" ? <ScanSearch size={16} /> : <Sparkles size={16} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium truncate">{r.agent_name}</span>
                <span className="block text-xs text-subtle truncate">{r.name}, {r.n_cases} questions, {r.model}</span>
              </span>
              <span className="hidden sm:block">{r.kind === "agent" ? <RateBar rate={r.pass_rate} ci={r.ci95} /> : <Badge>{r.kind === "exam" ? "exam only" : "stopped"}</Badge>}</span>
              <ArrowUpRight size={16} className="text-subtle shrink-0" aria-hidden="true" />
            </Link>
          ))}
          {runs?.length === 0 && <div className="p-6 text-sm text-muted">No runs yet.</div>}
        </Card>
      </section>
    </>
  );
}
