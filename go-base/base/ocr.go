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
	"unicode/utf8"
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

// textExts are uploads read as plain text instead of being OCR'd.
var textExts = map[string]bool{
	".md": true, ".markdown": true, ".txt": true, ".csv": true, ".json": true, ".tex": true,
}

// isTextUpload reports whether an upload is a text document (e.g. Markdown)
// whose bytes can be used as-is.
func isTextUpload(u UploadFile, data []byte) bool {
	mime := strings.ToLower(u.Mime)
	isText := strings.HasPrefix(mime, "text/") || textExts[strings.ToLower(filepath.Ext(u.Name))]
	return isText && utf8.Valid(data)
}

func ocrImage(path string) (string, error) {
	cmd := exec.Command("tesseract", path, "stdout", "-l", "eng")
	out, err := cmd.Output()

	if err != nil {
		if ee, ok := err.(*exec.ExitError); ok {
			msg := strings.TrimSpace(string(ee.Stderr))
			if strings.Contains(msg, "traineddata") {
				msg += " (install the English OCR data, e.g. `pacman -S tesseract-data-eng` or `apt install tesseract-ocr-eng`)"
			}
			return "", fmt.Errorf("tesseract failed: %s", msg)
		}
		return "", err
	}

	return strings.TrimSpace(string(out)), nil
}

// extractPDFText uses the PDF's embedded text when it has some, and only
// falls back to rendering pages and OCR-ing them for scanned PDFs.
func extractPDFText(path string) (string, error) {
	if out, err := exec.Command("pdftotext", "-layout", path, "-").Output(); err == nil {
		if text := strings.TrimSpace(string(out)); text != "" {
			return text, nil
		}
	}
	return ocrPDF(path)
}

func ocrPDF(path string) (string, error) {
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

		if isTextUpload(u, data) {
			results = append(results, ocrUploadResult{Name: u.Name, Text: strings.TrimSpace(string(data))})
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
	case "text/markdown":
		return ".md"
	}

	return ""
}
