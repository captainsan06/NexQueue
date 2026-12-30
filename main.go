//go:build !js

package main

import (
	"context"
	"database/sql"
	"embed"
	"encoding/json"
	"fmt"
	"github.com/gorilla/websocket"
	_ "github.com/lib/pq"
	"github.com/redis/go-redis/v9"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	pb "google.golang.org/protobuf/types/known/wrapperspb"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"sync"
	"time"
)

//go:embed index.html app.js style.css
var files embed.FS

type Job struct {
	ID, Priority, Attempt              int
	Kind, State, Worker, Result, Input string
	Due, Start, End, Every             int64
	Log                                []string
}
type Node struct {
	Seen   int64
	Active bool
	Done   int
}

var jobs []*Job
var nodes = map[string]*Node{}
var children = map[string]*os.Process{}
var mu sync.Mutex
var db *sql.DB
var queue *redis.Client
var host = "127.0.0.1"
var address = "127.0.0.1:9091"

func now() int64 { return time.Now().UnixMilli() }
func must(e error) {
	if e != nil {
		log.Fatal(e)
	}
}
func encode(v any) []byte { b, e := json.Marshal(v); must(e); return b }
func load() {
	var b []byte
	var e error
	if url := os.Getenv("DATABASE_URL"); url != "" {
		db, e = sql.Open("postgres", url)
		must(e)
		_, e = db.Exec("CREATE TABLE IF NOT EXISTS snapshots(id integer primary key, data bytea)")
		must(e)
		e = db.QueryRow("SELECT data FROM snapshots WHERE id=1").Scan(&b)
		if e == sql.ErrNoRows {
			return
		}
	} else {
		b, e = os.ReadFile("jobs.json")
		if os.IsNotExist(e) {
			return
		}
	}
	must(e)
	must(json.Unmarshal(b, &jobs))
}
func save() {
	b := encode(jobs)
	if db != nil {
		_, e := db.Exec("INSERT INTO snapshots VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=excluded.data", b)
		must(e)
	} else {
		must(os.WriteFile("jobs.tmp", b, 0600))
		must(os.Rename("jobs.tmp", "jobs.json"))
	}
}
func (j *Job) event(s string) { j.Log = append(j.Log, time.Now().Format("15:04:05")+"  "+s) }
func (j *Job) retry(reason string) {
	j.event(reason)
	j.State = "Queued"
	j.Due = now() + int64(1000<<j.Attempt)
	if j.Attempt >= 3 {
		j.State = "Failed"
		j.End = now()
		j.event("Retry limit reached")
	}
}
func add(j Job) { j.ID = len(jobs) + 1; j.State = "Queued"; j.event("Queued"); jobs = append(jobs, &j) }
func tick() {
	mu.Lock()
	defer mu.Unlock()
	dirty := false
	var pipe redis.Pipeliner
	if queue != nil {
		pipe = queue.Pipeline()
	}
	for _, j := range jobs {
		if j.State == "Running" && now()-j.Start > 8000 {
			j.retry("Lease expired on " + j.Worker)
			dirty = true
		}
		if queue != nil && j.State == "Queued" && j.Due <= now() {
			pipe.ZAddNX(context.Background(), "ready", redis.Z{Score: float64(j.ID - j.Priority*1000000), Member: j.ID})
		}
	}
	if pipe != nil {
		pipe.Exec(context.Background())
	}
	if dirty {
		save()
	}
}
func pick() *Job {
	if queue != nil {
		rows, e := queue.ZPopMin(context.Background(), "ready").Result()
		if e == nil && len(rows) > 0 {
			var id int
			fmt.Sscan(rows[0].Member.(string), &id)
			if id > 0 && id <= len(jobs) {
				j := jobs[id-1]
				if j.State == "Queued" && j.Due <= now() {
					return j
				}
			}
		}
		if e == nil {
			return nil
		}
	}
	var best *Job
	for _, j := range jobs {
		if j.State == "Queued" && j.Due <= now() && (best == nil || j.Priority > best.Priority) {
			best = j
		}
	}
	return best
}

type Message struct {
	Name string
	J    Job
}

