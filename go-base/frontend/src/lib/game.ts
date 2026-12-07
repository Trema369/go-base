// Game rules: difficulty, points, and the result overlay state.
// All transitions live in gameReducer so the rules are in one place.

import { initialTutorState, type ChatReply, type TutorState } from '@/lib/api';

export type Difficulty = 'easy' | 'medium' | 'hard';

/** Tune points here. */
export const DIFFICULTY_CONFIG: Record<
    Difficulty,
    { label: string; startingPoints: number; correct: number; wrong: number }
> = {
    easy: { label: 'Easy', startingPoints: 50, correct: 10, wrong: 5 },
    medium: { label: 'Medium', startingPoints: 40, correct: 15, wrong: 10 },
    hard: { label: 'Hard', startingPoints: 30, correct: 20, wrong: 15 },
};

/**
 * Wrong answers allowed on one question; reaching it is game over. Must match
 * MaxFailedAttempts in base/tutor.go, which tells the model when to explain.
 */
export const MAX_FAILED_ATTEMPTS = 5;

/** null = overlay hidden. */
export type GameResult = 'success' | 'failed' | 'gameover' | null;

export interface GameState {
    /** null = still on the difficulty selection screen. */
    difficulty: Difficulty | null;
    points: number;
    /** Counters sent to the backend with each message. */
    tutor: TutorState;
    /** Answers given on the current question, right or wrong (for stats). */
    attempts: number;
    /** Seconds left to answer; null when no timer is running. */
    timeLeft: number | null;
    /** Seconds the current timer started with, for the progress bar. */
    timeTotal: number;
    result: GameResult;
    /** Game over was dismissed: the chat stays readable until a new game starts. */
    finished: boolean;
}

export type GameAction =
    | { type: 'SELECT_DIFFICULTY'; difficulty: Difficulty }
    | { type: 'ANSWER_CORRECT' }
    | { type: 'ANSWER_WRONG' }
    | { type: 'USE_HINT' }
    | { type: 'TIME_UP' }
    | { type: 'TICK' }
    | { type: 'START_TIMER'; seconds: number }
    | { type: 'STOP_TIMER' }
    /** A model reply arrived; mapped onto the actions above. */
    | { type: 'REPLY'; reply: ChatReply }
    /** The overlay was closed: next challenge, or end of game on game over. */
    | { type: 'DISMISS_RESULT' }
    /** After game over: start a fresh game at the same difficulty. */
    | { type: 'NEXT_GAME' }
    | { type: 'RESET' };

export const initialGameState: GameState = {
    difficulty: null,
    points: 0,
    tutor: initialTutorState,
    attempts: 0,
    timeLeft: null,
    timeTotal: 0,
    result: null,
    finished: false,
};

/** Game over wins over any other result; otherwise the newest result shows. */
function withResult(state: GameState, result: Exclude<GameResult, null>): GameState {
    if (state.result === 'gameover') return state;
    return { ...state, result, timeLeft: null };
}

/**
 * Turns a model reply into game actions, using the same rules the tutor
 * counters always used: a hint is a hint, a success is a correct answer, and
 * anything that is neither (and not a new question) is a wrong answer.
 */
function actionsForReply(reply: ChatReply): GameAction[] {
    if (!reply.structured) return [];
    const actions: GameAction[] = [];
    if (reply.used_hint) actions.push({ type: 'USE_HINT' });
    if (reply.success) actions.push({ type: 'ANSWER_CORRECT' });
    else if (!reply.used_hint && !reply.is_question) actions.push({ type: 'ANSWER_WRONG' });
    if (reply.time_seconds > 0) actions.push({ type: 'START_TIMER', seconds: reply.time_seconds });
    return actions;
}

export function gameReducer(state: GameState, action: GameAction): GameState {
    switch (action.type) {
        case 'SELECT_DIFFICULTY':
            return {
                ...initialGameState,
                difficulty: action.difficulty,
                points: DIFFICULTY_CONFIG[action.difficulty].startingPoints,
            };

        case 'ANSWER_CORRECT': {
            if (!state.difficulty) return state;
            const next = {
                ...state,
                attempts: state.attempts + 1,
                points: state.points + DIFFICULTY_CONFIG[state.difficulty].correct,
                tutor: {
                    ...state.tutor,
                    correct_answers: state.tutor.correct_answers + 1,
                    failed_attempts: 0,
                },
            };
            return withResult(next, 'success');
        }

        case 'ANSWER_WRONG': {
            if (!state.difficulty) return state;
            const next = {
                ...state,
                attempts: state.attempts + 1,
                points: state.points - DIFFICULTY_CONFIG[state.difficulty].wrong,
                tutor: { ...state.tutor, failed_attempts: state.tutor.failed_attempts + 1 },
            };
            const outOfAttempts = next.tutor.failed_attempts >= MAX_FAILED_ATTEMPTS;
            return outOfAttempts || next.points <= 0 ? withResult(next, 'gameover') : next;
        }

        case 'USE_HINT':
            return { ...state, tutor: { ...state.tutor, hints_used: state.tutor.hints_used + 1 } };

        case 'TIME_UP':
            // The only way to fail a challenge. timed_out is reported to the model with the next message.
            return withResult({ ...state, tutor: { ...state.tutor, timed_out: true } }, 'failed');

        case 'TICK':
            if (state.timeLeft === null || state.result) return state;
            return state.timeLeft <= 1
                ? gameReducer(state, { type: 'TIME_UP' })
                : { ...state, timeLeft: state.timeLeft - 1 };

        case 'START_TIMER':
            // No new clock while an overlay is showing or after the game ended.
            return state.result || state.finished
                ? state
                : { ...state, timeLeft: action.seconds, timeTotal: action.seconds };

        case 'STOP_TIMER':
            return { ...state, timeLeft: null };

        case 'REPLY': {
            // Any pending timeout has now been reported to the model.
            const cleared = { ...state, tutor: { ...state.tutor, timed_out: false } };
            return actionsForReply(action.reply).reduce(gameReducer, cleared);
        }

        case 'DISMISS_RESULT':
            // Keep the chat (with the tutor's explanation) readable; RESET starts over.
            if (state.result === 'gameover') return { ...state, result: null, timeLeft: null, finished: true };
            // Next challenge: points and correct answers carry over, per-challenge counters reset.
            return {
                ...state,
                result: null,
                timeLeft: null,
                attempts: 0,
                tutor: { ...state.tutor, hints_used: 0, failed_attempts: 0 },
            };

        case 'NEXT_GAME':
            return state.difficulty
                ? gameReducer(state, { type: 'SELECT_DIFFICULTY', difficulty: state.difficulty })
                : state;

        case 'RESET':
            return initialGameState;
    }
}
