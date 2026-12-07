package main

import (
	"encoding/json"
	"log"
	"net/http"
	"slices"
	"strings"
)

type ChatRequestBody struct {
	Model    string        `json:"model"`
	Messages []ChatMessage `json:"messages"`
	State    *TutorState   `json:"state,omitempty"`
	Uploads  []UploadFile  `json:"uploads"`
}

func applyUploads(body *ChatRequestBody) {
	if len(body.Uploads) == 0 {
		return
	}

	for i := len(body.Messages) - 1; i >= 0; i-- {
		if body.Messages[i].Role == "user" {
			var sb strings.Builder
			sb.WriteString(body.Messages[i].Content)

			for _, r := range extractUploads(body.Uploads) {
				sb.WriteString("\n\n[Text extracted from ")
				sb.WriteString(r.Name)
				sb.WriteString("]\n")

				if r.Err != nil {
					sb.WriteString("(OCR failed: ")
					sb.WriteString(r.Err.Error())
					sb.WriteString(")")
				} else {
					sb.WriteString(r.Text)
				}
			}

			body.Messages[i].Content = sb.String()
			return
		}
	}
}

func handleModels(client *CaimexClient, allowedModels []string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"models": allowedModels})
	}
}

func handleChat(client *CaimexClient, allowedModels []string, persona string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		var body ChatRequestBody
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}

		if body.Model == "" || len(body.Messages) == 0 {
			http.Error(w, "model and messages are required", http.StatusBadRequest)
			return
		}

		if !slices.Contains(allowedModels, body.Model) {
			http.Error(w, "model not allowed", http.StatusForbidden)
			return
		}

		applyUploads(&body)
		messages := WithTutorState(body.State, PrependPersona(persona, body.Messages))
		reply, err := client.Chat(body.Model, messages)

		if err != nil {
			log.Printf("chat error: %v", err)
			http.Error(w, "failed to get response from model", http.StatusBadGateway)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(reply)
	}
}

func handleChatStream(client *CaimexClient, allowedModels []string, persona string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		var body ChatRequestBody
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}

		if body.Model == "" || len(body.Messages) == 0 {
			http.Error(w, "model and messages are required", http.StatusBadRequest)
			return
		}

		if !slices.Contains(allowedModels, body.Model) {
			http.Error(w, "model not allowed", http.StatusForbidden)
			return
		}

		applyUploads(&body)

		if err := client.ChatStream(body.Model, PrependPersona(persona, body.Messages), w); err != nil {
			log.Printf("stream error: %v", err)
		}
	}
}
