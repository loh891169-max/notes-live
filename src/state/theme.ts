import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface ThemeStore {
  dark: boolean;
  toggle: () => void;
}

/** Follows the system setting until the user picks one. */
export const useTheme = create<ThemeStore>()(
  persist(
    (set, get) => ({
      dark: window.matchMedia('(prefers-color-scheme: dark)').matches,
      toggle: () => set({ dark: !get().dark }),
    }),
    { name: 'notes-live-theme' },
  ),
);

const apply = ({ dark }: ThemeStore) => {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#262626' : '#f4f1ea');
};
apply(useTheme.getState());
useTheme.subscribe(apply);
