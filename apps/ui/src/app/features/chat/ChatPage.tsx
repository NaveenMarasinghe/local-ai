import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ChatInput } from './ChatInput';
import { MessageList } from './MessageList';
import { useStreamChat } from './useStreamChat';
import { useTemplates } from '../templates/hooks/useTemplates';

export function ChatPage() {
  const { conversationId } = useParams<{ conversationId: string }>();

  if (!conversationId) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400">
        <div className="text-center">
          <p className="text-lg font-medium">Welcome to Local AI</p>
          <p className="text-sm mt-1">Create a new conversation from the sidebar to get started.</p>
        </div>
      </div>
    );
  }

  return <ChatView conversationId={conversationId} />;
}

function ChatView({ conversationId }: { conversationId: string }) {
  const { messages, sendMessage, isStreaming } = useStreamChat(conversationId);
  const { data: templates = [] } = useTemplates();
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');

  const activeTemplates = templates.filter((t) => t.active);

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-gray-200 bg-white flex items-center justify-between gap-4">
        <h2 className="text-sm font-medium text-gray-600 shrink-0">Conversation</h2>
        <div className="flex items-center gap-2">
          <label htmlFor="template-select" className="text-xs text-gray-500 shrink-0">
            Template:
          </label>
          <select
            id="template-select"
            value={selectedTemplateId}
            onChange={(e) => setSelectedTemplateId(e.target.value)}
            disabled={isStreaming}
            className="text-sm border border-gray-300 rounded-md px-2 py-1 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 bg-white max-w-xs"
          >
            <option value="">None (direct chat)</option>
            {activeTemplates.map((t) => (
              <option key={t._id} value={t._id}>
                {t.name}
              </option>
            ))}
          </select>
          {selectedTemplateId && (
            <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">
              RAG
            </span>
          )}
        </div>
      </div>
      <MessageList messages={messages} />
      <ChatInput
        onSend={sendMessage}
        disabled={isStreaming}
        templateId={selectedTemplateId || undefined}
      />
    </div>
  );
}
