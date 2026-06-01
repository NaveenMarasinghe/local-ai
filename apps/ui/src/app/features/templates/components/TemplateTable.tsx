import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Template } from '../api/templates.types';

interface Props {
  templates: Template[];
  onDelete: (id: string, name: string) => void;
}

export function TemplateTable({ templates, onDelete }: Props) {
  const navigate = useNavigate();

  if (templates.length === 0) {
    return (
      <p className="text-center text-gray-500 py-12">
        No templates yet. Click <strong>Create</strong> to add one.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-gray-200 text-sm">
        <thead className="bg-gray-50">
          <tr>
            {['Name', 'Roles', 'Model', 'Data Sources', 'Active', 'Actions'].map(
              (h) => (
                <th
                  key={h}
                  className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                >
                  {h}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody className="bg-white divide-y divide-gray-200">
          {templates.map((t) => (
            <tr key={t._id} className="hover:bg-gray-50">
              <td className="px-4 py-3 font-medium text-gray-900">{t.name}</td>
              <td className="px-4 py-3 text-gray-600">
                {t.roles.join(', ')}
              </td>
              <td className="px-4 py-3 text-gray-600">{t.model ?? '—'}</td>
              <td className="px-4 py-3 text-gray-600">
                {t.dataSources.length}
              </td>
              <td className="px-4 py-3">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                    t.active
                      ? 'bg-green-100 text-green-800'
                      : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {t.active ? 'Active' : 'Inactive'}
                </span>
              </td>
              <td className="px-4 py-3 flex gap-2">
                <button
                  onClick={() => navigate(`/templates/${t._id}/edit`)}
                  className="text-indigo-600 hover:text-indigo-800 font-medium"
                >
                  Edit
                </button>
                <button
                  onClick={() => onDelete(t._id, t.name)}
                  className="text-red-600 hover:text-red-800 font-medium"
                >
                  Delete
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
