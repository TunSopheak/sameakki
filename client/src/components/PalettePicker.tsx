import React from 'react';
import type { Palette } from '@shared/types';
import { useApp } from '../context/AppContext';
import { Icons } from './icons';

// Light page, light brand, dark page, dark brand
const PREVIEW: Record<Palette, string[]> = {
  angkor: ['#faf8f6', '#840015', '#14100d', '#c42a42'],
  jade: ['#f4f8f6', '#047857', '#08110e', '#5ee6ac'],
  mekong: ['#f3f2ef', '#0b5cad', '#0d1013', '#78b6f5'],
};

export const PalettePicker: React.FC<{ value: Palette; onChange: (palette: Palette) => void }> = ({ value, onChange }) => {
  const { t } = useApp();
  const options: { id: Palette; name: string; hint: string }[] = [
    { id: 'angkor', name: t.paletteAngkor, hint: t.paletteAngkorHint },
    { id: 'jade', name: t.paletteJade, hint: t.paletteJadeHint },
    { id: 'mekong', name: t.paletteMekong, hint: t.paletteMekongHint },
  ];

  return (
    <div className="rounded-xl border border-neutral-200 p-3.5">
      <p className="text-sm font-semibold text-black">{t.paletteTitle}</p>
      <p className="mb-3 text-[11px] text-neutral-500">{t.paletteHint}</p>
      <div role="radiogroup" aria-label={t.paletteTitle} className="grid grid-cols-3 gap-2">
        {options.map(option => {
          const chosen = value === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={chosen}
              onClick={() => onChange(option.id)}
              className={`relative min-w-0 cursor-pointer rounded-lg border p-2.5 text-left transition-colors ${
                chosen ? 'border-brand bg-brand-soft ring-1 ring-brand' : 'border-neutral-200 hover:bg-neutral-50'
              }`}
            >
              <span className="mb-2 flex h-7 overflow-hidden rounded-md border border-neutral-200">
                {PREVIEW[option.id].map(colour => (
                  <span key={colour} className="flex-1" style={{ backgroundColor: colour }} />
                ))}
              </span>
              <span className="block truncate text-xs font-bold text-black">{option.name}</span>
              <span className="block truncate text-[11px] text-neutral-500">{option.hint}</span>
              {chosen && (
                <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-brand text-white">
                  <Icons.confirm className="size-3" strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
