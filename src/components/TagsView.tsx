import { useState } from 'react';
import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { CallRecording, TagDefinition } from '../types';

const TAG_COLORS = [
  '#0F766E',
  '#1D4ED8',
  '#6D28D9',
  '#B45309',
  '#BE123C',
  '#0369A1',
  '#4D7C0F',
  '#475569',
];

interface TagsViewProps {
  tags: TagDefinition[];
  recordings: CallRecording[];
  onCreateTag: (name: string, color: string) => void;
  onDeleteTag: (tag: TagDefinition) => void;
  onSelectTagFilter: (tagId: string) => void;
}

export function TagsView({
  tags,
  recordings,
  onCreateTag,
  onDeleteTag,
  onSelectTagFilter,
}: TagsViewProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(TAG_COLORS[0]);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a tag name.');
      return;
    }
    if (tags.some((t) => t.name.toLowerCase() === trimmed.toLowerCase())) {
      setError('That tag already exists.');
      return;
    }
    onCreateTag(trimmed, color);
    setName('');
    setError('');
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 lg:py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Tags &amp; Organization
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Group calls by client, project, or topic. Tap any tag to view matching recordings.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141921] p-5 mb-6"
      >
        <label
          htmlFor="new-tag-name"
          className="block text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3"
        >
          Create a new tag
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="new-tag-name"
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError('');
            }}
            placeholder="e.g. Insurance, Vendor, Family"
            maxLength={28}
            className="min-h-[44px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
          <button
            type="submit"
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add tag
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
            Color
          </span>
          {TAG_COLORS.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => setColor(hex)}
              aria-label={`Select color ${hex}`}
              className={`h-8 w-8 rounded-full transition-transform ${
                color === hex
                  ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-slate-100 dark:ring-offset-[#141921] scale-105'
                  : 'hover:scale-105'
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>

        {error && <p className="mt-2.5 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
      </form>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141921] divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden">
        {tags.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No tags yet. Create one above to organize your call recordings.
          </div>
        ) : (
          tags.map((tag) => {
            const count = recordings.filter((r) => r.tagIds.includes(tag.id)).length;
            const keptCount = recordings.filter(
              (r) => r.tagIds.includes(tag.id) && r.keepForever
            ).length;
            return (
              <div
                key={tag.id}
                className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onSelectTagFilter(tag.id)}
                  className="flex min-h-[44px] flex-1 items-center gap-3 text-left"
                >
                  <span
                    className="h-3.5 w-3.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tag.color }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {tag.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {count} {count === 1 ? 'recording' : 'recordings'}
                      {keptCount > 0 && ` · ${keptCount} kept forever`}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectTagFilter(tag.id)}
                    aria-label={`View calls tagged ${tag.name}`}
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTag(tag)}
                    aria-label={`Delete tag ${tag.name}`}
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