func exchange(m Message) Job {
	mu.Lock()
	defer mu.Unlock()
	n := nodes[m.Name]
	if n == nil {
		n = &Node{Active: true}
		nodes[m.Name] = n
	}
	n.Seen = now()
	r := m.J
	if r.ID > 0 && r.ID <= len(jobs) {
		j := jobs[r.ID-1]
		if j.State == "Running" && j.Worker == m.Name && j.Attempt == r.Attempt {
			if r.State == "Failed" {
				j.retry(r.Result)
			} else {
				j.End = now()
				j.State = "Done"
				j.Result = r.Result
				if j.Kind == "Matrix" {
					j.Result = j.Result[:80]
				}
				n.Done++
				j.event("Completed by " + m.Name)
				if j.Every > 0 && len(jobs) < 10000 {
					add(Job{Kind: j.Kind, Input: j.Input, Priority: j.Priority, Every: j.Every, Due: now() + j.Every*1000})
				}
			}
			save()
		}
	}
	if n.Active {
		if j := pick(); j != nil {
			j.Worker = m.Name
			j.Start = now()
			j.Attempt++
			j.State = "Running"
			j.event("Claimed by " + m.Name)
			save()
			return *j
		}
	}
	return Job{}
}
func rpc(_ any, _ context.Context, decode func(any) error, _ grpc.UnaryServerInterceptor) (any, error) {
	b := new(pb.BytesValue)
	if e := decode(b); e != nil {
		return nil, e
	}
	var m Message
	if e := json.Unmarshal(b.Value, &m); e != nil {
		return nil, e
	}
	return pb.Bytes(encode(exchange(m))), nil
}
func worker(name string) {
	c, e := grpc.NewClient(address, grpc.WithTransportCredentials(insecure.NewCredentials()))
	must(e)
	m := Message{Name: name}
	last := now()
	for {
		b := new(pb.BytesValue)
		ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
		e = c.Invoke(ctx, "/queue/Exchange", pb.Bytes(encode(m)), b)
		cancel()
		if e != nil {
			if now()-last > 12000 {
				return
			}
			time.Sleep(time.Second)
			continue
		}
		last = now()
		var j Job
		must(json.Unmarshal(b.Value, &j))
		m.J = Job{}
		if j.ID == 0 {
			time.Sleep(180 * time.Millisecond)
			continue
		}
		j.Result, e = run(j)
		if e != nil {
			j.State = "Failed"
			j.Result = e.Error()
		}
		m.J = j
	}
}
func spawn() {
	if len(children) >= 12 {
		return
	}
	i := 1
	for children[fmt.Sprint("local-", i)] != nil {
		i++
	}
	name := fmt.Sprint("local-", i)
	path, _ := os.Executable()
	cmd := exec.Command(path, "worker", name)
	if e := cmd.Start(); e != nil {
		log.Print(e)
		return
	}
	children[name] = cmd.Process
	go func() { cmd.Wait(); mu.Lock(); delete(children, name); mu.Unlock() }()
}
func action(w http.ResponseWriter, r *http.Request) {
	var a struct {
		Kind, Input, Name, Op string
		Count, Priority, ID   int
		Delay, Every          int64
	}
	if r.Header.Get("Content-Type") != "application/json" || json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536)).Decode(&a) != nil {
		http.Error(w, "Invalid JSON", 400)
		return
	}
	mu.Lock()
	defer mu.Unlock()
	switch a.Op {
	case "add":
		spawn()
	case "stop":
		if p := children[a.Name]; p != nil {
			p.Kill()
		}
	case "toggle":
		if n := nodes[a.Name]; n != nil {
			n.Active = !n.Active
		}
	case "cancel", "retry":
		if a.ID > 0 && a.ID <= len(jobs) {
			j := jobs[a.ID-1]
			if a.Op == "cancel" && j.State == "Queued" {
				j.State = "Cancelled"
				j.event("Cancelled")
				save()
			}
			if a.Op == "retry" && j.State == "Failed" && len(jobs) < 10000 {
				add(Job{Kind: j.Kind, Input: j.Input, Due: now(), Priority: j.Priority})
				save()
			}
		}
	default:
		if !kinds[a.Kind] || a.Count < 1 || a.Count > 1000 || a.Priority < 0 || a.Priority > 2 || a.Delay < 0 || a.Delay > 31536000 || a.Every < 0 || a.Every > 31536000 || len(jobs)+a.Count > 10000 || len(a.Input)*a.Count > 500000 {
			http.Error(w, "Check job type, batch size, schedule or input. History limit 10,000.", 400)
			return
		}
		for i := 0; i < a.Count; i++ {
			add(Job{Kind: a.Kind, Input: a.Input, Priority: a.Priority, Due: now() + 1000*a.Delay, Every: a.Every})
		}
		save()
	}
	fmt.Fprint(w, len(jobs))
}
func snapshot() []byte {
	mu.Lock()
	defer mu.Unlock()
	list := make([]Job, len(jobs))
	for i, j := range jobs {
		list[i] = *j
		list[i].Input = ""
		list[i].Result = ""
	}
	return encode(map[string]any{"Jobs": list, "Nodes": nodes, "Now": now()})
}
func main() {
	if os.Getenv("CONTAINER") != "" {
		host = "0.0.0.0"
	}
	if s := os.Getenv("SERVER"); s != "" {
		address = s
	}
	if len(os.Args) > 1 && os.Args[1] == "worker" {
		name, _ := os.Hostname()
		if len(os.Args) > 2 {
			name = os.Args[2]
		}
		worker(name)
		return
	}
	l, e := net.Listen("tcp", host+":9091")
	must(e)
	load()
	if s := os.Getenv("REDIS"); s != "" {
		queue = redis.NewClient(&redis.Options{Addr: s})
	}
	server := grpc.NewServer()
	server.RegisterService(&grpc.ServiceDesc{ServiceName: "queue", HandlerType: (*interface{})(nil), Methods: []grpc.MethodDesc{{MethodName: "Exchange", Handler: rpc}}}, nil)
	for i := 0; i < 3; i++ {
		spawn()
	}
	go server.Serve(l)
	go func() {
		for {
			tick()
			time.Sleep(250 * time.Millisecond)
		}
	}()
	http.HandleFunc("POST /jobs", action)
	http.HandleFunc("GET /jobs", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write(snapshot())
	})
	http.HandleFunc("GET /result/{id}", result)
	http.HandleFunc("GET /metrics", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		counts := map[string]int{}
		for _, j := range jobs {
			counts[j.State]++
		}
		for _, s := range []string{"Done", "Running", "Queued", "Failed", "Cancelled"} {
			fmt.Fprintf(w, "nexqueue_jobs{state=%q} %d\n", s, counts[s])
		}
	})
	http.HandleFunc("GET /live", func(w http.ResponseWriter, r *http.Request) {
		u := websocket.Upgrader{}
		c, e := u.Upgrade(w, r, nil)
		if e != nil {
			return
		}
		defer c.Close()
		for {
			c.SetWriteDeadline(time.Now().Add(4 * time.Second))
			if c.WriteMessage(1, snapshot()) != nil {
				return
			}
			time.Sleep(500 * time.Millisecond)
		}
	})
	http.Handle("/", http.FileServer(http.FS(files)))
	log.Println("NexQueue  http://127.0.0.1:8080")
	must(http.ListenAndServe(host+":8080", nil))
}
