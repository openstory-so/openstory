/**
 * Free animatics welcome (#2390): once per user, while their organization still
 * has free sketches. The gift header is the old welcome-credits dialog's (#1669).
 */

import { useState, useSyncExternalStore } from 'react';
import { Gift } from 'lucide-react';
import { cn } from '@/ui/utils';
import { Button } from '@/ui/shadcn/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/shadcn/dialog';
import { useUser } from '@/platform/ui/use-user';
import { useBillingGate } from '@/billing/ui/use-billing-gate';
import {
  FREE_SCRIPT_MAX_CHARS,
  FREE_SEQUENCE_LIMIT,
} from '@/billing/free-sketch';

const SEEN_KEY = 'openstory:free-animatics-seen';

function readSeen(userId: string): boolean {
  try {
    return localStorage.getItem(`${SEEN_KEY}:${userId}`) !== null;
  } catch {
    return true;
  }
}

function writeSeen(userId: string): void {
  try {
    localStorage.setItem(`${SEEN_KEY}:${userId}`, String(Date.now()));
  } catch {
    // private mode / quota
  }
}

function subscribeNever(): () => void {
  return () => {};
}

const INCLUDED = [
  `A script up to ${FREE_SCRIPT_MAX_CHARS.toLocaleString('en')} characters, split into scenes and shots`,
  'A storyboard still for every shot',
  'Character and location sheets, and a voice for each character',
  'The dialogue, recorded and cut to the storyboard',
  'About five of your own reference photos',
];

export function FreeAnimaticsDialog() {
  const { data: user } = useUser();
  const { freeSequencesLeft } = useBillingGate();
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const seen = useSyncExternalStore(
    subscribeNever,
    () => (user ? readSeen(user.id) : true),
    () => true
  );

  const open = Boolean(
    user && freeSequencesLeft > 0 && !seen && closedFor !== user.id
  );

  const close = () => {
    if (!user) return;
    writeSeen(user.id);
    setClosedFor(user.id);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
        <GiftHeader
          title={`${FREE_SEQUENCE_LIMIT} free animatics`}
          description={`${freeSequencesLeft === FREE_SEQUENCE_LIMIT ? 'On us' : `${freeSequencesLeft} of ${FREE_SEQUENCE_LIMIT} left`}: turn a script into a voiced storyboard, no card needed.`}
        />
        <div className="flex flex-col gap-4 px-6 py-5">
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
            {INCLUDED.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Add credits or a key to download, or to go on to video and music.
          </p>
          <DialogFooter className="gap-2 sm:justify-stretch">
            <Button className="sm:flex-1" onClick={close}>
              Start creating
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const CONFETTI_TONES = [
  'bg-emerald-400',
  'bg-emerald-600',
  'bg-amber-400',
  'bg-sky-400',
  'bg-pink-400',
];

// Fixed spread, not Math.random: the same burst on server and client.
const CONFETTI = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2 + (i % 3) * 0.2;
  const reach = 80 + ((i * 37) % 90);
  return {
    tone: CONFETTI_TONES[i % CONFETTI_TONES.length],
    round: i % 4 === 0,
    style: {
      '--x': `${Math.round(Math.cos(angle) * reach * 1.4)}px`,
      '--y': `${Math.round(Math.sin(angle) * reach - 30)}px`,
      '--r': `${((i * 97) % 540) - 270}deg`,
      animationDelay: `${150 + (i % 5) * 30}ms`,
    } as React.CSSProperties,
  };
});

function GiftHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="relative overflow-hidden border-b bg-gradient-to-br from-emerald-500/20 via-emerald-500/10 to-transparent px-6 pb-6 pt-8">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-8 -top-10 size-40 rounded-full bg-emerald-500/15 blur-2xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[45%] size-0"
      >
        {CONFETTI.map((piece, i) => (
          <span
            key={i}
            style={piece.style}
            className={cn(
              'confetti-piece absolute opacity-0 animate-[confetti-burst_1400ms_cubic-bezier(0.2,0.8,0.3,1)_both]',
              piece.round
                ? 'size-1.5 rounded-full'
                : 'h-2.5 w-1.5 rounded-[1px]',
              piece.tone
            )}
          />
        ))}
      </div>
      <div className="relative flex flex-col items-center gap-3 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm ring-4 ring-emerald-500/15">
          <Gift className="size-6" aria-hidden />
        </div>
        <p className="text-xs font-medium uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
          Welcome gift
        </p>
        <DialogHeader className="items-center gap-1.5 sm:text-center">
          <DialogTitle className="font-heading text-3xl font-bold tracking-tight text-emerald-600 animate-[gift-pop_500ms_ease-out_150ms_both] dark:text-emerald-400 sm:text-4xl">
            {title}
          </DialogTitle>
          <DialogDescription className="max-w-xs text-sm leading-relaxed">
            {description}
          </DialogDescription>
        </DialogHeader>
      </div>
    </div>
  );
}
