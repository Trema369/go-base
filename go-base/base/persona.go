package main

import (
	"log"
	"os"
	"path/filepath"
	"strings"
)

// LoadPersona reads all .md files from the given directory and concatenates
// them into a single system prompt. Returns "" if the directory doesn't exist
// or contains no .md files.
func LoadPersona(dir string) string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return ""
		}
		log.Printf("warning: could not read persona dir %q: %v", dir, err)
		return ""
	}

	var parts []string
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".md") {
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			log.Printf("warning: could not read %s: %v", e.Name(), err)
			continue
		}
		content := strings.TrimSpace(string(data))
		if content != "" {
			parts = append(parts, content)
		}
	}

	return strings.Join(parts, "\n\n")
}

// PrependPersona returns messages with a system message prepended if persona
// is non-empty. If persona is empty, returns messages unchanged.
func PrependPersona(persona string, messages []ChatMessage) []ChatMessage {
	if persona == "" {
		return messages
	}
	full := make([]ChatMessage, 0, len(messages)+1)
	full = append(full, ChatMessage{Role: "system", Content: persona})
	full = append(full, messages...)
	return full
}
