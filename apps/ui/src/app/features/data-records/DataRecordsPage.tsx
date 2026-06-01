import React from 'react';
import { useQuery } from '@tanstack/react-query';
import httpClient from '../../shared/api/httpClient';
import { DataRecordCard } from './DataRecordCard';
import { DataRecordForm } from './DataRecordForm';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';

interface DataRecord {
  _id: string;
  title: string;
  body: string;
  tags: string[];
  createdAt: string;
}

export function DataRecordsPage() {
  const { data: records = [], isLoading } = useQuery<DataRecord[]>({
    queryKey: ['records'],
    queryFn: async () => {
      const res = await httpClient.get<DataRecord[]>('/records');
      return res.data;
    },
  });

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-2xl mx-auto">
        <h1 className="text-2xl font-bold text-gray-800 mb-6">Data Records</h1>
        <p className="text-sm text-gray-500 mb-6">
          Records added here will be used as context by the AI during chat conversations.
        </p>

        <div className="mb-6">
          <DataRecordForm />
        </div>

        {isLoading ? (
          <LoadingSpinner />
        ) : records.length === 0 ? (
          <div className="text-center text-gray-400 py-12">
            <p>No records yet. Add your first record above.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {records.map((record) => (
              <DataRecordCard key={record._id} record={record} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
