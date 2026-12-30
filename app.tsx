import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
async function post(payload) {
  const r = await fetch("/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!r.ok) throw Error(await r.text());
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
    function start() {
      let ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/live",
      );
      ws.onmessage = (e) => {
        set(JSON.parse(e.data));
        connect(true);
      };
      ws.onclose = () => {
        connect(false);
        setTimeout(start, 1500);
      };
    }
    start();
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
            ● {online ? "Live connection" : "Reconnecting"}
          </span>
        </div>
      </header>
      <main>
        <section>
          <div>
            <small>WORKSPACE / LOCAL CLUSTER</small>
            <h1>Operations</h1>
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
              <p>Submit a batch to see workers pick up tasks.</p>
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
                        "Fails once, then succeeds. Kill a busy worker to test lease recovery.",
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
                      max="1000"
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
                  <a href={"/result/" + id}>Download result ↓</a>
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
