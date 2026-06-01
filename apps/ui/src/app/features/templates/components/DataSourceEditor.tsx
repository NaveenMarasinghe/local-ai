import React from 'react';
import { DataSource } from '../api/templates.types';

interface Props {
  dataSources: DataSource[];
  onChange: (sources: DataSource[]) => void;
}

const emptySource = (): DataSource => ({
  label: '',
  endpoint: '',
  method: 'GET',
  queryParams: {},
  maxResults: 10,
});

export function DataSourceEditor({ dataSources, onChange }: Props) {
  const add = () => onChange([...dataSources, emptySource()]);

  const remove = (index: number) =>
    onChange(dataSources.filter((_, i) => i !== index));

  const update = (index: number, field: keyof DataSource, value: unknown) => {
    const updated = dataSources.map((s, i) =>
      i === index ? { ...s, [field]: value } : s,
    );
    onChange(updated);
  };

  const moveUp = (index: number) => {
    if (index === 0) return;
    const updated = [...dataSources];
    [updated[index - 1], updated[index]] = [updated[index], updated[index - 1]];
    onChange(updated);
  };

  const moveDown = (index: number) => {
    if (index === dataSources.length - 1) return;
    const updated = [...dataSources];
    [updated[index], updated[index + 1]] = [updated[index + 1], updated[index]];
    onChange(updated);
  };

  return (
    <div className="space-y-4">
      {dataSources.map((source, i) => (
        <div
          key={i}
          className="border border-gray-200 rounded-lg p-4 bg-gray-50 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-gray-700">
              Source {i + 1}
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => moveUp(i)}
                disabled={i === 0}
                className="p-1 text-gray-400 hover:text-gray-600 disabled:opacity-30"
                title="Move up"
              >
                ↑
              </button>
              <button
                type="button"
                onClick={() => moveDown(i)}
                disabled={i === dataSources.length - 1}
                className="p-1 text-gray-400 hover:text-gray-600 disabled:opacity-30"
                title="Move down"
              >
                ↓
              </button>
              <button
                type="button"
                onClick={() => remove(i)}
                className="p-1 text-red-400 hover:text-red-600"
                title="Remove"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Label *
              </label>
              <input
                type="text"
                value={source.label}
                onChange={(e) => update(i, 'label', e.target.value)}
                placeholder="e.g. Recent Records"
                className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Method
              </label>
              <select
                value={source.method}
                onChange={(e) =>
                  update(i, 'method', e.target.value as 'GET' | 'POST')
                }
                className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Endpoint * (relative, e.g. /api/records)
            </label>
            <input
              type="text"
              value={source.endpoint}
              onChange={(e) => update(i, 'endpoint', e.target.value)}
              placeholder="/api/records"
              className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                JSON Path (optional)
              </label>
              <input
                type="text"
                value={source.responseJsonPath ?? ''}
                onChange={(e) =>
                  update(i, 'responseJsonPath', e.target.value || undefined)
                }
                placeholder="e.g. data.items"
                className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Max Results
              </label>
              <input
                type="number"
                min={1}
                value={source.maxResults ?? 10}
                onChange={(e) =>
                  update(i, 'maxResults', parseInt(e.target.value, 10) || 10)
                }
                className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={add}
        className="w-full py-2 border-2 border-dashed border-gray-300 rounded-lg text-sm text-gray-500 hover:border-indigo-400 hover:text-indigo-600 transition-colors"
      >
        + Add Data Source
      </button>
    </div>
  );
}
