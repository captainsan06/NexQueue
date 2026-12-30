//go:build !js

package main

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/csv"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

var kinds = map[string]bool{"Matrix": true, "CSV": true, "ZIP": true, "Retry demo": true, "Failure demo": true}

func run(j Job) (string, error) {
	switch j.Kind {
	case "CSV":
		rows, e := csv.NewReader(strings.NewReader(j.Input)).ReadAll()
		if e != nil || len(rows) == 0 {
			return "", errors.New("Invalid CSV or inconsistent columns")
		}
		var out strings.Builder
		for i := range rows[0] {
			n := 0
			sum, low, high := 0., math.Inf(1), math.Inf(-1)
			for _, row := range rows {
				v, e := strconv.ParseFloat(strings.TrimSpace(row[i]), 64)
				if e == nil && !math.IsNaN(v) && !math.IsInf(v, 0) {
					n++
					sum += v
					low = math.Min(low, v)
					high = math.Max(high, v)
				}
			}
			if n > 0 {
				fmt.Fprintf(&out, "Column %d: count %d, min %g, max %g, mean %.6g\n", i+1, n, low, high, sum/float64(n))
			}
		}
		if out.Len() == 0 {
			return "", errors.New("No numeric cells")
		}
		return out.String(), nil
	case "ZIP":
		var b bytes.Buffer
		z := zip.NewWriter(&b)
		f, e := z.Create("input.txt")
		if e != nil {
			return "", e
		}
		f.Write([]byte(j.Input))
		if e = z.Close(); e != nil {
			return "", e
		}
		return base64.StdEncoding.EncodeToString(b.Bytes()), nil
	case "Retry demo", "Failure demo":
		time.Sleep(2 * time.Second)
		if j.Attempt == 1 || j.Kind == "Failure demo" {
			return "", errors.New("Injected failure")
		}
		return "Recovered on retry", nil
	default:
		const size = 360
		var a, b [size][size]int64
		for i := 0; i < size; i++ {
			for k := 0; k < size; k++ {
				a[i][k] = int64((i + k + j.ID) % 31)
				b[i][k] = int64((i*k + 1) % 23)
			}
		}
		var out strings.Builder
		for i := range a {
			for k := range b {
				var dot int64
				for x := range a[i] {
					dot += a[i][x] * b[k][x]
				}
				if k > 0 {
					out.WriteByte(',')
				}
				fmt.Fprint(&out, dot)
			}
			out.WriteByte('\n')
		}
		return out.String(), nil
	}
}
func result(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.Atoi(r.PathValue("id"))
	mu.Lock()
	if id < 1 || id > len(jobs) || jobs[id-1].State != "Done" {
		mu.Unlock()
		http.NotFound(w, r)
		return
	}
	j := *jobs[id-1]
	mu.Unlock()
	ext := "txt"
	if j.Kind == "ZIP" {
		ext = "zip"
	}
	if j.Kind == "Matrix" {
		ext = "csv"
		j.Result, _ = run(j)
	}
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=job-%d.%s", id, ext))
	if ext == "zip" {
		b, _ := base64.StdEncoding.DecodeString(j.Result)
		w.Write(b)
	} else {
		fmt.Fprint(w, j.Result)
	}
}
