package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

// QuestionRecord is one finished question in the all-time history.
type QuestionRecord struct {
	Question    string    `json:"question"`
	Difficulty  string    `json:"difficulty"`
	Hints       int       `json:"hints"`
	Tries       int       `json:"tries"`
	TimeSeconds int       `json:"time_seconds"`
	Correct     bool      `json:"correct"`
	Outcome     string    `json:"outcome"` // correct | timed_out | out_of_tries | out_of_points
	At          time.Time `json:"at"`
}

// ScoreRecord is one finished game, for the leaderboard.
type ScoreRecord struct {
	Name       string    `json:"name"`
	Score      int       `json:"score"`
	Difficulty string    `json:"difficulty"`
	Questions  int       `json:"questions"`
	Correct    int       `json:"correct"`
	At         time.Time `json:"at"`
}

type statsData struct {
	Questions []QuestionRecord `json:"questions"`
	Scores    []ScoreRecord    `json:"scores"`
}

// StatsStore keeps question history and scores in a JSON file.
type StatsStore struct {
	mu   sync.Mutex
	path string
	data statsData
}

const leaderboardSize = 10

var (
	validDifficulties = []string{"easy", "medium", "hard"}
	validOutcomes     = []string{"correct", "timed_out", "out_of_tries", "out_of_points"}
)

// NewStatsStore loads the stats file; a missing file starts an empty store.
func NewStatsStore(path string) (*StatsStore, error) {
	s := &StatsStore{path: path}
	raw, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(raw, &s.data); err != nil {
		return nil, fmt.Errorf("parse %s: %w", path, err)
	}
	return s, nil
}

// save writes the file atomically (temp file + rename) so a crash mid-write
// never leaves a truncated stats file. Callers hold s.mu.
func (s *StatsStore) save() error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(s.path), ".stats-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(raw); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), s.path)
}

func (s *StatsStore) AddQuestion(q QuestionRecord) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Questions = append(s.data.Questions, q)
	if err := s.save(); err != nil {
		s.data.Questions = s.data.Questions[:len(s.data.Questions)-1]
		return err
	}
	return nil
}

func (s *StatsStore) AddScore(r ScoreRecord) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Scores = append(s.data.Scores, r)
	if err := s.save(); err != nil {
		s.data.Scores = s.data.Scores[:len(s.data.Scores)-1]
		return err
	}
	return nil
}

// Snapshot returns question history newest first and the top scores.
func (s *StatsStore) Snapshot() (questions []QuestionRecord, leaderboard []ScoreRecord) {
	s.mu.Lock()
	defer s.mu.Unlock()

	questions = slices.Clone(s.data.Questions)
	slices.Reverse(questions)

	leaderboard = slices.Clone(s.data.Scores)
	slices.SortStableFunc(leaderboard, func(a, b ScoreRecord) int {
		if a.Score != b.Score {
			return b.Score - a.Score
		}
		return a.At.Compare(b.At) // earlier score wins a tie
	})
	if len(leaderboard) > leaderboardSize {
		leaderboard = leaderboard[:leaderboardSize]
	}
	if questions == nil {
		questions = []QuestionRecord{}
	}
	if leaderboard == nil {
		leaderboard = []ScoreRecord{}
	}
	return questions, leaderboard
}

func truncate(s string, n int) string {
	s = strings.TrimSpace(s)
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}

func handleStats(store *StatsStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		questions, leaderboard := store.Snapshot()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"questions": questions, "leaderboard": leaderboard})
	}
}

func handleStatsQuestion(store *StatsStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var q QuestionRecord
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&q); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if !slices.Contains(validDifficulties, q.Difficulty) || !slices.Contains(validOutcomes, q.Outcome) ||
			q.Hints < 0 || q.Tries < 0 || q.TimeSeconds < 0 {
			http.Error(w, "invalid question record", http.StatusBadRequest)
			return
		}
		q.Question = truncate(q.Question, 500)
		q.Correct = q.Outcome == "correct"
		q.At = time.Now().UTC()

		if err := store.AddQuestion(q); err != nil {
			log.Printf("stats: save question: %v", err)
			http.Error(w, "failed to save", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func handleStatsScore(store *StatsStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var s ScoreRecord
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&s); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if !slices.Contains(validDifficulties, s.Difficulty) || s.Questions < 0 || s.Correct < 0 {
			http.Error(w, "invalid score record", http.StatusBadRequest)
			return
		}
		s.Name = truncate(s.Name, 40)
		if s.Name == "" {
			s.Name = "Anonymous"
		}
		s.Score = max(s.Score, 0)
		s.At = time.Now().UTC()

		if err := store.AddScore(s); err != nil {
			log.Printf("stats: save score: %v", err)
			http.Error(w, "failed to save", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
