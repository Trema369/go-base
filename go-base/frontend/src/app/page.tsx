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

interface Message {
    role: 'user' | 'assistant';
    content: string;
}

export default function Home() {
    const [models, setModels] = useState<string[]>([]);
    const [selectedModel, setSelectedModel] = useState('caimex/auto');
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const scrollRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        fetch('/api/models')
            .then((res) => res.json())
            .then((data) => {
                if (data.models?.length) {
                    setModels(data.models);
                    setSelectedModel(data.models[0]);
                }
            })
            .catch(() => setModels(['caimex/auto']));
    }, []);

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

        try {
            const res = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: selectedModel,
                    messages: updated,
                }),
            });

            if (!res.ok) {
                const err = await res.text();
                throw new Error(err);
            }

            const data = await res.json();
            setMessages([
                ...updated,
                { role: 'assistant', content: data.content },
            ]);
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
