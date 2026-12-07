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

interface Message {
  role: "user" | "assistant";
  content: string;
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
  const [selectedModel, setSelectedModel] = useState("caimex/auto");
  const [messages, setMessages] = useState<Message[]>([]);

  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [uploads, setUploads] = useState<File[]>([]);

  useEffect(() => {
    fetch("/api/models")
      .then((res) => res.json())
      .then((data) => {
        if (data.models?.length) {
          setModels(data.models);
          setSelectedModel(data.models[0]);
        }
      })
      .catch(() => setModels(["caimex/auto"]));
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendMessage() {
    const text = input.trim();
    if ((!text && uploads.length === 0) || loading) return;

    const userMsg: Message = { role: "user", content: text };
    const updated = [...messages, userMsg];
    setMessages(updated);
    setInput("");
    setLoading(true);

    try {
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

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: selectedModel,
          messages: updated,
          uploads: files,
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(err);
      }

      const data = await res.json();
      setMessages([...updated, { role: "assistant", content: data.content }]);
      setUploads([]);
    } catch (err) {
      setMessages([
        ...updated,
        {
          role: "assistant",
          content: `Error: ${err instanceof Error ? err.message : "Something went wrong"}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex h-screen flex-col bg-background">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <h1 className="text-lg font-semibold">The Socratic</h1>
        <Select
          value={selectedModel}
          onValueChange={(v) => v && setSelectedModel(v)}
        >
          <SelectTrigger className="w-55">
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
              className={`max-w-[80%] whitespace-pre-wrap px-4 py-3 ${
                msg.role === "user"
                  ? "self-end bg-primary text-primary-foreground"
                  : "self-start"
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
