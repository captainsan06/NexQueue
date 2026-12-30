# NexQueue
 
[Run the interactive demo](https://nexqueue-captainsan06.flashyserval129.chatgpt.site) · Go WebAssembly in browser workers. Each visitor has an independent queue that resets on refresh. The server version below uses gRPC workers and persistent storage.


## Run on Windows x64

Extract the entire ZIP to a writable folder. Download the Windows artifact from a successful Actions run or build with go build -o NexQueue.exe . first. Double-click Start.bat. It runs the included unsigned NexQueue.exe, launches three worker processes and opens http://127.0.0.1:8080. Keep the terminal open. Close the console window to stop. If the browser starts too early, refresh. The executable also runs directly. Ports 8080 and 9091 must be free.

## Interview demo

1. Click New job and submit 30 Matrix tasks. Inspect a finished job and download its 360 × 360 CSV. Each job computes A times B transpose. For zero-based indices A[i,k] = (i+k+job ID) mod 31 and B[i,k] = (i*k+1) mod 23. Downloads recompute this deterministic matrix to save storage.
2. Add a worker. Choose Test recovery and submit 15 jobs. Kill a busy worker. Inspect its job after about 12 seconds to see lease expiry, reassignment and completion. The retry demo deliberately fails on its first attempt if uninterrupted. Failure demo exhausts three attempts.
3. Pause every worker. Submit low and high priority batches. Resume one worker to see high priority taken first. Existing claims continue until completion. Queue a delayed task and cancel it via Inspect. Repeating jobs schedule a successor after success. Cancel the queued successor to stop repetition.
4. Try CSV for numeric summaries (non-numeric cells skipped) or ZIP for text compression. Inspect → Download result.
5. On a fresh idle three-worker instance run python benchmark.py with Python 3. A single Linux test with 50 Matrix jobs per run measured 4.01 seconds with one worker and 1.63 seconds with three. Hardware, disk and queue size affect performance.

## Architecture

React and TypeScript with Tailwind receive WebSocket snapshots every 500 ms. A single Go coordinator serializes claims and persists state. Workers exchange results and claim work via unary gRPC using JSON inside protobuf BytesValue. Eight-second leases and attempt numbers protect against stale completions. Execution is at least once. Use idempotent tasks. Retry delays are two and four seconds.

Local mode uses a memory queue and jobs.json snapshots. Keep the file private. To archive a run, stop the server and move jobs.json out of the directory. The demo caps history at 10,000 records, batches at 1,000 and requests at 64 KiB. Full snapshots make large histories expensive. Use only on a trusted local machine. There is no authentication, TLS or coordinator failover.

## Docker option

Stop the native app first. Run docker compose up --build --scale worker=2 for three local child workers and two additional containers. PostgreSQL holds the durable snapshot. Redis sorted sets index ready jobs by priority and ID. The coordinator rebuilds the ready index from job state and falls back to memory on Redis pop errors. Prometheus runs at localhost:9090 and Grafana at localhost:3000 (initial admin/admin, change at first login). Open the NexQueue dashboard. Stop with docker compose down. The named volume retains history. Demo credentials are local only.

## Development and tests

Go 1.23.6 or compatible newer toolchain. Built web assets are included. Run go build -buildvcs=false -o nexqueue . then ./nexqueue on Linux. After editing app.tsx or input.css run npm ci and npm run build before rebuilding Go. Run go test -buildvcs=false ./... for scheduling and recovery tests. For isolated Linux integration testing install Python Playwright and run python verify.py /absolute/path/to/nexqueue /absolute/path/to/chromium with both ports free. The test starts its own temporary server.

GET /jobs returns metadata. POST /jobs accepts application/json, for example {"Kind":"Matrix","Count":10,"Priority":1,"Delay":0,"Every":0}. Priority ranges from 0 to 2. Delays and repeat intervals use seconds. GET /result/1 downloads job 1. GET /metrics exposes job counts. WebSocket /live streams metadata.

Verified on Linux with Chromium, including worker termination and reassignment. A second Linux integration test with PostgreSQL 19 and Redis 7.2.7 ran five worker processes and checked scheduling, cancellation, CSV output, retry and recovery of job state after coordinator restart. Windows and Compose runtime checks are configured in GitHub Actions.

## Browser demo build

Use Go 1.23.6 and Node.js on Linux. The browser version uses a separate scheduler in demo.tsx and the Go computation functions in webassembly.go. It caps sessions at 200 jobs and six Web Workers. Failed workers are detected immediately in the browser. The server uses an eight-second lease.

```sh
npm ci
npm run build
mkdir -p dist
cp index.html style.css worker.js "$(go env GOROOT)/misc/wasm/wasm_exec.js" dist/
GOOS=js GOARCH=wasm go build -o dist/jobs.wasm webassembly.go
npx esbuild demo.tsx --bundle --minify --outfile=dist/app.js
python3 -m http.server 4173 --directory dist
```
