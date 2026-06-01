import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import httpClient from '../../shared/api/httpClient';
import { useAuth } from '../auth/AuthContext';

interface Conversation {
  _id: string;
  title: string;
  createdAt: string;
}

export function Sidebar() {
  const navigate = useNavigate();
  const { logout, user } = useAuth();
  const queryClient = useQueryClient();

  const { data: conversations = [] } = useQuery<Conversation[]>({
    queryKey: ['conversations'],
    queryFn: async () => {
      const res = await httpClient.get<Conversation[]>('/conversations');
      return res.data;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await httpClient.post<Conversation>('/conversations', {
        title: 'New Conversation',
      });
      return res.data;
    },
    onSuccess: (newConv) => {
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      navigate(`/chat/${newConv._id}`);
    },
  });

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <aside className="w-64 bg-gray-900 text-white flex flex-col h-screen">
      <div className="p-4 border-b border-gray-700">
        <h1 className="text-lg font-bold">Local AI</h1>
      </div>

      <div className="p-3">
        <button
          onClick={() => createMutation.mutate()}
          disabled={createMutation.isPending}
          className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2 px-3 rounded-md text-sm disabled:opacity-50"
        >
          + New Conversation
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {conversations.map((conv) => (
          <Link
            key={conv._id}
            to={`/chat/${conv._id}`}
            className="block px-3 py-2 rounded-md text-sm text-gray-300 hover:bg-gray-700 hover:text-white truncate"
          >
            {conv.title}
          </Link>
        ))}
      </nav>

      <div className="p-3 border-t border-gray-700 space-y-1">
        <Link
          to="/records"
          className="block px-3 py-2 rounded-md text-sm text-gray-300 hover:bg-gray-700 hover:text-white"
        >
          Data Records
        </Link>
        {user?.roles.includes('admin') && (
          <Link
            to="/templates"
            className="block px-3 py-2 rounded-md text-sm text-gray-300 hover:bg-gray-700 hover:text-white"
          >
            Templates
          </Link>
        )}
        <button
          onClick={handleLogout}
          className="w-full text-left px-3 py-2 rounded-md text-sm text-gray-300 hover:bg-gray-700 hover:text-white"
        >
          Logout
        </button>
      </div>
    </aside>
  );
}
