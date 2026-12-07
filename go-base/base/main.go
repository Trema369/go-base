package main

import (
	"log"
	"net/http"
	"os"

	"github.com/joho/godotenv"
)

type Config struct {
	APIKey     string
	BaseURL    string
	Port       string
	PersonaDir string
}

func loadConfig() Config {
	if err := godotenv.Load(); err != nil {
		log.Println("no .env file found, using environment variables")
	}

	cfg := Config{
		APIKey:     os.Getenv("CAIMEX_API_KEY"),
		BaseURL:    os.Getenv("CAIMEX_BASE_URL"),
		Port:       os.Getenv("PORT"),
		PersonaDir: os.Getenv("PERSONA_DIR"),
	}

	if cfg.APIKey == "" {
		log.Fatal("CAIMEX_API_KEY is not set")
	}
	if cfg.BaseURL == "" {
		cfg.BaseURL = "https://api.caimex.ai/v1"
	}
	if cfg.Port == "" {
		cfg.Port = "8080"
	}
	if cfg.PersonaDir == "" {
		cfg.PersonaDir = "personas"
	}

	return cfg
}

func main() {
	cfg := loadConfig()
	client := NewCaimexClient(cfg.BaseURL, cfg.APIKey)

	// Fetch allowed models at startup; fall back to defaults
	models, err := client.ListModels()
	if err != nil {
		log.Printf("could not fetch models: %v — using defaults", err)
		models = []string{"caimex/auto"}
	}
	log.Printf("allowed models: %v", models)

	persona := LoadPersona(cfg.PersonaDir)
	if persona != "" {
		log.Printf("loaded persona from %s (%d bytes)", cfg.PersonaDir, len(persona))
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/api/models", handleModels(client, models))
	mux.HandleFunc("/api/chat", handleChat(client, models, persona))
	mux.HandleFunc("/api/chat/stream", handleChatStream(client, models, persona))

	log.Printf("server starting on :%s", cfg.Port)
	if err := http.ListenAndServe(":"+cfg.Port, mux); err != nil {
		log.Fatal(err)
	}
}
