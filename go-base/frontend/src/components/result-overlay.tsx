'use client';

import { useState } from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { cn } from 'cn';
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog';
import type { GameResult } from '@/lib/game';

const RESULT_STYLES: Record<Exclude<GameResult, null>, { text: string; gradient: string }> = {
    success: { text: 'Success', gradient: 'from-green-500/45 to-emerald-500/20' },
    failed: { text: 'Failed', gradient: 'from-red-500/45 to-rose-500/20' },
    gameover: { text: 'Game Over', gradient: 'from-red-500/45 to-rose-500/20' },
};

interface ResultOverlayProps {
    result: GameResult;
    /** Called on click anywhere or Esc. */
    onDismiss: () => void;
    /** Called with the character when the user starts typing; the overlay closes. */
    onType?: (char: string) => void;
    /** Element that receives focus once the overlay closes (e.g. the chat input). */
    returnFocusTo?: React.RefObject<HTMLElement | null>;
}

/**
 * Full-screen result overlay. Built from the dialog's portal, overlay and a
 * bare Base UI Popup, because the shadcn DialogContent adds its own backdrop,
 * card and close button.
 */
export function ResultOverlay({ result, onDismiss, onType, returnFocusTo }: ResultOverlayProps) {
    // While the dialog animates closed, `result` is already null. Keep showing
    // the last result's text and colours so nothing flashes. (Updating state
    // during render is React's pattern for this; this project's lint rules
    // forbid reading or writing refs during render.)
    const [lastResult, setLastResult] = useState<Exclude<GameResult, null>>('success');
    if (result && result !== lastResult) setLastResult(result);
    const style = RESULT_STYLES[result ?? lastResult];

    return (
        <Dialog
            open={result !== null}
            onOpenChange={(open) => {
                if (!open) onDismiss();
            }}
        >
            <DialogPortal>
                <DialogOverlay
                    className={cn(
                        'bg-transparent bg-linear-to-br backdrop-blur-md supports-backdrop-filter:backdrop-blur-md',
                        style.gradient,
                    )}
                />
                <DialogPrimitive.Popup
                    onClick={onDismiss}
                    finalFocus={returnFocusTo ?? true}
                    onKeyDown={(e) => {
                        // Typing a character closes the overlay and carries on in the input.
                        if (onType && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                            e.preventDefault();
                            onType(e.key);
                        }
                    }}
                    className="fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center gap-4 p-4 outline-none duration-200 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0"
                >
                    <DialogTitle className="text-center text-6xl font-extrabold text-white drop-shadow-lg sm:text-8xl">
                        {style.text}
                    </DialogTitle>
                    <p className="text-sm text-white/80">Click anywhere, press Esc or start typing to continue</p>
                </DialogPrimitive.Popup>
            </DialogPortal>
        </Dialog>
    );
}
