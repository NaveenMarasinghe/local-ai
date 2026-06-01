import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { DataSource } from './api/templates.types';
import { DataSourceEditor } from './components/DataSourceEditor';
import { useCreateTemplate } from './hooks/useCreateTemplate';
import { useTemplate } from './hooks/useTemplate';
import { useUpdateTemplate } from './hooks/useUpdateTemplate';

interface FormState {
  name: string;
  roles: string;
  systemPrompt: string;
  model: string;
  dataSources: DataSource[];
}

interface FormErrors {
  name?: string;
  roles?: string;
  systemPrompt?: string;
  dataSources?: string;
}

export function TemplateFormPage() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);

  const { data: existing, isLoading } = useTemplate(id);
  const createTemplate = useCreateTemplate();
  const updateTemplate = useUpdateTemplate();

  const [form, setForm] = useState<FormState>({
    name: '',
    roles: 'user',
    systemPrompt: '',
    model: '',
    dataSources: [],
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState('');

  // Pre-populate form when editing
  useEffect(() => {
    if (existing) {
      setForm({
        name: existing.name,
        roles: existing.roles.join(', '),
        systemPrompt: existing.systemPrompt,
        model: existing.model ?? '',
        dataSources: existing.dataSources,
      });
    }
  }, [existing]);

  const validate = (): boolean => {
    const errs: FormErrors = {};
    if (!form.name.trim()) errs.name = 'Name is required';
    const parsedRoles = form.roles
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
    if (parsedRoles.length === 0) errs.roles = 'At least one role is required';
    if (!form.systemPrompt.trim()) errs.systemPrompt = 'System prompt is required';
    for (const ds of form.dataSources) {
      if (!ds.label.trim() || !ds.endpoint.trim()) {
        errs.dataSources = 'Each data source must have a label and endpoint';
        break;
      }
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    const payload = {
      name: form.name.trim(),
      roles: form.roles
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean),
      systemPrompt: form.systemPrompt.trim(),
      model: form.model.trim() || undefined,
      dataSources: form.dataSources,
    };

    setServerError('');

    if (isEdit && id) {
      updateTemplate.mutate(
        { id, payload },
        {
          onSuccess: () => navigate('/templates'),
          onError: (err) => setServerError(String(err)),
        },
      );
    } else {
      createTemplate.mutate(payload, {
        onSuccess: () => navigate('/templates'),
        onError: (err) => setServerError(String(err)),
      });
    }
  };

  if (isEdit && isLoading) {
    return <p className="text-center text-gray-500 py-12">Loading template…</p>;
  }

  const isPending = createTemplate.isPending || updateTemplate.isPending;

  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">
        {isEdit ? 'Edit Template' : 'New Template'}
      </h1>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Name */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Name *
          </label>
          <input
            type="text"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {errors.name && (
            <p className="text-red-500 text-xs mt-1">{errors.name}</p>
          )}
        </div>

        {/* Roles */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Roles * (comma-separated)
          </label>
          <input
            type="text"
            value={form.roles}
            onChange={(e) => setForm({ ...form, roles: e.target.value })}
            placeholder="user, admin"
            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {errors.roles && (
            <p className="text-red-500 text-xs mt-1">{errors.roles}</p>
          )}
        </div>

        {/* System Prompt */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            System Prompt *
          </label>
          <textarea
            value={form.systemPrompt}
            onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
            rows={5}
            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {errors.systemPrompt && (
            <p className="text-red-500 text-xs mt-1">{errors.systemPrompt}</p>
          )}
        </div>

        {/* Model */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Model (optional — leave blank to use server default)
          </label>
          <input
            type="text"
            value={form.model}
            onChange={(e) => setForm({ ...form, model: e.target.value })}
            placeholder="llama3"
            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        {/* Data Sources */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Data Sources
          </label>
          <DataSourceEditor
            dataSources={form.dataSources}
            onChange={(sources) => setForm({ ...form, dataSources: sources })}
          />
          {errors.dataSources && (
            <p className="text-red-500 text-xs mt-1">{errors.dataSources}</p>
          )}
        </div>

        {serverError && (
          <p className="text-red-500 text-sm">{serverError}</p>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('/templates')}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isPending}
            className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 disabled:opacity-50"
          >
            {isPending ? 'Saving…' : 'Save Template'}
          </button>
        </div>
      </form>
    </div>
  );
}
