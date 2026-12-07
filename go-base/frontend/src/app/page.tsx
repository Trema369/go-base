"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  FileUploadItem,
  FileUploadItemDeleteTrigger,
  FileUploadItemGroup,
  FileUploadItemPreview,
  FileUploadItemPreviewImage,
  useFileUploadContext,
  FileUpload,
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
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SendHorizonal, Upload } from "lucide-react";
import { XIcon } from "lucide-react";
import { applyReply, fetchModels, initialTutorState, sendChat, TutorState } from "@/lib/api";

interface Message {
  role: "user" | "assistant";
  content: string;
  uploads : {
    name : string,
    mime : string,
    data : string
  }[]
}

const CustomPreviewList = () => {
  const fileUpload = useFileUploadContext();

  const files = fileUpload.acceptedFiles;

  if (files.length === 0) {
    return null;
  }

  return (
    <FileUploadItemGroup className="grid grid-cols-8 gap-2 max-w-160">
      {files.map((file) => (
        <FileUploadItem file={file} key={file.name}>
          <FileUploadItemPreview className="rounded-2xl" type="image/*">
            <FileUploadItemPreviewImage />
          </FileUploadItemPreview>
          <FileUploadItemDeleteTrigger asChild>
            <Button className="absolute -end-2 -top-2" size="icon-xs">
              <XIcon />
            </Button>
          </FileUploadItemDeleteTrigger>
        </FileUploadItem>
      ))}
    </FileUploadItemGroup>
  );
};

export default function Home() {
    const [models, setModels] = useState<string[]>([]);
    const [selectedModel, setSelectedModel] = useState('caimex/auto');
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const [tutor, setTutor] = useState<TutorState>(initialTutorState);
    const [lastSuccess, setLastSuccess] = useState(false);
    // Seconds left to answer the current question; null when no timer is running.
    const [timeLeft, setTimeLeft] = useState<number | null>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const [uploads, setUploads] = useState<File[]>([]);

    useEffect(() => {
        fetchModels()
            .then((list) => {
                if (list.length) {
                    setModels(list);
                    setSelectedModel(list[0]);
                }
            })
            .catch(() => setModels(['caimex/auto']));
    }, []);

    // Count down once per second; when it reaches 0, flag the timeout so the
    // next message tells the model the student ran out of time.
    useEffect(() => {
        if (timeLeft === null) return;
        const id = setTimeout(() => {
            if (timeLeft <= 1) {
                setTimeLeft(null);
                setTutor((t) => ({ ...t, timed_out: true }));
            } else {
                setTimeLeft(timeLeft - 1);
            }
        }, 1000);
        return () => clearTimeout(id);
    }, [timeLeft]);

    useEffect(() => {
        scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

  async function sendMessage() {
    const text = input.trim();
    if ((!text && uploads.length === 0) || loading) return;

      const files = await Promise.all(
        uploads.map(async (file) => {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
          });

          return {
            name: file.name,
            mime: file.type,
            data: dataUrl.slice(dataUrl.indexOf(",") + 1),
          };
        }),
      );

    const userMsg: Message = { role: "user", content: text, uploads: files };
    const updated = [...messages, userMsg];
    setMessages(updated);
    setInput("");
    setLoading(true);
        setTimeLeft(null);

    try {

            const reply = await sendChat(selectedModel, updated, tutor);
            setMessages([
                ...updated,
                { role: 'assistant', content: reply.content, uploads: files, },
            ]);
            setTutor((t) => applyReply(t, reply));
            setLastSuccess(reply.structured && reply.success);
            setTimeLeft(reply.time_seconds > 0 ? reply.time_seconds : null);
    } catch (err) {
      setMessages([
        ...updated,
        {
          role: "assistant",
          content: `Error: ${err instanceof Error ? err.message : "Something went wrong"}`,
          uploads: []
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

    return (
        <div className="flex h-screen flex-col bg-background">
            <header className="flex items-center justify-between border-b px-4 py-3">
                <h1 className="text-lg font-semibold">Caimex Chat</h1>
                <Select
                    value={selectedModel}
                    onValueChange={(v) => v && setSelectedModel(v)}
                >
                    <SelectTrigger className="w-[220px]">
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
            </header>

            <div className="flex flex-wrap items-center gap-4 border-b px-4 py-2 text-sm text-muted-foreground">
                <span>Hints: {tutor.hints_used}</span>
                <span>Failed attempts: {tutor.failed_attempts}</span>
                <span>Correct: {tutor.correct_answers}</span>
                {lastSuccess && <span className="text-green-600">Correct!</span>}
                {tutor.timed_out && <span className="text-destructive">Time&apos;s up</span>}
                {timeLeft !== null && (
                    <span className={timeLeft <= 10 ? 'text-destructive' : ''}>
                        Time left: {timeLeft}s
                    </span>
                )}
            </div>

            <ScrollArea className="flex-1 p-4">
                <div className="mx-auto flex max-w-3xl flex-col gap-3">
                    {messages.map((msg, i) => (
                        <Card
                            key={i}
                            className={`max-w-[80%] whitespace-pre-wrap px-4 py-3 ${msg.role === 'user'
                                ? 'self-end bg-primary text-primary-foreground'
                                : 'self-start'
                                }`}
                        >
                            {msg.content}
                        </Card>
                    ))}
                    {loading && (
                        <Card className="max-w-[80%] self-start px-4 py-3 animate-pulse">
                            Thinking...
                        </Card>
                    )}
                    <div ref={scrollRef} />
                </div>
            </ScrollArea>

      <FileUpload
        accept="text/*,image/*,application/pdf"
        maxFiles={24}
        onFileAccept={(details) => {
          setUploads((prev) => [...prev, ...details.files]);
        }}
      >
        <div className="border-t p-4">
          <CustomPreviewList />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="mx-auto flex max-w-3xl gap-2"
          >
            <FileUploadTrigger>
              <Upload />
            </FileUploadTrigger>
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type a message..."
              disabled={loading}
              className="flex-1"
            />
            <Button
              type="submit"
              disabled={loading || (!input.trim() && uploads.length === 0)}
            >
              <SendHorizonal />
            </Button>
          </form>
        </div>
      </FileUpload>
    </div>
  );
}
