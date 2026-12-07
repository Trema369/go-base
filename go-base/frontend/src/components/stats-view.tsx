'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fetchStats, type Outcome, type Stats } from '@/lib/api';

const OUTCOME_LABEL: Record<Outcome, string> = {
    correct: 'Correct',
    timed_out: 'Timed out',
    out_of_tries: 'Out of tries',
    out_of_points: 'Out of points',
};

function formatTime(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function capitalize(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}

function Summary({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">{label}</span>
            <span className="text-lg font-semibold tabular-nums">{value}</span>
        </div>
    );
}

const th = 'px-3 py-2 text-left text-xs font-medium text-muted-foreground';
const td = 'px-3 py-2.5 tabular-nums';

export function StatsView({ onBack }: { onBack: () => void }) {
    const [stats, setStats] = useState<Stats | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        fetchStats()
            .then(setStats)
            .catch((err) => setError(err instanceof Error ? err.message : 'Could not load statistics'));
    }, []);

    const q = stats?.questions ?? [];
    const total = q.length;
    const correct = q.filter((r) => r.correct).length;
    const avg = (pick: (r: (typeof q)[number]) => number) =>
        total ? q.reduce((sum, r) => sum + pick(r), 0) / total : 0;

    return (
        <main className="flex h-dvh flex-col overflow-hidden bg-background">
            <header className="shrink-0 border-b">
                <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
                    <h1 className="font-semibold tracking-tight">Statistics</h1>
                    <Button variant="ghost" size="sm" onClick={onBack}>
                        Back
                    </Button>
                </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex max-w-3xl flex-col gap-10 px-4 py-8">
                    {error && <p className="text-sm text-destructive">{error}</p>}
                    {!stats && !error && <p className="text-sm text-muted-foreground">Loading…</p>}

                    {stats && (
                        <>
                            <section className="grid grid-cols-2 gap-6 sm:grid-cols-4">
                                <Summary label="Questions" value={String(total)} />
                                <Summary
                                    label="Correct"
                                    value={total ? `${correct} (${Math.round((correct / total) * 100)}%)` : '0'}
                                />
                                <Summary label="Avg. hints" value={avg((r) => r.hints).toFixed(1)} />
                                <Summary label="Avg. time" value={formatTime(Math.round(avg((r) => r.time_seconds)))} />
                            </section>

                            <section className="flex flex-col gap-3">
                                <h2 className="text-sm font-semibold">Leaderboard</h2>
                                {stats.leaderboard.length === 0 ? (
                                    <p className="text-sm text-muted-foreground">No finished games yet.</p>
                                ) : (
                                    <div className="overflow-x-auto rounded-lg border">
                                        <table className="w-full text-sm">
                                            <thead className="border-b bg-muted/40">
                                                <tr>
                                                    <th className={th}>#</th>
                                                    <th className={th}>Name</th>
                                                    <th className={`${th} text-right`}>Score</th>
                                                    <th className={th}>Difficulty</th>
                                                    <th className={`${th} text-right`}>Correct</th>
                                                    <th className={th}>Date</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {stats.leaderboard.map((s, i) => (
                                                    <tr key={`${s.at}-${i}`} className="border-b last:border-0">
                                                        <td className={`${td} text-muted-foreground`}>{i + 1}</td>
                                                        <td className="max-w-40 truncate px-3 py-2.5">{s.name}</td>
                                                        <td className={`${td} text-right font-semibold`}>{s.score}</td>
                                                        <td className={td}>{capitalize(s.difficulty)}</td>
                                                        <td className={`${td} text-right`}>
                                                            {s.correct}/{s.questions}
                                                        </td>
                                                        <td className={`${td} whitespace-nowrap text-muted-foreground`}>
                                                            {formatDate(s.at)}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>

                            <section className="flex flex-col gap-3">
                                <h2 className="text-sm font-semibold">Question history</h2>
                                {total === 0 ? (
                                    <p className="text-sm text-muted-foreground">No questions answered yet.</p>
                                ) : (
                                    <div className="overflow-x-auto rounded-lg border">
                                        <table className="w-full text-sm">
                                            <thead className="border-b bg-muted/40">
                                                <tr>
                                                    <th className={th}>Question</th>
                                                    <th className={`${th} text-right`}>Hints</th>
                                                    <th className={`${th} text-right`}>Tries</th>
                                                    <th className={`${th} text-right`}>Time</th>
                                                    <th className={th}>Result</th>
                                                    <th className={th}>Date</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {q.map((r, i) => (
                                                    <tr key={`${r.at}-${i}`} className="border-b last:border-0">
                                                        <td className="max-w-64 px-3 py-2.5">
                                                            <span className="line-clamp-2">{r.question || '—'}</span>
                                                            <span className="text-xs text-muted-foreground">
                                                                {capitalize(r.difficulty)}
                                                            </span>
                                                        </td>
                                                        <td className={`${td} text-right`}>{r.hints}</td>
                                                        <td className={`${td} text-right`}>{r.tries}</td>
                                                        <td className={`${td} text-right`}>{formatTime(r.time_seconds)}</td>
                                                        <td
                                                            className={`px-3 py-2.5 whitespace-nowrap ${
                                                                r.correct ? '' : 'text-destructive'
                                                            }`}
                                                        >
                                                            {OUTCOME_LABEL[r.outcome] ?? r.outcome}
                                                        </td>
                                                        <td className={`${td} whitespace-nowrap text-muted-foreground`}>
                                                            {formatDate(r.at)}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </section>
                        </>
                    )}
                </div>
            </div>
        </main>
    );
}
