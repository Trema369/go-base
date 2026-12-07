"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { useFileUpload } from "@ark-ui/react/file-upload";
import { FileText, Paperclip, SendHorizonal, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  FileUploadItem,
  FileUploadItemDeleteTrigger,
  FileUploadItemGroup,
  FileUploadItemName,
  FileUploadItemPreview,
  FileUploadItemPreviewImage,
  FileUploadRootProvider,
  FileUploadTrigger,
} from "@/components/ui/file-upload";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ResultOverlay } from "@/components/result-overlay";
import { StatsView } from "@/components/stats-view";
import {
  fetchModels,
  recordQuestion,
  recordScore,
  sendChat,
  type Outcome,
} from "@/lib/api";
import {
  DIFFICULTY_CONFIG,
  MAX_FAILED_ATTEMPTS,
  gameReducer,
  initialGameState,
  type Difficulty,
} from "@/lib/game";

interface Upload {
  name: string;
  mime: string;
  /** Base64 file contents, data URL prefix stripped. */
  data: string;
}

interface Message {
  role: "user" | "assistant";
  content: string;
  uploads: Upload[];
  /** Local error notice: shown, but never sent to the model. */
  error?: boolean;
  /** Marks the start of a new game in the chat; earlier messages aren't sent to the model. */
  divider?: boolean;
}

/** Images, PDFs and Markdown/text. Extensions cover browsers that give .md files no MIME type. */
const ACCEPTED_FILES = {
  "image/*": [],
  "application/pdf": [".pdf"],
  "text/markdown": [".md", ".markdown"],
  "text/plain": [".txt"],
};

const EXAMPLES = ["Solve 4x + 14 = 126", "Work out 0.5 x 0.5", "What is the value of (15 - 3 * 2) + 24 / 4?",
  "If 4x - 5 = 2(x + 6), what is the value of x?",
  "What is the area of a circle with a radius of 7 cm? (Use π ≈ 3.14)",
  "A bag contains 3 red marbles and 5 blue marbles. What is the probability of randomly picking a red marble?"];

function readUpload(file: File): Promise<Upload> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      resolve({
        name: file.name,
        mime: file.type,
        data: dataUrl.slice(dataUrl.indexOf(",") + 1),
      });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Files waiting in the input box, with a small preview and a remove button. */
function PendingAttachments({ files }: { files: File[] }) {
  if (files.length === 0) return null;
  return (
    <FileUploadItemGroup className="flex flex-wrap gap-2 px-1 pt-1">
      {files.map((file, i) => {
        const isImage = file.type.startsWith("image/");
        return (
          <FileUploadItem
            key={`${file.name}-${i}`}
            file={file}
            className="group/chip h-11 max-w-48 items-center gap-2 rounded-lg border bg-muted/40 pr-2.5"
          >
            <FileUploadItemPreview
              type={isImage ? "image/*" : ".*"}
              className="size-11 rounded-l-lg rounded-r-none"
            >
              {isImage ? <FileUploadItemPreviewImage /> : <FileText />}
            </FileUploadItemPreview>
            <FileUploadItemName className="text-xs font-normal" />
            <FileUploadItemDeleteTrigger
              aria-label={`Remove ${file.name}`}
              className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border bg-background text-muted-foreground opacity-0 shadow-sm transition-opacity group-hover/chip:opacity-100 hover:text-foreground focus-visible:opacity-100"
            >
              <XIcon className="size-3" />
            </FileUploadItemDeleteTrigger>
          </FileUploadItem>
        );
      })}
    </FileUploadItemGroup>
  );
}

/** Attachments shown on a sent message. */
function SentAttachments({ uploads }: { uploads: Upload[] }) {
  if (uploads.length === 0) return null;
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {uploads.map((u, i) =>
        u.mime.startsWith("image/") ? (
          // eslint-disable-next-line @next/next/no-img-element -- local data URL, nothing to optimise
          <img
            key={i}
            src={`data:${u.mime};base64,${u.data}`}
            alt={u.name}
            className="h-24 max-w-48 rounded-xl border object-cover"
          />
        ) : (
          <div
            key={i}
            className="flex h-9 max-w-48 items-center gap-2 rounded-lg border bg-background px-2.5 text-xs text-muted-foreground"
          >
            <FileText className="size-4 shrink-0" />
            <span className="truncate">{u.name}</span>
          </div>
        ),
      )}
    </div>
  );
}

