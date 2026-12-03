import { useEffect } from 'react';

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · MacroMind` : 'MacroMind: your meals, planned in 10 seconds a day';
  }, [title]);
}
