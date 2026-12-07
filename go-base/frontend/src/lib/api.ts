// Client for the Go backend (proxied through Next's /api rewrite).

export interface Message {
    role: 'user' | 'assistant';
    content: string;
    uploads?: {
        name: string;
        mime: string;
        /** Base64-encoded file contents (data URL prefix stripped). */
        data: string;
    }[];
}

/** Session state the UI tracks and sends back so the model can follow the persona's rules. */
export interface TutorState {
    hints_used: number;
    failed_attempts: number;
    correct_answers: number;
    timed_out: boolean;
}

/** What the backend returns from /api/chat. */
export interface ChatReply {
    content: string;
    used_hint: boolean;
    success: boolean;
    /** True when the model posed a new question instead of judging an answer. */
    is_question: boolean;
    /** Seconds allowed to answer; 0 when the model gave no usable time. */
    time_seconds: number;
    /** The model's original time value, e.g. "45s". */
    time_raw: string;
    /** False when the model did not reply in JSON; the other fields are then defaults. */
    structured: boolean;
}

export const initialTutorState: TutorState = {
    hints_used: 0,
    failed_attempts: 0,
    correct_answers: 0,
    timed_out: false,
};

async function errorText(res: Response): Promise<string> {
    const text = (await res.text()).trim();
    return text || `Request failed with status ${res.status}`;
}

/** Retrieves the list of models the backend allows. */
export async function fetchModels(): Promise<string[]> {
    const res = await fetch('/api/models');
    if (!res.ok) throw new Error(await errorText(res));
    const data: { models?: string[] } = await res.json();
    return data.models ?? [];
}

/** Sends the conversation plus the current session state, and returns the structured reply. */
export async function sendChat(
    model: string,
    messages: Message[],
    state: TutorState,
): Promise<ChatReply> {
    const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, state }),
    });
    if (!res.ok) throw new Error(await errorText(res));
    return res.json();
}

// ---- Statistics ----

export type Outcome = 'correct' | 'timed_out' | 'out_of_tries' | 'out_of_points';

/** One finished question in the all-time history. */
export interface QuestionRecord {
    question: string;
    difficulty: string;
    hints: number;
    tries: number;
    time_seconds: number;
    correct: boolean;
    outcome: Outcome;
    /** ISO timestamp set by the server. */
    at: string;
}

/** One finished game on the leaderboard. */
export interface ScoreRecord {
    name: string;
    score: number;
    difficulty: string;
    questions: number;
    correct: number;
    at: string;
}

export interface Stats {
    /** Newest first. */
    questions: QuestionRecord[];
    /** Top scores, highest first. */
    leaderboard: ScoreRecord[];
}

/** Retrieves the all-time question history and the leaderboard. */
export async function fetchStats(): Promise<Stats> {
    const res = await fetch('/api/stats');
    if (!res.ok) throw new Error(await errorText(res));
    return res.json();
}

async function postJSON(url: string, body: unknown): Promise<void> {
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(await errorText(res));
}

/** Saves a finished question to the history. */
export function recordQuestion(q: Omit<QuestionRecord, 'at' | 'correct'>): Promise<void> {
    return postJSON('/api/stats/questions', q);
}

/** Saves a finished game's score to the leaderboard. */
export function recordScore(s: Omit<ScoreRecord, 'at'>): Promise<void> {
    return postJSON('/api/stats/scores', s);
}