/** One status-line item: a plain text label next to its value. */
function Stat({
  label,
  value,
  className,
}: {
  label: string;
  value: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("whitespace-nowrap", className)}>
      {label}{" "}
      <span className="font-medium tabular-nums text-foreground">{value}</span>
    </span>
  );
}

export default function Home() {
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState("caimex/auto");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [game, dispatch] = useReducer(gameReducer, initialGameState);
  const {
    tutor,
    attempts,
    timeLeft,
    timeTotal,
    result,
    difficulty,
    points,
    finished,
  } = game;
  const [view, setView] = useState<"game" | "stats">("game");
  const [playerName, setPlayerName] = useState("");
  const fileUpload = useFileUpload({ accept: ACCEPTED_FILES, maxFiles: 24 });
  const files = fileUpload.acceptedFiles;
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // False once the user scrolls up to read older messages, so new ones don't yank them down.
  const stickToBottom = useRef(true);
  // Stats bookkeeping for the current question and game.
  const question = useRef<{ text: string; startedAt: number } | null>(null);
  const recordedResult = useRef(false);
  const gameTally = useRef({ questions: 0, correct: 0, scoreSaved: false });

  useEffect(() => {
    fetchModels()
      .then((list) => {
        if (list.length) {
          setModels(list);
          setSelectedModel(list[0]);
        }
      })
      .catch(() => setModels(["caimex/auto"]));
  }, []);

  // Count down once per second; the reducer handles hitting 0 (TIME_UP).
  useEffect(() => {
    if (timeLeft === null || result) return;
    const id = setTimeout(() => dispatch({ type: "TICK" }), 1000);
    return () => clearTimeout(id);
  }, [timeLeft, result]);

  // When a question ends (any overlay appears), save it to the history; on game
  // over, also save the score. Runs once per result.
  useEffect(() => {
    if (!result) {
      recordedResult.current = false;
      return;
    }
    if (recordedResult.current || !difficulty) return;
    recordedResult.current = true;

    if (question.current) {
      const outcome: Outcome =
        result === "success"
          ? "correct"
          : result === "failed"
            ? "timed_out"
            : tutor.failed_attempts >= MAX_FAILED_ATTEMPTS
              ? "out_of_tries"
              : "out_of_points";
      recordQuestion({
        question: question.current.text,
        difficulty,
        hints: tutor.hints_used,
        tries: attempts,
        time_seconds: Math.round(
          (Date.now() - question.current.startedAt) / 1000,
        ),
        outcome,
      }).catch((err) => console.error("could not save question stats", err));
      gameTally.current.questions += 1;
      if (outcome === "correct") gameTally.current.correct += 1;
      question.current = null;
    }

    if (result === "gameover") saveScore();
    // saveScore only reads refs and the values listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, difficulty, tutor, attempts]);

  useEffect(() => {
    if (stickToBottom.current) {
      scrollRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, loading]);

  function handleListScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    stickToBottom.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  /** Saves the current game's score once, if any question was finished. */
  function saveScore() {
    const tally = gameTally.current;
    if (!difficulty || tally.scoreSaved || tally.questions === 0) return;
    tally.scoreSaved = true;
    recordScore({
      name: playerName.trim() || "Anonymous",
      score: Math.max(points, 0),
      difficulty,
      questions: tally.questions,
      correct: tally.correct,
    }).catch((err) => console.error("could not save score", err));
  }

  function newGame() {
    saveScore(); // leaving a game early still counts on the leaderboard
    gameTally.current = { questions: 0, correct: 0, scoreSaved: false };
    question.current = null;
    setMessages([]);
    setInput("");
    fileUpload.clearFiles();
    dispatch({ type: "RESET" });
  }

  async function sendMessage() {
    const text = input.trim();
    if ((!text && files.length === 0) || loading || !difficulty || result)
      return;

    let uploads: Upload[];
    try {
      uploads = await Promise.all(files.map(readUpload));
    } catch {
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          content: "Couldn't read one of the attached files.",
          uploads: [],
          error: true,
        },
      ]);
      return;
    }

    // The first message of a challenge is the question: start its clock.
    if (!question.current) {
      question.current = {
        text: text || uploads.map((u) => u.name).join(", "),
        startedAt: Date.now(),
      };
    }

    // After game over, a new message starts a new game at the same difficulty.
    // The previous game's score was already saved when it ended.
    let tutorState = tutor;
    let previous = messages;
    if (finished) {
      dispatch({ type: "NEXT_GAME" });
      tutorState = gameReducer(game, { type: "NEXT_GAME" }).tutor;
      gameTally.current = { questions: 0, correct: 0, scoreSaved: false };
      previous = [
        ...messages,
        { role: "assistant", content: "New game", uploads: [], divider: true },
      ];
    }

    const userMsg: Message = { role: "user", content: text, uploads };
    const updated = [...previous, userMsg];
    setMessages(updated);
    setInput("");
    fileUpload.clearFiles();
    setLoading(true);
    stickToBottom.current = true; // always follow your own message
    dispatch({ type: "STOP_TIMER" }); // the student answered, so stop the clock

    try {
      // Only this game's messages go to the model.
      const gameStart = updated.findLastIndex((m) => m.divider) + 1;
      const history = updated
        .slice(gameStart)
        .filter((m) => !m.error)
        .map(({ role, content, uploads }) => ({ role, content, uploads }));
      const reply = await sendChat(selectedModel, history, tutorState);
      setMessages([
        ...updated,
        { role: "assistant", content: reply.content, uploads: [] },
      ]);
      dispatch({ type: "REPLY", reply });
    } catch (err) {
      setMessages([
        ...updated,
        {
          role: "assistant",
          content: err instanceof Error ? err.message : "Something went wrong",
          uploads: [],
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  if (view === "stats") {
    return <StatsView onBack={() => setView("game")} />;
  }

  if (!difficulty) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center bg-background p-4">
        <div className="flex w-full max-w-lg flex-col items-center gap-8 text-center">
          <div className="flex flex-col items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">
              Maths Tutor
            </h1>
          </div>
          <Input
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            placeholder="Your name"
            maxLength={40}
            className="max-w-xs text-center"
          />
          <div className="grid w-full gap-3 sm:grid-cols-3">
            {(Object.keys(DIFFICULTY_CONFIG) as Difficulty[]).map((d) => {
              const c = DIFFICULTY_CONFIG[d];
              return (
                <Button
                  key={d}
                  variant="outline"
                  className="h-auto flex-col gap-1 rounded-xl p-4 text-left hover:border-foreground/30 text-base font-medium inline-flex items-center justify-center"
                  onClick={() =>
                    dispatch({ type: "SELECT_DIFFICULTY", difficulty: d })
                  }
                >
                  {c.label}
                </Button>
              );
            })}
          </div>
          <Button
            variant="link"
            className="text-muted-foreground"
            onClick={() => setView("stats")}
          >
            Statistics
          </Button>
        </div>
      </main>
    );
  }

  const lowTime = timeLeft !== null && timeLeft <= 10;
  const timePct =
    timeLeft !== null && timeTotal > 0 ? (timeLeft / timeTotal) * 100 : 0;
  const canSend = !loading && (input.trim() !== "" || files.length > 0);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      {/* Top bar: pinned */}
      <header className="shrink-0 border-b">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
          <span className="truncate font-semibold tracking-tight">
            Maths Tutor
          </span>
          <div className="flex items-center gap-1.5">
            <Select
              value={selectedModel}
              onValueChange={(v) => v && setSelectedModel(v)}
            >
              <SelectTrigger
                className="h-8 w-[170px] text-xs"
                aria-label="Model"
              >
                <SelectValue placeholder="Select model" />
              </SelectTrigger>
              <SelectContent>
                {models.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="ghost" size="sm" onClick={() => setView("stats")}>
              Statistics
            </Button>
            <Button variant="ghost" size="sm" onClick={newGame}>
              New game
            </Button>
          </div>
        </div>

        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-5 gap-y-1 px-4 pb-2.5 text-xs text-muted-foreground">
          <Stat
            label="Difficulty"
            value={DIFFICULTY_CONFIG[difficulty].label}
          />
          <Stat label="Points" value={points} />
          <Stat label="Correct" value={tutor.correct_answers} />
          <Stat label="Hints" value={tutor.hints_used} />
          <Stat
            label="Wrong"
            value={`${tutor.failed_attempts}/${MAX_FAILED_ATTEMPTS}`}
            className={cn(
              tutor.failed_attempts >= MAX_FAILED_ATTEMPTS - 2 &&
                "text-destructive [&>span]:text-destructive",
            )}
          />
          {timeLeft !== null && (
            <Stat
              label="Time left"
              value={`${timeLeft}s`}
              className={cn(
                "ml-auto",
                lowTime && "text-destructive [&>span]:text-destructive",
              )}
            />
          )}
        </div>

        {/* Timer bar: always rendered so the header height never jumps */}
        <div className="h-0.5 bg-transparent">
          <div
            className={cn(
              "h-full transition-[width] duration-1000 ease-linear",
              lowTime ? "bg-destructive" : "bg-foreground/70",
            )}
            style={{ width: `${timePct}%` }}
          />
        </div>
      </header>

      {/* Messages: the only scrolling region */}
      <div
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={handleListScroll}
      >
        <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
          {messages.length === 0 && !loading && (
            <div className="flex flex-col items-center gap-4 py-20 text-center">
              <p className="text-sm font-medium">
                Ask a question to begin
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setInput(ex)}
                    className="rounded-full border px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, i) =>
            msg.divider ? (
              <div
                key={i}
                className="flex items-center gap-3 text-xs text-muted-foreground"
              >
                <div className="h-px flex-1 bg-border" />
                {msg.content}
                <div className="h-px flex-1 bg-border" />
              </div>
            ) : msg.role === "user" ? (
              <div key={i} className="flex flex-col items-end gap-2 self-end">
                <SentAttachments uploads={msg.uploads} />
                {msg.content && (
                  <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground sm:max-w-md">
                    {msg.content}
                  </div>
                )}
              </div>
            ) : (
              <div key={i} className="max-w-[90%] self-start">
                <div
                  className={cn(
                    "whitespace-pre-wrap text-sm leading-relaxed",
                    msg.error &&
                      "rounded-lg bg-destructive/10 px-3 py-2 text-destructive",
                  )}
                >
                  {msg.content}
                </div>
              </div>
            ),
          )}

          {loading && (
            <div className="self-start" aria-label="Tutor is thinking">
              <div className="flex h-5 items-center gap-1">
                {[0, 150, 300].map((delay) => (
                  <span
                    key={delay}
                    className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60"
                    style={{ animationDelay: `${delay}ms` }}
                  />
                ))}
              </div>
            </div>
          )}
          <div ref={scrollRef} />
        </div>
      </div>

      {/* Input bar: pinned */}
      <div className="shrink-0 px-4 pb-4 pt-1">
        <div className="mx-auto max-w-3xl">
          <FileUploadRootProvider value={fileUpload}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                className="flex flex-col gap-1.5 rounded-2xl border bg-background p-1.5 shadow-xs transition-shadow focus-within:border-foreground/20 focus-within:shadow-sm"
              >
                <PendingAttachments files={files} />
                <div className="flex items-center gap-1">
                  <FileUploadTrigger
                    aria-label="Attach files"
                    title="Attach an image, PDF or Markdown file"
                    className="flex size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Paperclip className="size-4" />
                  </FileUploadTrigger>
                  <Input
                    ref={inputRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder={
                      finished
                        ? "Game over. Ask a new question to start a new game…"
                        : "Ask a question or type your answer…"
                    }
                    disabled={loading}
                    className="h-9 flex-1 border-0 bg-transparent px-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
                  />
                  <Button
                    type="submit"
                    size="icon-lg"
                    className="rounded-xl"
                    disabled={!canSend}
                    aria-label="Send"
                  >
                    <SendHorizonal />
                  </Button>
                </div>
              </form>
              {fileUpload.rejectedFiles.length > 0 && (
                <p className="px-2 pt-1.5 text-xs text-destructive">
                  Only images, PDFs and Markdown or text files can be attached.
                </p>
              )}
            </FileUploadRootProvider>
        </div>
      </div>

      <ResultOverlay
        result={result}
        onDismiss={() => dispatch({ type: "DISMISS_RESULT" })}
        onType={(char) => {
          dispatch({ type: "DISMISS_RESULT" });
          setInput((prev) => prev + char);
        }}
        returnFocusTo={inputRef}
      />
    </div>
  );
}
