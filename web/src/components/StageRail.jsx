import { Bot, Check, ClipboardList, FileStack, FileText, Gauge, Loader2, MessagesSquare, Scale, ShieldCheck, Trophy, Wrench, X } from "lucide-react";

/* The factory line, stages 0-9. Two views of the same data:
   <Pipeline>  horizontal, clickable, on the run page
   <Timeline>  vertical and live, on the build page */

export const STAGES = [
  { n: 0, short: "Inputs", long: "Inputs", icon: FileStack, what: "Reads the brief and documents" },
  { n: 1, short: "Intake", long: "Intake interview", icon: MessagesSquare, what: "Asks up to five clarifying questions" },
  { n: 2, short: "Guard", long: "Groundability guard", icon: ShieldCheck, what: "Checks what the documents really cover" },
  { n: 3, short: "Generator", long: "Agent generator", icon: Bot, what: "Builds prompts, search settings and tools" },
  { n: 4, short: "Exam", long: "Eval generator", icon: ClipboardList, what: "Writes a verified exam from the documents" },
  { n: 5, short: "Judge", long: "Judge calibration", icon: Scale, what: "Tests the judge on known answers" },
  { n: 6, short: "Tournament", long: "Prompt tournament", icon: Trophy, what: "Picks the best of three prompts" },
  { n: 7, short: "Baseline", long: "Baseline evaluation", icon: Gauge, what: "The agent takes the full exam" },
  { n: 8, short: "Optimizer", long: "Critic-optimizer loop", icon: Wrench, what: "Fixes failures, keeps only real gains" },
  { n: 9, short: "Report", long: "Report", icon: FileText, what: "Writes the honest report" },
];

export const stageNumber = (title) => {
  const m = /^(\d+)\./.exec(title || "");
  return m ? Number(m[1]) : null;
};

const node = {
  done: "bg-fg text-bg border-fg",
  live: "ember-bg text-white border-transparent pulse-ring",
  todo: "bg-panel text-subtle border-line",
  skipped: "bg-panel-2 text-subtle/70 border-dashed border-line-strong",
  stopped: "bg-fail text-white border-fail",
};

export function Pipeline({ status = {}, summaries = {}, selected, onSelect }) {
  return (
    <ol className="grid grid-cols-5 lg:grid-cols-10 gap-y-7" aria-label="Factory stages">
      {STAGES.map((s, i) => {
        const st = status[s.n] || "todo";
        const nextSt = STAGES[i + 1] ? status[STAGES[i + 1].n] || "todo" : null;
        const lit = st === "done" && ["done", "live", "stopped"].includes(nextSt);
        const clickable = onSelect && st !== "todo" && st !== "skipped";
        const isSel = selected === s.n;
        const Icon = s.icon;
        const Tag = clickable ? "button" : "div";
        return (
          <li key={s.n} className="relative flex flex-col items-center text-center px-1">
            {nextSt && (
              <span
                aria-hidden="true"
                className={`absolute top-[19px] left-[calc(50%+22px)] right-[calc(-50%+22px)] h-[2px] rounded-full ${
                  lit ? "bg-fg/70" : nextSt === "live" ? "flow-line" : "bg-line"
                } ${i % 5 === 4 ? "hidden lg:block" : ""}`}
              />
            )}
            <Tag
              {...(clickable ? { type: "button", onClick: () => onSelect(s.n), "aria-pressed": isSel } : {})}
              title={`${s.n}. ${s.long}: ${s.what}`}
              className={`group flex flex-col items-center rounded-xl px-1.5 pt-0.5 pb-1.5 ${clickable ? "cursor-pointer" : "cursor-default"}`}
            >
              <span
                className={`relative flex h-10 w-10 items-center justify-center rounded-xl border-2 transition-all ${node[st]} ${
                  isSel ? "ring-4 ring-ember/25 scale-[1.06]" : clickable ? "group-hover:-translate-y-0.5 group-hover:shadow-pop" : ""
                }`}
              >
                {st === "stopped" ? <X size={18} /> : <Icon size={18} strokeWidth={2} />}
                <span className="absolute -top-2 -right-2 h-[18px] min-w-[18px] px-1 rounded-full bg-panel border border-line text-[10px] font-semibold leading-[16px] text-muted tabular-nums">
                  {s.n}
                </span>
              </span>
              <span className={`mt-2.5 text-[11.5px] sm:text-[13px] leading-tight tracking-tight sm:tracking-normal ${isSel ? "font-semibold text-fg" : "font-medium text-fg/90"}`}>{s.short}</span>
              <span className="hidden sm:block mt-1 text-[11.5px] leading-snug text-subtle max-w-[8.5rem] min-h-[2.4em]">
                {st === "skipped" ? "not run" : summaries[s.n] || ""}
              </span>
            </Tag>
          </li>
        );
      })}
    </ol>
  );
}

export function Timeline({ status = {}, examOnly = false }) {
  return (
    <ol className="relative" aria-label="Build progress">
      {STAGES.map((s, i) => {
        const st = status[s.n] || "todo";
        const Icon = s.icon;
        const last = i === STAGES.length - 1;
        return (
          <li key={s.n} className="relative flex gap-3.5 pb-5 last:pb-0">
            {!last && (
              <span
                aria-hidden="true"
                className={`absolute left-[17px] top-[38px] bottom-0 w-[2px] rounded-full ${st === "done" ? "bg-fg/60" : "bg-line"}`}
              />
            )}
            <span className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 ${node[st]}`}>
              {st === "live" ? <Loader2 size={16} className="animate-spin" /> : st === "done" ? <Check size={16} strokeWidth={2.5} /> : st === "stopped" ? <X size={16} /> : <Icon size={16} />}
            </span>
            <div className="min-w-0 pt-1">
              <div className={`text-sm ${st === "todo" || st === "skipped" ? "text-subtle" : "text-fg font-medium"}`}>
                {s.n}. {s.long}
                {st === "live" && <span className="ml-2 text-xs font-medium text-ember">running</span>}
                {st === "stopped" && <span className="ml-2 text-xs font-medium text-fail">stopped here</span>}
                {st === "skipped" && <span className="ml-2 text-xs text-subtle">{examOnly ? "not part of an exam build" : "skipped"}</span>}
              </div>
              <div className="text-xs text-subtle mt-0.5">{s.what}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

