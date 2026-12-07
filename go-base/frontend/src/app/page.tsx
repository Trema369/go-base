'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
    applyReply,
    fetchModels,
    initialTutorState,
    sendChat,
    type Message,
    type TutorState,
} from '@/lib/api';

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
        if (!text || loading) return;

        const userMsg: Message = { role: 'user', content: text };
        const updated = [...messages, userMsg];
        setMessages(updated);
        setInput('');
        setLoading(true);
        setTimeLeft(null); // the student answered, so stop the clock

        try {
            const reply = await sendChat(selectedModel, updated, tutor);
            setMessages([
                ...updated,
                { role: 'assistant', content: reply.content },
            ]);
            setTutor((t) => applyReply(t, reply));
            setLastSuccess(reply.structured && reply.success);
            setTimeLeft(reply.time_seconds > 0 ? reply.time_seconds : null);
        } catch (err) {
            setMessages([
                ...updated,
                {
                    role: 'assistant',
                    content: `Error: ${err instanceof Error ? err.message : 'Something went wrong'}`,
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

            <div className="border-t p-4">
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        sendMessage();
                    }}
                    className="mx-auto flex max-w-3xl gap-2"
                >
                    <Input
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="Type a message..."
                        disabled={loading}
                        className="flex-1"
                    />
                    <Button type="submit" disabled={loading || !input.trim()}>
                        Send
                    </Button>
                </form>
            </div>
        </div>
    );
}
