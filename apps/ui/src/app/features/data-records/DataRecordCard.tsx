import React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import httpClient from '../../shared/api/httpClient';

interface DataRecord {
  _id: string;
  title: string;
  body: string;
  tags: string[];
  createdAt: string;
}

interface DataRecordCardProps {
  record: DataRecord;
}

export function DataRecordCard({ record }: DataRecordCardProps) {
  const queryClient = useQueryClient();

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await httpClient.delete(`/records/${record._id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['records'] });
    },
  });

  return (
    <div className="bg-white rounded-lg shadow-sm p-4 border border-gray-100">
      <div className="flex justify-between items-start">
        <h3 className="font-medium text-gray-800">{record.title}</h3>
        <button
          onClick={() => deleteMutation.mutate()}
          disabled={deleteMutation.isPending}
          className="text-red-400 hover:text-red-600 text-sm disabled:opacity-50"
        >
          Delete
        </button>
      </div>
      <p className="text-sm text-gray-600 mt-2 whitespace-pre-wrap">{record.body}</p>
      {record.tags.length > 0 && (
        <div className="flex gap-1 mt-2 flex-wrap">
          {record.tags.map((tag) => (
            <span
              key={tag}
              className="bg-blue-100 text-blue-700 text-xs px-2 py-0.5 rounded-full"
            >
              {tag}
            </span>
          ))}
        </div>
      )}
      <p className="text-xs text-gray-400 mt-2">
        {new Date(record.createdAt).toLocaleDateString()}
      </p>
    </div>
  );
}
