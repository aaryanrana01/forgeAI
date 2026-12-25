// Small client for the FastAPI backend. Every call throws an Error whose message
// is the server's explanation, so pages can show it as-is.

async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: options.body instanceof FormData ? {} : { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* not JSON */
    }
    throw new Error(detail);
  }
  return res.json();
}

const post = (path, body) =>
  request(path, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) });

export const api = {
  health: () => request("/health"),
  demos: () => request("/demos"),
  runs: () => request("/runs"),
  run: (name) => request(`/runs/${encodeURIComponent(name)}`),
  jobs: () => request("/jobs"),
  job: (id, since = 0) => request(`/jobs/${id}?since=${since}`),
  build: (body) => post("/build", body),
  questions: (body) => post("/intake/questions", body),
  retrievalEval: (body) => post("/retrieval-eval", body),
  chat: (body) => post("/chat", body),
  upload: (files) => {
    const fd = new FormData();
    [...files].forEach((f) => fd.append("files", f));
    return post("/uploads", fd);
  },
};

// Follow a job live: calls onUpdate({lines, stages, status}) as the log grows and
// onEnd(job) once it finishes. Returns a function that stops following.
export function followJob(id, { onUpdate, onEnd, onError }) {
  const es = new EventSource(`/api/jobs/${id}/events`);
  es.onmessage = (e) => onUpdate?.(JSON.parse(e.data));
  es.addEventListener("end", (e) => {
    onEnd?.(JSON.parse(e.data));
    es.close();
  });
  es.onerror = () => {
    es.close();
    onError?.();
  };
  return () => es.close();
}

export const pct = (x, digits = 0) => (x === null || x === undefined ? "–" : `${(x * 100).toFixed(digits)}%`);
