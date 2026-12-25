import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, Hammer, ListChecks, Search } from "lucide-react";
import { api, pct } from "../api";
import { Badge, Button, Card, Empty, ErrorNote, inputCls, Loading, PageHeader, RateBar, Segmented } from "../components/ui";

const when = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "–");
const KIND = { agent: ["pass", "Agent"], exam: ["neutral", "Exam only"], stopped: ["fail", "Stopped"] };

export default function Runs() {
  const navigate = useNavigate();
  const [runs, setRuns] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  useEffect(() => {
    api.runs().then(setRuns).catch((e) => setError(e.message));
  }, []);

  const shown = useMemo(
    () => (runs || []).filter((r) => (kind === "all" || r.kind === kind) && `${r.agent_name} ${r.name}`.toLowerCase().includes(q.toLowerCase())),
    [runs, q, kind],
  );
  const count = (k) => (runs || []).filter((r) => r.kind === k).length;

  return (
    <>
      <PageHeader
        title="Runs"
        sub="Every factory run on this machine. The bar is the share of exam questions passed; the ember line is the 95% range for that score."
        actions={<Button onClick={() => navigate("/build")}><Hammer size={16} /> Build an agent</Button>}
      />
      <ErrorNote error={error} />
      {!runs && !error && <Loading />}
      {runs && runs.length === 0 && (
        <Empty icon={ListChecks} title="No runs yet" action={<Button onClick={() => navigate("/build")}>Build your first agent</Button>}>
          Build an agent from one of the demo briefs and it will appear here.
        </Empty>
      )}
      {runs && runs.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <div className="relative w-full sm:w-72">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" aria-hidden="true" />
              <input className={`${inputCls} pl-9`} placeholder="Search runs" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search runs" />
            </div>
            <Segmented
              label="Run type"
              value={kind}
              onChange={setKind}
              options={[["all", "All", runs.length], ["agent", "Agents", count("agent")], ["exam", "Exams", count("exam")], ["stopped", "Stopped", count("stopped")]]}
            />
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[820px]">
                <thead>
                  <tr className="text-left text-[12.5px] text-muted bg-panel-2 border-b border-line whitespace-nowrap">
                    <th className="font-medium px-5 py-2.5">Agent</th>
                    <th className="font-medium px-4 py-2.5">Pass rate</th>
                    <th className="font-medium px-4 py-2.5">Dev / holdout</th>
                    <th className="font-medium px-4 py-2.5 text-right">Questions</th>
                    <th className="font-medium px-4 py-2.5">Model</th>
                    <th className="font-medium px-4 py-2.5">Finished</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shown.map((r) => (
                    <tr
                      key={r.name}
                      tabIndex={0}
                      onClick={() => navigate(`/runs/${encodeURIComponent(r.name)}`)}
                      onKeyDown={(e) => e.key === "Enter" && navigate(`/runs/${encodeURIComponent(r.name)}`)}
                      className="cursor-pointer hover:bg-panel-2 transition-colors focus-visible:bg-panel-2"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-medium">{r.agent_name}</div>
                        <div className="flex items-center gap-2 mt-1 text-xs text-subtle">
                          <span>{r.name}</span>
                          <Badge kind={KIND[r.kind][0]}>{KIND[r.kind][1]}</Badge>
                          {r.has_retrieval_eval && <Badge>search benchmarked</Badge>}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">{r.kind === "agent" ? <RateBar rate={r.pass_rate} ci={r.ci95} /> : <span className="text-subtle">–</span>}</td>
                      <td className="px-4 py-3.5 tabular-nums text-muted">{r.kind === "agent" ? `${pct(r.dev_pass_rate)} / ${pct(r.holdout_pass_rate)}` : "–"}</td>
                      <td className="px-4 py-3.5 text-right tabular-nums">{r.n_cases || "–"}</td>
                      <td className="px-4 py-3.5 text-muted"><span className="block max-w-[13rem] truncate" title={r.model}>{r.model || "–"}</span></td>
                      <td className="px-4 py-3.5 text-muted whitespace-nowrap">{when(r.finished || r.started)}</td>
                      <td className="pr-4"><ChevronRight size={16} className="text-subtle" aria-hidden="true" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {shown.length === 0 && <p className="px-5 py-6 text-sm text-muted">No runs match.</p>}
          </Card>
        </>
      )}
    </>
  );
}
