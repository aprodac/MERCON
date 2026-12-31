import type { LearningApp, LearningLanguage, LearningStep, LearningVideo } from '@mercon/shared-types';
import { api, ApiResponse } from '@/lib/api';

export type { LearningApp, LearningLanguage, LearningStep, LearningVideo };

export interface LearningVideoInput {
  title: string;
  description: string;
  app: LearningApp;
  pages: string[];
  steps: LearningStep[];
  language?: LearningLanguage;
  translation_of?: string;
}

export const learningService = {
  list: async () => (await api.get<ApiResponse<LearningVideo[]>>('/learning')).data.data,

  add: async (file: File, input: LearningVideoInput, onProgress: (percent: number) => void) => {
    const form = new FormData();
    form.append('title', input.title);
    form.append('description', input.description);
    form.append('app', input.app);
    form.append('pages', JSON.stringify(input.pages));
    form.append('steps', JSON.stringify(input.steps));
    if (input.language) form.append('language', input.language);
    if (input.translation_of) form.append('translation_of', input.translation_of);
    form.append('video', file);
    const res = await api.post<ApiResponse<LearningVideo>>('/learning', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 30 * 60_000,
      onUploadProgress: (e) => { if (e.total) onProgress(Math.round((e.loaded / e.total) * 100)); },
    });
    return res.data.data;
  },

  update: async (id: string, change: Partial<LearningVideoInput>) =>
    (await api.patch<ApiResponse<LearningVideo>>(`/learning/${id}`, change)).data.data,

  remove: async (id: string) => { await api.delete(`/learning/${id}`); },

  setWatched: async (id: string, watched: boolean) => { await api.put(`/learning/${id}/watch`, { watched }); },
};
