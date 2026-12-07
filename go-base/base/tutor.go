package main

import (
	"encoding/json"
	"fmt"
	"log"
	"regexp"
	"strconv"
	"strings"
)

// rawTutorReply is the JSON shape the persona asks the model to reply with.
// The non-message fields are `any` because models are inconsistent about
// emitting them as strings, numbers or booleans.
type rawTutorReply struct {
	Message    string `json:"message"`
	UsedHint   any    `json:"used_hint"`
	Success    any    `json:"success"`
	IsQuestion any    `json:"is_question"`
	Time       any    `json:"time"`
}

// TutorReply is the normalized reply sent to the frontend.
type TutorReply struct {
	Content     string `json:"content"`
	UsedHint    bool   `json:"used_hint"`
	Success     bool   `json:"success"`
	IsQuestion  bool   `json:"is_question"`  // the model posed a new question rather than judging an answer
	TimeSeconds int    `json:"time_seconds"` // 0 when the model gave no usable time
	TimeRaw     string `json:"time_raw"`     // the model's original time value
	Structured  bool   `json:"structured"`   // false when the reply was not valid JSON
}

// TutorState is what the frontend reports back about the session so the
// model can follow the persona's rules (e.g. teach after 5 failed attempts).
type TutorState struct {
	HintsUsed      int  `json:"hints_used"`
	FailedAttempts int  `json:"failed_attempts"`
	CorrectAnswers int  `json:"correct_answers"`
	TimedOut       bool `json:"timed_out"`
}

// ParseTutorReply extracts the structured reply from the model's output.
// It tolerates markdown code fences and surrounding prose, and falls back
// to the raw content when the reply is not valid JSON.
func ParseTutorReply(content string) TutorReply {
	s := strings.TrimSpace(content)
	s = strings.TrimPrefix(s, "```json")
	s = strings.TrimPrefix(s, "```")
	s = strings.TrimSuffix(s, "```")
	s = strings.TrimSpace(s)

	// Narrow to the outermost {...} in case the model added text around it.
	if start, end := strings.Index(s, "{"), strings.LastIndex(s, "}"); start >= 0 && end > start {
		s = s[start : end+1]
	}

	var raw rawTutorReply
	if err := json.Unmarshal([]byte(s), &raw); err != nil || raw.Message == "" {
		log.Printf("model reply was not the expected JSON (%v); returning raw content", err)
		return TutorReply{Content: content}
	}

	timeRaw := ""
	if raw.Time != nil {
		timeRaw = strings.TrimSpace(fmt.Sprint(raw.Time))
	}
	return TutorReply{
		Content:     raw.Message,
		UsedHint:    toBool(raw.UsedHint),
		Success:     toBool(raw.Success),
		IsQuestion:  toBool(raw.IsQuestion),
		TimeSeconds: toSeconds(raw.Time),
		TimeRaw:     timeRaw,
		Structured:  true,
	}
}

// toBool accepts "1"/"0", 1/0, true/false, "true"/"yes" and similar.
func toBool(v any) bool {
	switch x := v.(type) {
	case bool:
		return x
	case float64:
		return x != 0
	case string:
		switch strings.ToLower(strings.TrimSpace(x)) {
		case "1", "true", "yes", "y":
			return true
		}
	}
	return false
}

var (
	clockRe = regexp.MustCompile(`^(\d+):(\d{1,2})$`)
	unitRe  = regexp.MustCompile(`(\d+(?:\.\d+)?)\s*(hours|hour|hrs|hr|h|minutes|minute|mins|min|m|seconds|second|secs|sec|s)?`)
)

// toSeconds turns values like 60, "45s", "2 minutes", "1m30s" or "1:30"
// into seconds. Bare numbers are treated as seconds. Returns 0 if unparseable.
func toSeconds(v any) int {
	switch x := v.(type) {
	case float64:
		return int(x)
	case string:
		s := strings.ToLower(strings.TrimSpace(x))
		if m := clockRe.FindStringSubmatch(s); m != nil {
			min, _ := strconv.Atoi(m[1])
			sec, _ := strconv.Atoi(m[2])
			return min*60 + sec
		}
		total := 0.0
		for _, m := range unitRe.FindAllStringSubmatch(s, -1) {
			n, _ := strconv.ParseFloat(m[1], 64)
			switch {
			case strings.HasPrefix(m[2], "h"):
				total += n * 3600
			case strings.HasPrefix(m[2], "m"):
				total += n * 60
			default:
				total += n
			}
		}
		return int(total)
	}
	return 0
}

// MaxFailedAttempts is how many wrong answers on one question end the game.
// It must match MAX_FAILED_ATTEMPTS in frontend/src/lib/game.ts.
const MaxFailedAttempts = 5

// WithTutorState appends a system note describing the session state so the
// model can apply the persona's rules. A nil state leaves messages unchanged.
func WithTutorState(state *TutorState, messages []ChatMessage) []ChatMessage {
	if state == nil {
		return messages
	}
	note := fmt.Sprintf(
		"Session state from the app: hints used on this question: %d; failed attempts on this question: %d of %d; correct answers so far: %d.",
		state.HintsUsed, state.FailedAttempts, MaxFailedAttempts, state.CorrectAnswers,
	)
	if state.TimedOut {
		note += " The student ran out of time on the previous question."
	}
	if state.FailedAttempts >= MaxFailedAttempts-1 {
		note += fmt.Sprintf(
			" If the student's latest answer is also wrong, that is failed attempt %d and the game ends:"+
				" mark it wrong and give your thorough explanation now (concept, full method on a similar example"+
				" with different numbers, where their attempts went wrong), stopping before the final step of their question.",
			MaxFailedAttempts,
		)
	}
	note += " Reminder: never reveal the correct answer, in any form."
	return append(messages, ChatMessage{Role: "system", Content: note})
}
