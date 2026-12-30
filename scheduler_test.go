package main

import (
	"os"
	"testing"
	"time"
)

func TestScheduling(t *testing.T) {
	jobs = nil
	add(Job{Priority: 0})
	add(Job{Priority: 2, Due: now() + 60000})
	add(Job{Priority: 1})
	add(Job{Priority: 1})
	if pick().ID != 3 {
		t.Fatal("priority or FIFO")
	}
	jobs[2].Attempt = 1
	jobs[2].retry("test")
	if pick().ID != 4 {
		t.Fatal("retry backoff")
	}
	jobs[2].Attempt = 3
	jobs[2].retry("test")
	if jobs[2].State != "Failed" {
		t.Fatal("retry limit")
	}
}
func TestRestartAndLease(t *testing.T) {
	dir := t.TempDir()
	old, _ := os.Getwd()
	os.Chdir(dir)
	defer os.Chdir(old)
	jobs = nil
	nodes = map[string]*Node{}
	add(Job{Kind: "CSV"})
	first := exchange(Message{Name: "a"})
	jobs[0].Start = now() - 9000
	save()
	jobs = nil
	load()
	tick()
	if jobs[0].State != "Queued" {
		t.Fatal("lease not recovered")
	}
	jobs[0].Due = now() - time.Second.Milliseconds()
	next := exchange(Message{Name: "b"})
	exchange(Message{Name: "a", J: first})
	if jobs[0].State != "Running" || next.Attempt != 2 {
		t.Fatal("late result accepted")
	}
	exchange(Message{Name: "b", J: next})
	if jobs[0].State != "Done" {
		t.Fatal("missing result")
	}
}
