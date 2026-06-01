import React from 'react';
import { useParams } from 'react-router-dom';
import { ChatInput } from './ChatInput';
import { MessageList } from './MessageList';
import { useStreamChat } from './useStreamChat';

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

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-gray-200 bg-white">
        <h2 className="text-sm font-medium text-gray-600">Conversation</h2>
      </div>
      <MessageList messages={messages} />
      <ChatInput onSend={sendMessage} disabled={isStreaming} />
    </div>
  );
}
