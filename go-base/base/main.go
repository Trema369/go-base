package main

import (
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/joho/godotenv"
)

type Config struct {
	APIKey     string
	BaseURL    string
	Port       string
	PersonaDir string
	Problems   string
	StatsFile  string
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
		Problems:   os.Getenv("PROBLEMS_FILE"),
		StatsFile:  os.Getenv("STATS_FILE"),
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
	if cfg.StatsFile == "" {
		cfg.StatsFile = "data/stats.json"
	}
	if cfg.Problems == "" {
		cfg.Problems = "base/practice_problems.jsonl"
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

	// The problem reference rides along with the persona as part of the system prompt.
	problems := LoadProblems(cfg.Problems)
	if ref := ProblemsReference(problems); ref != "" {
		persona = strings.TrimSpace(persona + "\n\n" + ref)
		log.Printf("loaded %d reference problems from %s", len(problems), cfg.Problems)
	}

	stats, err := NewStatsStore(cfg.StatsFile)
	if err != nil {
		log.Fatalf("could not load stats: %v", err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/api/models", handleModels(client, models))
	mux.HandleFunc("/api/chat", handleChat(client, models, persona))
	mux.HandleFunc("/api/chat/stream", handleChatStream(client, models, persona))
	mux.HandleFunc("/api/stats", handleStats(stats))
	mux.HandleFunc("/api/stats/questions", handleStatsQuestion(stats))
	mux.HandleFunc("/api/stats/scores", handleStatsScore(stats))

	log.Printf("server starting on :%s", cfg.Port)
	if err := http.ListenAndServe(":"+cfg.Port, mux); err != nil {
		log.Fatal(err)
	}
}
