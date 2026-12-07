package main

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
)

type UploadFile struct {
	Name string `json:"name"`
	Mime string `json:"mime"`
	Data string `json:"data"`
}

type ocrUploadResult struct {
	Name string
	Text string
	Err  error
}

func extractText(path string) (string, error) {
	if strings.EqualFold(filepath.Ext(path), ".pdf") {
		return extractPDFText(path)
	}

	return ocrImage(path)
}

func ocrImage(path string) (string, error) {
	cmd := exec.Command("tesseract", path, "stdout", "-l", "eng")
	out, err := cmd.Output()

	if err != nil {
		if ee, ok := err.(*exec.ExitError); ok {
			return "", fmt.Errorf("tesseract failed: %s", strings.TrimSpace(string(ee.Stderr)))
		}
		return "", err
	}

	return strings.TrimSpace(string(out)), nil
}

func extractPDFText(path string) (string, error) {
	dir, err := os.MkdirTemp("", "go-base-ocr-pdf-*")

	if err != nil {
		return "", err
	}

	defer os.RemoveAll(dir)

	prefix := filepath.Join(dir, "page")
	cmd := exec.Command("pdftoppm", "-r", "300", "-png", path, prefix)

	if out, err := cmd.CombinedOutput(); err != nil {
		return "", fmt.Errorf("pdftoppm failed: %w: %s", err, out)
	}

	pages, err := filepath.Glob(prefix + "-*.png")
	if err != nil || len(pages) == 0 {
		return "", fmt.Errorf("pdftoppm produced no pages")
	}

	var texts []string
	for _, p := range pages {
		t, err := ocrImage(p)
		if err != nil {
			return "", fmt.Errorf("ocr %s: %w", filepath.Base(p), err)
		}
		texts = append(texts, t)
	}

	return strings.Join(texts, "\n\n"), nil
}

var ocrCache sync.Map // [32]byte -> string

func extractUploads(uploads []UploadFile) []ocrUploadResult {
	results := make([]ocrUploadResult, 0, len(uploads))
	for _, u := range uploads {
		data, err := decodeUploadData(u.Data)
		if err != nil {
			results = append(results, ocrUploadResult{Name: u.Name, Err: fmt.Errorf("invalid base64: %w", err)})
			continue
		}

		key := sha256.Sum256(data)
		if cached, ok := ocrCache.Load(key); ok {
			results = append(results, ocrUploadResult{Name: u.Name, Text: cached.(string)})
			continue
		}

		tmp, err := os.CreateTemp("", "go-base-ocr-*"+extForUpload(u))
		if err != nil {
			results = append(results, ocrUploadResult{Name: u.Name, Err: err})
			continue
		}

		name := tmp.Name()
		if _, err := tmp.Write(data); err != nil {
			tmp.Close()
			os.Remove(name)
			results = append(results, ocrUploadResult{Name: u.Name, Err: err})
			continue
		}

		tmp.Close()

		text, ocrErr := extractText(name)
		os.Remove(name)
		if ocrErr == nil {
			ocrCache.Store(key, text)
		}
		results = append(results, ocrUploadResult{Name: u.Name, Text: text, Err: ocrErr})
	}
	return results
}

func decodeUploadData(s string) ([]byte, error) {
	if i := strings.Index(s, ","); strings.HasPrefix(s, "data:") && i >= 0 {
		s = s[i+1:]
	}

	return base64.StdEncoding.DecodeString(s)
}

func extForUpload(u UploadFile) string {
	if i := strings.LastIndex(u.Name, "."); i >= 0 && i < len(u.Name)-1 {
		if ext := u.Name[i:]; len(ext) <= 10 {
			return ext
		}
	}

	switch strings.ToLower(u.Mime) {
	case "image/png":
		return ".png"
	case "image/jpeg":
		return ".jpg"
	case "image/webp":
		return ".webp"
	case "image/gif":
		return ".gif"
	case "application/pdf":
		return ".pdf"
	case "text/plain":
		return ".txt"
	}

	return ""
}
