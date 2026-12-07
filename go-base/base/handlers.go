package main

import (
	"encoding/json"
	"log"
	"net/http"
	"slices"
	"strings"
)

// ClientMessage is a chat message as sent by the frontend. Uploads are
// per-message so each user message carries the files attached to it.
type ClientMessage struct {
	Role    string       `json:"role"`
	Content string       `json:"content"`
	Uploads []UploadFile `json:"uploads,omitempty"`
}

type ChatRequestBody struct {
	Model    string          `json:"model"`
	Messages []ClientMessage `json:"messages"`
	State    *TutorState     `json:"state,omitempty"`
}

// applyUploads runs OCR on uploads attached to user messages and appends the
// extracted text to that message's content.
func applyUploads(body *ChatRequestBody) {
	for i := range body.Messages {
		m := &body.Messages[i]
		if m.Role != "user" || len(m.Uploads) == 0 {
			continue
		}
		var sb strings.Builder
		sb.WriteString(m.Content)
		for _, r := range extractUploads(m.Uploads) {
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
		m.Content = sb.String()
	}
}

// toChatMessages strips per-message uploads, producing the messages sent
// upstream to the model API.
func toChatMessages(msgs []ClientMessage) []ChatMessage {
	out := make([]ChatMessage, len(msgs))
	for i, m := range msgs {
		out[i] = ChatMessage{Role: m.Role, Content: m.Content}
	}
	return out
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
		messages := WithTutorState(body.State, PrependPersona(persona, toChatMessages(body.Messages)))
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

		if err := client.ChatStream(body.Model, PrependPersona(persona, toChatMessages(body.Messages)), w); err != nil {
			log.Printf("stream error: %v", err)
		}
	}
}
