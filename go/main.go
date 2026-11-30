package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const uploadLimit = 25 << 20

var workerSlot = make(chan struct{}, 1)

func fail(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]string{"error": message})
}

func recognize(w http.ResponseWriter, r *http.Request, workerPath string) {
	select {
	case workerSlot <- struct{}{}:
		defer func() { <-workerSlot }()
	default:
		fail(w, 429, "Another scan is being processed. Try again shortly.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, uploadLimit+(1<<20))
	reader, err := r.MultipartReader()
	if err != nil {
		fail(w, 400, "Choose a scan to upload.")
		return
	}
	part, err := reader.NextPart()
	if err != nil || part.FormName() != "scan" {
		fail(w, 400, "Choose a scan to upload.")
		return
	}
	defer part.Close()
	extension := strings.ToLower(filepath.Ext(part.FileName()))
	switch extension {
	case ".pdf", ".png", ".jpg", ".jpeg":
	default:
		fail(w, 415, "Choose a PDF, PNG, or JPEG file.")
		return
	}
	dir, err := os.MkdirTemp("", "persian-ocr-")
	if err != nil {
		fail(w, 500, "Could not create a temporary workspace.")
		return
	}
	defer os.RemoveAll(dir)
	path := filepath.Join(dir, "scan"+extension)
	file, err := os.Create(path)
	if err != nil {
		fail(w, 500, "Could not save the upload.")
		return
	}
	size, copyErr := io.Copy(file, io.LimitReader(part, uploadLimit+1))
	closeErr := file.Close()
	if size > uploadLimit {
		fail(w, 413, "The scan exceeds the 25 MB limit.")
		return
	}
	if copyErr != nil || closeErr != nil || size == 0 {
		fail(w, 400, "The scan could not be read.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Hour)
	defer cancel()
	python := os.Getenv("OCR_PYTHON")
	if python == "" {
		python = "python"
	}
	args := []string{workerPath, path}
	if r.Header.Get("X-OCR-Claude-Review") == "1" {
		args = append(args, "--claude-review")
	}
	cmd := exec.CommandContext(ctx, python, args...)
	if r.Header.Get("X-OCR-Claude-Review") == "1" {
		const feedbackLimit = 1 << 20
		feedback, err := reader.NextPart()
		if err == nil && feedback.FormName() == "feedback" {
			data, err := io.ReadAll(io.LimitReader(feedback, feedbackLimit+1))
			if err != nil || len(data) > feedbackLimit || !json.Valid(data) {
				fail(w, 400, "Saved OCR training settings could not be read.")
				return
			}
			cmd.Stdin = bytes.NewReader(data)
		}
	}
	var diagnostics bytes.Buffer
	cmd.Stderr = &diagnostics
	result, err := cmd.Output()
	if ctx.Err() == context.DeadlineExceeded {
		fail(w, 504, "OCR timed out. Try a smaller scan.")
		return
	}
	if err != nil || !json.Valid(result) {
		log.Printf("OCR worker: %v %s", err, diagnostics.String())
		fail(w, 500, "Could not start the OCR worker. Check the server log and Python setup.")
		return
	}
	var response struct {
		Error string `json:"error"`
	}
	json.Unmarshal(result, &response)
	if response.Error != "" {
		fail(w, 422, response.Error)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Write(result)
}

func main() {
	root, err := os.Getwd()
	if err != nil {
		log.Fatal(err)
	}
	if filepath.Base(root) == "go" {
		root = filepath.Dir(root)
	}
	web := filepath.Join(root, "web")
	worker := filepath.Join(root, "python", "ocr.py")
	for _, required := range []string{filepath.Join(web, "index.html"), worker} {
		if _, err := os.Stat(required); err != nil {
			log.Fatalf("Run the server from the project root or its go folder: %v", err)
		}
	}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/ocr", func(w http.ResponseWriter, r *http.Request) {
		recognize(w, r, worker)
	})
	mux.Handle("GET /", http.FileServer(http.Dir(web)))
	port := os.Getenv("OCR_PORT")
	if port == "" {
		port = "8080"
	}
	server := &http.Server{Addr: "127.0.0.1:" + port, Handler: mux, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: time.Minute}
	log.Printf("Open http://%s", server.Addr)
	log.Fatal(server.ListenAndServe())
}
