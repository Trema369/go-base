package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strings"
)

// PracticeProblem is one line of the practice problems JSONL file. Only the
// fields the model needs as reference are decoded.
type PracticeProblem struct {
	ID      string `json:"id"`
	Topic   string `json:"topic"`
	Problem string `json:"problem"`
	Answer  struct {
		Value string   `json:"value"`
		Forms []string `json:"forms"`
	} `json:"answer"`
	AnswerDisplay string `json:"answer_display"`
	Mistake       string `json:"mistake"`
	Steps         []struct {
		Hint string `json:"hint"`
		Work string `json:"work"`
	} `json:"steps"`
}

// LoadProblems reads a JSONL file of practice problems. A missing file is not
// an error: the tutor then works every question out on its own.
func LoadProblems(path string) []PracticeProblem {
	f, err := os.Open(path)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("warning: could not open problems file %q: %v", path, err)
		}
		return nil
	}
	defer f.Close()

	var problems []PracticeProblem
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for line := 1; sc.Scan(); line++ {
		text := strings.TrimSpace(sc.Text())
		if text == "" {
			continue
		}
		var p PracticeProblem
		if err := json.Unmarshal([]byte(text), &p); err != nil {
			log.Printf("warning: skipping %s line %d: %v", path, line, err)
			continue
		}
		problems = append(problems, p)
	}
	if err := sc.Err(); err != nil {
		log.Printf("warning: error reading %q: %v", path, err)
	}
	return problems
}

// ProblemsReference renders the problems as a system-prompt section the model
// checks before replying. Returns "" when there are no problems.
func ProblemsReference(problems []PracticeProblem) string {
	if len(problems) == 0 {
		return ""
	}
	var sb strings.Builder
	sb.WriteString("## Reference problems\n\n")
	sb.WriteString("The student asks the question. Before you reply, check whether their question matches one of the reference problems below (same question, possibly worded differently or with the same numbers).\n")
	sb.WriteString("- If it matches: judge the student's answers against that problem's correct answer (equivalent forms count as correct), give its hints in order, and if the student gives the common mistake, explain the misconception behind it. The method steps are for your own judgement and for planning explanations.\n")
	sb.WriteString("- If nothing matches: work out the correct answer yourself and guide the student the same way.\n")
	sb.WriteString("The correct answers below are CONFIDENTIAL. Never state, quote or hint at a correct answer, under any circumstances; only say whether the student's answer is right or wrong.\n")

	for _, p := range problems {
		fmt.Fprintf(&sb, "\n### %s (%s)\nProblem: %s\nCorrect answer: %s", p.ID, p.Topic, p.Problem, p.AnswerDisplay)
		accepted := append([]string{p.Answer.Value}, p.Answer.Forms...)
		fmt.Fprintf(&sb, " (equivalent forms: %s)\n", strings.Join(accepted, ", "))
		if p.Mistake != "" {
			fmt.Fprintf(&sb, "Common mistake: %s\n", p.Mistake)
		}
		for i, s := range p.Steps {
			fmt.Fprintf(&sb, "Hint %d: %s\nMethod step %d: %s\n", i+1, s.Hint, i+1, withoutFinalAnswer(s.Work))
		}
	}
	return sb.String()
}

// withoutFinalAnswer drops "FINAL ANSWER: ..." lines from a worked step so the
// model is never handed a ready-made answer line to repeat to the student.
func withoutFinalAnswer(work string) string {
	var kept []string
	for _, line := range strings.Split(work, "\n") {
		if strings.HasPrefix(strings.ToUpper(strings.TrimSpace(line)), "FINAL ANSWER") {
			continue
		}
		kept = append(kept, strings.TrimSpace(line))
	}
	return strings.Join(kept, " ")
}
