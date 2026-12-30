import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
const Jobs = [],
  Nodes = {},
  pool = {},
  now = Date.now;
let sequence = 0;
function log(j, s) {
  j.Log.push(new Date().toLocaleTimeString() + "  " + s);
}
function fail(j, msg) {
  log(j, msg);
  j.State = j.Attempt >= 3 ? "Failed" : "Queued";
  j.Due = now() + 1000 * 2 ** j.Attempt;
  if (j.State === "Failed") j.End = now();
}
function add() {
  if (Object.keys(pool).length >= 6) throw Error("Maximum six browser workers");
  const name = "local-" + ++sequence,
    w = new Worker("worker.js");
  const n = (Nodes[name] = { Active: true, Done: 0, Seen: now() });
  pool[name] = w;
  w.onmessage = ({ data }) => {
    const j = w.job;
    w.job = null;
    if (data.error) return fail(j, data.error);
    j.State = "Done";
    n.Done++;
    j.End = now();
    log(j, "Completed by " + name);
    let zip = j.Kind === "ZIP";
    let bytes = zip
      ? Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0))
      : data.data;
    j.url = URL.createObjectURL(new Blob([bytes]));
    if (j.Every && Jobs.length < 200) enqueue({ ...j, Delay: j.Every });
  };
}
function enqueue(a) {
  const j = {
    ID: Jobs.length + 1,
    Kind: a.Kind,
    Priority: a.Priority,
    Attempt: 0,
    Input: a.Input || "",
    Every: a.Every,
    Due: now() + 1000 * a.Delay,
    State: "Queued",
    Log: [],
  };
  log(j, "Queued");
  Jobs.push(j);
}
async function post(a) {
  const n = Nodes[a.Name],
    w = pool[a.Name],
    j = Jobs[a.ID - 1];
  switch (a.Op) {
    case "toggle":
      n.Active = !n.Active;
      return;
    case "stop":
      if (!w) return;
      w.terminate();
      delete pool[a.Name];
      n.Seen = 0;
      if (w.job) fail(w.job, "Worker terminated, retry scheduled");
      return;
    case "add":
      return add();
    case "cancel":
      if (j.State === "Queued") {
        j.State = "Cancelled";
        log(j, "Cancelled");
      }
      return;
    case "retry":
      if (Jobs.length < 200) return enqueue({ ...j, Delay: 0 });
      throw Error("Refresh to reset demo");
  }
  if (a.Count + Jobs.length > 200 || a.Input.length > 12000)
    throw Error(
      "Demo limit is 200 jobs and 12,000 input characters. Refresh to reset.",
    );
  for (let i = 0; i < a.Count; i++) enqueue(a);
}
add();
add();
add();
function tick(set) {
  for (const name in pool) {
    const n = Nodes[name],
      w = pool[name];
    n.Seen = now();
    if (!n.Active || w.job) continue;
    const j = Jobs.filter((j) => j.State === "Queued" && j.Due <= now()).sort(
      (a, b) => b.Priority - a.Priority,
    )[0];
    if (j) {
      j.Worker = name;
      j.Attempt++;
      j.State = "Running";
      j.Start = now();
      log(j, "Claimed by " + name);
      w.job = j;
      w.postMessage(j);
    }
  }
  set({ Jobs, Nodes, Now: now() });
}
function action(Op, Name = "", ID = 0) {
  post({ Op, Name, ID }).catch((e) => alert(e.message));
}
const time = (t) => new Date(t).toLocaleTimeString();
function App() {
  const [data, set] = useState<any>({ Jobs: [], Nodes: {}, Now: 0 }),
    [online, connect] = useState(false),
    [modal, open] = useState(false),
    [kind, choose] = useState("Matrix"),
    [filter, select] = useState("All"),
    [id, detail] = useState(0),
    [page, move] = useState(0),
    [err, error] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    connect(true);
    tick(set);
    let timer = setInterval(() => tick(set), 150);
    return () => clearInterval(timer);
  }, []);
  const { Jobs, Now, Nodes } = data;
  const states = ["All", "Queued", "Running", "Done", "Failed", "Cancelled"];
  const filtered = Jobs.filter(
    (j) => filter === "All" || j.State === filter,
  ).reverse();
  const current = Jobs[id - 1];
  const hist = Array.from(
    { length: 60 },
    (_, i) =>
      Jobs.filter(
        (j) =>
          j.State === "Done" && Math.floor((Now - j.End) / 1000) === 59 - i,
      ).length,
  );
  const peak = Math.max(1, ...hist),
    total = hist.reduce((a, b) => a + b);
  const index = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / 10) - 1),
  );
  function launch(k) {
    choose(k);
    error("");
    open(true);
  }
  async function submit(e) {
    e.preventDefault();
    let f = new FormData(e.target);
    lock(true);
    try {
      await post({
        Kind: kind,
        Count: +f.get("count"),
        Priority: +f.get("priority"),
        Delay: +f.get("delay"),
        Every: +f.get("every"),
        Input: f.get("input") || "",
      });
      open(false);
      select("All");
      move(0);
    } catch (e) {
      error(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <header>
        <div className="flex items-center justify-between">
          <strong>
            <i>≋</i> NexQueue
          </strong>
          <span className={online ? "Done" : "Failed"}>
            ● {online ? "Browser demo" : "Reconnecting"}
          </span>
        </div>
      </header>
      <main>
        <section>
          <div>
            <small>NEXQUEUE / WEBASSEMBLY</small>
            <h1>Job scheduler</h1>
            <p>
              Run Go tasks in parallel browser workers. Refresh to reset.
              <br />
              The full Go, Redis and PostgreSQL stack is on{" "}
              <a
                style={{ background: "none", padding: 0, color: "#5148c4" }}
                href="https://github.com/captainsan06/NexQueue"
              >
                GitHub ↗
              </a>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => launch("Retry demo")}>Test recovery</button>
            <button className="primary" onClick={() => launch("Matrix")}>
              ＋ New job
            </button>
          </div>
        </section>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {states.slice(0, 5).map((s) => (
            <button
              key={s}
              className={"card " + (s === filter ? "selected" : "")}
              onClick={() => {
                select(s);
                move(0);
              }}
            >
              {s === "All" ? "Total jobs" : s}
              <b>
                {s === "All"
                  ? Jobs.length
                  : Jobs.filter((j) => j.State === s).length}
              </b>
            </button>
          ))}
        </div>
        <div className="grid lg:grid-cols-5 gap-4 my-4">
          <article className="lg:col-span-3">
            <section>
              <h2>Throughput</h2>
              <small>LAST 60 SECONDS</small>
            </section>
            <b>
              {(total / 60).toFixed(2)} <em>jobs / sec</em>
            </b>
            <div className="chart">
              {hist.map((n, i) => (
                <div
                  key={i}
                  title={n + " completed"}
                  style={{ height: Math.max(2, (n / peak) * 100) + "%" }}
                />
              ))}
            </div>
            <section>
              <em>−60s</em>
              <em>{total} completed</em>
              <em>Now</em>
            </section>
          </article>
          <article className="lg:col-span-2">
            <section>
              <h2>Workers</h2>
              <button onClick={() => action("add")}>＋ Add worker</button>
            </section>
            <div className="max-h-48 overflow-auto">
              {Object.keys(Nodes)
                .sort()
                .map((n) => {
                  let node = Nodes[n],
                    alive = Now - node.Seen < 5000;
                  return (
                    <section className="row" key={n}>
                      <div>
                        <span
                          className={alive && node.Active ? "Done" : "Queued"}
                        >
                          ●
                        </span>{" "}
                        {n}
                        <br />
                        <em>
                          {alive
                            ? node.Active
                              ? node.Done + " complete"
                              : "Paused"
                            : "Offline"}
                        </em>
                      </div>
                      {alive && (
                        <div>
                          <button onClick={() => action("toggle", n)}>
                            {node.Active ? "Pause" : "Resume"}
                          </button>{" "}
                          {n.startsWith("local-") && (
                            <button
                              className="red"
                              onClick={() => action("stop", n)}
                            >
                              Kill
                            </button>
                          )}
                        </div>
                      )}
                    </section>
                  );
                })}
            </div>
          </article>
        </div>
        <article>
          <section>
            <h2>Job history</h2>
            <select
              aria-label="Filter"
              value={filter}
              onChange={(e) => {
                select(e.target.value);
                move(0);
              }}
            >
              {states.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </section>
          <div className="overflow-auto">
            <table>
              <thead>
                <tr>
                  {[
                    "Job",
                    "Task",
                    "Status",
                    "Priority",
                    "Worker",
                    "Attempts",
                    "Duration",
                    "",
                  ].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.slice(index * 10, index * 10 + 10).map((j) => (
                  <tr key={j.ID}>
                    <td>#{j.ID}</td>
                    <td>{j.Kind}</td>
                    <td>
                      <span className={j.State}>{j.State}</span>
                    </td>
                    <td>{["Low", "Normal", "High"][j.Priority]}</td>
                    <td>{j.Worker || "—"}</td>
                    <td>{j.Attempt}/3</td>
                    <td>{j.End ? j.End - j.Start + " ms" : "—"}</td>
                    <td>
                      <button onClick={() => detail(j.ID)}>Inspect →</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!filtered.length ? (
            <div className="text-center py-8">
              <h2>No jobs here yet</h2>
              <p>
                Try 30 matrix jobs, or test recovery and stop a busy worker.
              </p>
              <button onClick={() => launch("Matrix")}>Create batch</button>
            </div>
          ) : (
            <section>
              <button disabled={!index} onClick={() => move(index - 1)}>
                Previous
              </button>
              Page {index + 1}
              <button
                disabled={(index + 1) * 10 >= filtered.length}
                onClick={() => move(index + 1)}
              >
                Next
              </button>
            </section>
          )}
        </article>
      </main>
      {(modal || current) && (
        <aside>
          <article>
            <section>
              <h2>{modal ? "Submit jobs" : "Job #" + id}</h2>
              <button
                onClick={() => {
                  open(false);
                  detail(0);
                }}
              >
                Close ×
              </button>
            </section>
            {modal ? (
              <form onSubmit={submit}>
                <label>
                  Task
                  <select value={kind} onChange={(e) => choose(e.target.value)}>
                    {["Matrix", "CSV", "ZIP", "Retry demo", "Failure demo"].map(
                      (s) => (
                        <option key={s}>{s}</option>
                      ),
                    )}
                  </select>
                </label>
                <p>
                  {
                    {
                      Matrix: "Multiply two 360 × 360 matrices per job.",
                      CSV: "Paste CSV to summarize numeric columns.",
                      ZIP: "Compress text into a ZIP archive.",
                      "Retry demo":
                        "Fails once, then succeeds. Kill a busy worker to test reassignment.",
                      "Failure demo":
                        "Fails three times to test the failed queue.",
                    }[kind]
                  }
                </p>
                {["CSV", "ZIP"].includes(kind) && (
                  <textarea
                    required
                    name="input"
                    key={kind}
                    defaultValue={
                      kind === "CSV"
                        ? "name,score\nA,80\nB,90"
                        : "Hello NexQueue"
                    }
                  />
                )}
                <div className="grid grid-cols-2 gap-4">
                  <label>
                    Batch size
                    <input
                      key={kind}
                      name="count"
                      type="number"
                      required
                      min="1"
                      max="200"
                      defaultValue={kind === "Matrix" ? 30 : 1}
                    />
                  </label>
                  <label>
                    Priority
                    <select name="priority" defaultValue="1">
                      <option value="0">Low</option>
                      <option value="1">Normal</option>
                      <option value="2">High</option>
                    </select>
                  </label>
                  {["delay", "every"].map((n, i) => (
                    <label key={n}>
                      {i ? "Repeat after (s)" : "Start delay (s)"}
                      <input name={n} type="number" min="0" defaultValue="0" />
                    </label>
                  ))}
                </div>
                <p>0 disables delay or repeat.</p>
                <div className="red">{err}</div>
                <button disabled={busy || !online} className="primary w-full">
                  Submit jobs
                </button>
              </form>
            ) : (
              <>
                <h2>
                  {current.Kind} · {current.State}
                </h2>
                <p>Due {new Date(current.Due).toLocaleString()}</p>
                {current.Log.map((s, i) => (
                  <pre key={i}>{s}</pre>
                ))}
                <br />
                {current.State === "Done" && (
                  <a
                    href={current.url}
                    download={
                      "job-" +
                      id +
                      (current.Kind === "Matrix"
                        ? ".csv"
                        : current.Kind === "ZIP"
                          ? ".zip"
                          : ".txt")
                    }
                  >
                    Download result ↓
                  </a>
                )}
                {["Queued", "Failed"].includes(current.State) && (
                  <button
                    onClick={() => {
                      action(
                        current.State === "Queued" ? "cancel" : "retry",
                        "",
                        id,
                      );
                      detail(0);
                    }}
                  >
                    {current.State === "Queued"
                      ? "Cancel job"
                      : "Retry as new job"}
                  </button>
                )}
              </>
            )}
          </article>
        </aside>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
