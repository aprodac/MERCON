import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import Btn from '@/components/ui/Btn';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useNavAccess } from '@/hooks/useNavAccess';
import { extractApiErrorMessage } from '@/lib/api';
import { APP_LABELS, HELP_PAGES, LANGUAGE_LABELS, pageArea, parseSteps, stepsToText, unknownParts, type HelpVideo } from '@/lib/learning/learning';
import { cn } from '@/lib/utils';
import { LEARNING_KEY } from '@/lib/learning/useLearningVideos';
import { learningService, type LearningApp, type LearningLanguage, type LearningVideo } from '@/services/learningService';

const MAX_MB = 240;

interface Props {
  /** Edit this one; without it a new video is added. */
  video?: LearningVideo;
  /** Add this video in another language: same pages, its own file and step times. */
  original?: HelpVideo;
  /** Pages already ticked for a new video. */
  pages?: string[];
  onClose: () => void;
}

export default function VideoFormDialog({ video, original, pages: startPages = original?.pages ?? [], onClose }: Props) {
  const queryClient = useQueryClient();
  const access = useNavAccess();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState((video ?? original)?.title ?? '');
  const [description, setDescription] = useState((video ?? original)?.description ?? '');
  const [app, setApp] = useState<LearningApp>((video ?? original)?.app ?? 'web');
  const [pages, setPages] = useState<string[]>(video?.pages ?? startPages);
  const [stepsText, setStepsText] = useState(stepsToText((video ?? original)?.steps ?? []));
  const languages = (Object.keys(LANGUAGE_LABELS) as LearningLanguage[]).filter((l) => !original?.versions.some((v) => v.language === l));
  const [language, setLanguage] = useState<LearningLanguage>(video?.language ?? languages[0]);
  // Another language is shown on the pages of the original.
  const sharesPages = !!original || !!video?.translation_of;
  const [percent, setPercent] = useState(0);

  const steps = parseSteps(stepsText);
  // Links work on the dashboard only: the phone app has its own guides.
  const unknown = steps && app === 'web' ? unknownParts(steps, pages) : [];
  const tooBig = !!file && file.size > MAX_MB * 1024 * 1024;
  const areas = useMemo(() => {
    const byArea = new Map<string, typeof HELP_PAGES>();
    for (const p of HELP_PAGES) {
      // A page already ticked stays in the list, so saving never drops it unseen.
      if (access(p) !== 'visible' && !video?.pages.includes(p.id)) continue;
      byArea.set(pageArea(p), [...(byArea.get(pageArea(p)) ?? []), p]);
    }
    return [...byArea];
  }, [access, video]);

  const save = useMutation({
    mutationFn: () => {
      const input = { title: title.trim(), description: description.trim(), app, pages, steps: steps!, language, ...(original && { translation_of: original.versions[0].id }) };
      return video ? learningService.update(video.id, input) : learningService.add(file!, input, setPercent);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: LEARNING_KEY });
      toast.success(video ? 'Video details saved' : 'Video added');
      onClose();
    },
    onError: (err) => { toast.error(extractApiErrorMessage(err)); },
  });

  const ready = !!title.trim() && !!steps && !tooBig && (!!video || !!file);
  const toggle = (id: string) => setPages((all) => (all.includes(id) ? all.filter((p) => p !== id) : [...all, id]));

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose(); }}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{video ? 'Edit video' : original ? 'Add another language' : 'Add a training video'}</DialogTitle>
          <DialogDescription>{original ? 'People choose the language above the video. Change the step times to fit this file.' : 'It shows in Help on the pages you tick, and on the Learning page.'}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready && !save.isPending) save.mutate(); }}>
          {!video && (
            <div className="space-y-1.5">
              <Label htmlFor="lv-file">Video (MP4, up to {MAX_MB} MB)</Label>
              <Input id="lv-file" type="file" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              {tooBig && <p className="text-xs text-destructive">This file is {Math.round(file!.size / 1024 / 1024)} MB. Make it smaller than {MAX_MB} MB.</p>}
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="lv-language">Language</Label>
            <Select value={language} onValueChange={(v) => setLanguage(v as LearningLanguage)}>
              <SelectTrigger id="lv-language" className="sm:w-[180px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(original ? languages : (Object.keys(LANGUAGE_LABELS) as LearningLanguage[])).map((l) => <SelectItem key={l} value={l}>{LANGUAGE_LABELS[l]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className={cn('grid gap-4', !sharesPages && 'sm:grid-cols-[1fr_180px]')}>
            <div className="space-y-1.5">
              <Label htmlFor="lv-title">Title</Label>
              <Input id="lv-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="How to create a trip" />
            </div>
            {!sharesPages && <div className="space-y-1.5">
              <Label htmlFor="lv-app">Shows the</Label>
              <Select value={app} onValueChange={(v) => setApp(v as LearningApp)}>
                <SelectTrigger id="lv-app"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(APP_LABELS).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lv-about">What it explains (optional)</Label>
            <Textarea id="lv-about" rows={2} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          {!sharesPages && <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Pages it is for{pages.length > 0 && ` (${pages.length})`}</legend>
            <p className="text-xs text-muted-foreground">Tick none for a general video. It then shows under Getting started.</p>
            <div className="max-h-56 space-y-3 overflow-y-auto rounded-xl border border-black/[0.08] p-3 dark:border-white/10">
              {areas.map(([area, list]) => (
                <div key={area}>
                  <p className="mb-1 text-xs font-bold text-muted-foreground">{area}</p>
                  <div className="grid gap-x-3 sm:grid-cols-2">
                    {list.map((p) => (
                      <label key={p.id} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
                        <Checkbox checked={pages.includes(p.id)} onCheckedChange={() => toggle(p.id)} /> {p.label}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </fieldset>}
          <div className="space-y-1.5">
            <Label htmlFor="lv-steps">Steps to jump to (optional)</Label>
            <Textarea id="lv-steps" rows={4} value={stepsText} onChange={(e) => setStepsText(e.target.value)} placeholder={'0:10 Choose the customer\n0:45 Pick the truck and driver'} aria-invalid={!steps} />
            {steps
              ? <p className="text-xs text-muted-foreground">One per line: the time, then what happens. End with a button’s name, like [New invoice], to add “Show me”.</p>
              : <p className="text-xs text-destructive">Start every line with a time, like 0:45 Pick the truck.</p>}
            {unknown.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">Not in the walkthrough of the ticked pages, so “Show me” will not appear: {unknown.join(', ')}.</p>}
          </div>
          {save.isPending && !video && (
            <p role="status" className="text-xs text-muted-foreground">{percent < 100 ? `Uploading: ${percent}%. Keep this window open.` : 'Uploaded. Preparing the video…'}</p>
          )}
          <DialogFooter>
            <Btn label="Cancel" type="button" variant="secondary" disabled={save.isPending} onClick={onClose} />
            <Btn label={video ? 'Save' : 'Add video'} type="submit" disabled={!ready} isLoading={save.isPending} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
