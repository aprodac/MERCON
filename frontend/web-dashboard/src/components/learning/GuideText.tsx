import { ChevronDown } from 'lucide-react';
import type { PageGuide } from '@/lib/learning/guides';

/** The tasks of a page, one open at a time, and its word list. */
export function GuideTasks({ guide }: { guide: PageGuide }) {
  return (
    <div className="space-y-1.5">
      {guide.tasks?.map((task) => (
        <details key={task.title} name="guide-task" className="group rounded-xl border border-black/[0.06] dark:border-white/10">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-foreground hover:bg-muted [&::-webkit-details-marker]:hidden">
            <span className="flex-1">{task.title}</span>
            <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <ol className="space-y-2 px-3 pb-3 pt-1">
            {task.steps.map((step, i) => (
              <li key={step} className="flex gap-2.5 text-sm leading-relaxed text-foreground">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-bold">{i + 1}</span>
                <span className="min-w-0">{step}</span>
              </li>
            ))}
          </ol>
        </details>
      ))}
    </div>
  );
}

export function GuideWords({ guide }: { guide: PageGuide }) {
  return (
    <dl className="space-y-2 px-2 text-sm leading-relaxed">
      {guide.words?.map(([word, meaning]) => (
        <div key={word}><dt className="inline font-semibold text-foreground">{word}: </dt><dd className="inline text-muted-foreground">{meaning}</dd></div>
      ))}
    </dl>
  );
}
