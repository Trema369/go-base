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

/**
 * Returns the next session state after a reply arrives.
 * A failed attempt is counted only when the model judged an answer: not a
 * hint, not a new question, and not a success. A correct answer resets the
 * failed-attempt count.
 */
export function applyReply(state: TutorState, reply: ChatReply): TutorState {
    // Whatever timeout was pending has now been reported to the model.
    const next = { ...state, timed_out: false };
    if (!reply.structured) return next;

    if (reply.used_hint) next.hints_used += 1;

    if (reply.success) {
        next.correct_answers += 1;
        next.failed_attempts = 0;
    } else if (!reply.used_hint && !reply.is_question) {
        next.failed_attempts += 1;
    }
    return next;
}
