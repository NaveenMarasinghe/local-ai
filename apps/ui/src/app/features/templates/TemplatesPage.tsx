import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DeleteConfirmDialog,
  useDeleteConfirm,
} from './components/DeleteConfirmDialog';
import { TemplateTable } from './components/TemplateTable';
import { useDeleteTemplate } from './hooks/useDeleteTemplate';
import { useTemplates } from './hooks/useTemplates';

export function TemplatesPage() {
  const navigate = useNavigate();
  const { data: templates, isLoading, isError } = useTemplates();
  const deleteTemplate = useDeleteTemplate();
  const confirm = useDeleteConfirm();

  const handleDeleteConfirm = () => {
    if (!confirm.targetId) return;
    deleteTemplate.mutate(confirm.targetId, {
      onSuccess: () => confirm.close(),
    });
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Templates</h1>
        <button
          onClick={() => navigate('/templates/new')}
          className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700"
        >
          Create Template
        </button>
      </div>

      {isLoading && (
        <p className="text-center text-gray-500 py-12">Loading templates…</p>
      )}

      {isError && (
        <p className="text-center text-red-500 py-12">
          Failed to load templates.
        </p>
      )}

      {templates && (
        <TemplateTable
          templates={templates}
          onDelete={(id, name) => confirm.open(id, name)}
        />
      )}

      {confirm.targetId && (
        <DeleteConfirmDialog
          templateName={confirm.targetName}
          onConfirm={handleDeleteConfirm}
          onCancel={confirm.close}
          isPending={deleteTemplate.isPending}
        />
      )}
    </div>
  );
}
