import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  pending?: boolean;
}
export function useStreamChat(conversationId: string) {
  const { token, logout } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  // Load conversation history when conversationId changes
  useEffect(() => {
    if (!conversationId || !token) return;
    setMessages([]);

    fetch(`/api/conversations/${conversationId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((data: { messages: Array<{ _id: string; role: 'user' | 'assistant'; content: string }> }) => {
        if (data.messages) {
          setMessages(
            data.messages.map((m) => ({
              id: m._id,
              role: m.role,
              content: m.content,
            })),
          );
        }
      })
      .catch(() => {/* ignore, will show empty */});
  }, [conversationId, token]);

  const sendMessage = useCallback(
    async (text: string, templateId?: string): Promise<void> => {
      if (!text.trim() || isStreaming || !token) return;

      const userMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        content: text,
      };
      const pendingMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '',
        pending: true,
      };

      setMessages((prev) => [...prev, userMsg, pendingMsg]);
      setIsStreaming(true);

      try {
        const response = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            conversationId,
            message: text,
            ...(templateId ? { templateId } : {}),
          }),
        });

        if (!response.ok) {
          if (response.status === 401) {
            logout();
            return;
          }
          const body = await response.json() as { error?: string };
          const errorText =
            body.error === 'PROMPT_INJECTION_DETECTED'
              ? 'Message blocked: potential injection attempt detected.'
              : `Error: ${response.status}`;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pendingMsg.id
                ? { ...m, content: errorText, pending: false }
                : m,
            ),
          );
          return;
        }

        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let currentEvent = 'delta';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            if (line.startsWith('event:')) {
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              const jsonStr = line.slice(5).trim();
              if (!jsonStr) continue;
              try {
                const parsed = JSON.parse(jsonStr) as { token?: string; error?: string };
                if (currentEvent === 'error' || parsed.error) {
                  const errText =
                    parsed.error === 'PROMPT_INJECTION_DETECTED'
                      ? 'Message blocked: potential injection attempt detected.'
                      : parsed.error === 'SERVICE_UNAVAILABLE'
                      ? 'AI service is temporarily unavailable. Please try again.'
                      : `Error: ${parsed.error ?? 'Unknown error'}`;
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === pendingMsg.id
                        ? { ...m, content: errText, pending: false }
                        : m,
                    ),
                  );
                } else if (parsed.token) {
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === pendingMsg.id
                        ? { ...m, content: m.content + parsed.token }
                        : m,
                    ),
                  );
                }
              } catch {
                /* non-JSON line, skip */
              }
              currentEvent = 'delta';
            }
          }
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingMsg.id ? { ...m, pending: false } : m,
          ),
        );
      } catch {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingMsg.id
              ? { ...m, content: 'Connection error. Please try again.', pending: false }
              : m,
          ),
        );
      } finally {
        setIsStreaming(false);
      }
    },
    [conversationId, isStreaming, token],
  );

  return { messages, sendMessage, isStreaming };
}
