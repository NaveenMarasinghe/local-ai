import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FetchedSource } from './data-source-fetcher.service';

export interface OllamaMessage {
  role: string;
  content: string;
}

interface ConversationMessage {
  role: string;
  content: string;
}

@Injectable()
export class ContextBuilderService {
  private readonly maxHistoryMessages: number;
  private readonly tokenBudget: number;

  constructor(private readonly configService: ConfigService) {
    this.maxHistoryMessages = parseInt(
      this.configService.get<string>('MAX_HISTORY_MESSAGES') ?? '10',
      10,
    );
    this.tokenBudget = parseInt(
      this.configService.get<string>('CONTEXT_TOKEN_BUDGET') ?? '2000',
      10,
    );
  }

  build(
    systemPrompt: string,
    fetchedSources: FetchedSource[],
    conversationHistory: ConversationMessage[],
    currentMessage: string,
  ): OllamaMessage[] {
    // 1. System prompt — never truncated
    const systemMessage: OllamaMessage = {
      role: 'system',
      content: systemPrompt,
    };

    // 2. Data context blocks
    const contextBlock = this.buildContextBlock(fetchedSources);
    const contextMessage: OllamaMessage = {
      role: 'system',
      content: contextBlock,
    };

    // 3. Conversation history (limited to maxHistoryMessages, oldest first)
    let history = conversationHistory.slice(-this.maxHistoryMessages);

    // 4. Current user message
    const userMessage: OllamaMessage = { role: 'user', content: currentMessage };

    // Build initial messages array
    let messages: OllamaMessage[] = [
      systemMessage,
      contextMessage,
      ...history,
      userMessage,
    ];

    // Apply token budget truncation
    messages = this.applyTokenBudget(
      messages,
      systemMessage,
      contextMessage,
      history,
      userMessage,
      fetchedSources,
    );

    return messages;
  }

  estimateTokens(messages: OllamaMessage[]): number {
    return Math.ceil(
      messages.reduce((sum, m) => sum + m.content.length, 0) / 4,
    );
  }

  private buildContextBlock(sources: FetchedSource[]): string {
    if (sources.length === 0) return '';
    return sources
      .map(
        (s) =>
          `[CONTEXT: ${s.label}]\n${s.items.map((item) => JSON.stringify(item)).join('\n')}\n[/CONTEXT]`,
      )
      .join('\n\n');
  }

  private applyTokenBudget(
    messages: OllamaMessage[],
    systemMessage: OllamaMessage,
    contextMessage: OllamaMessage,
    history: OllamaMessage[],
    userMessage: OllamaMessage,
    fetchedSources: FetchedSource[],
  ): OllamaMessage[] {
    if (this.estimateTokens(messages) <= this.tokenBudget) {
      return messages;
    }

    // Truncation priority: oldest history first, then data source items (last source backwards)
    let truncatedHistory = [...history];
    const mutableSources = fetchedSources.map((s) => ({ ...s, items: [...s.items] }));

    // Remove oldest history messages one by one
    while (truncatedHistory.length > 0) {
      truncatedHistory = truncatedHistory.slice(1);
      const current = [
        systemMessage,
        { role: 'system', content: this.buildContextBlock(mutableSources) },
        ...truncatedHistory,
        userMessage,
      ];
      if (this.estimateTokens(current) <= this.tokenBudget) {
        return current;
      }
    }

    // Remove data source items from last source backwards
    for (let i = mutableSources.length - 1; i >= 0; i--) {
      while (mutableSources[i].items.length > 0) {
        mutableSources[i].items.pop();
        const current = [
          systemMessage,
          { role: 'system', content: this.buildContextBlock(mutableSources) },
          userMessage,
        ];
        if (this.estimateTokens(current) <= this.tokenBudget) {
          return current;
        }
      }
    }

    // Still over budget — return minimal set (system prompt + user message)
    return [systemMessage, userMessage];
  }
}
