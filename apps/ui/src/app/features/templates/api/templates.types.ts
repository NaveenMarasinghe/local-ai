export interface DataSource {
  label: string;
  endpoint: string;
  method: 'GET' | 'POST';
  queryParams?: Record<string, string>;
  bodyTemplate?: Record<string, unknown>;
  responseJsonPath?: string;
  maxResults?: number;
}

export interface Template {
  _id: string;
  name: string;
  roles: string[];
  systemPrompt: string;
  dataSources: DataSource[];
  model?: string;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateTemplatePayload {
  name: string;
  roles: string[];
  systemPrompt: string;
  dataSources: DataSource[];
  model?: string;
  active?: boolean;
}

export type UpdateTemplatePayload = Partial<CreateTemplatePayload>;
