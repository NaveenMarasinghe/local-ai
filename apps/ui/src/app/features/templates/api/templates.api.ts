import axios from 'axios';
import {
  CreateTemplatePayload,
  Template,
  UpdateTemplatePayload,
} from './templates.types';

const ragApiBaseUrl =
  import.meta.env['VITE_RAG_API_BASE_URL'] ?? 'http://localhost:3002';

function ragClient(token: string) {
  return axios.create({
    baseURL: `${ragApiBaseUrl}/api`,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
}

export async function listTemplates(token: string): Promise<Template[]> {
  const response = await ragClient(token).get<Template[]>('/templates');
  return response.data;
}

export async function getTemplate(token: string, id: string): Promise<Template> {
  const response = await ragClient(token).get<Template>(`/templates/${id}`);
  return response.data;
}

export async function createTemplate(
  token: string,
  payload: CreateTemplatePayload,
): Promise<Template> {
  const response = await ragClient(token).post<Template>('/templates', payload);
  return response.data;
}

export async function updateTemplate(
  token: string,
  id: string,
  payload: UpdateTemplatePayload,
): Promise<Template> {
  const response = await ragClient(token).put<Template>(`/templates/${id}`, payload);
  return response.data;
}

export async function deleteTemplate(token: string, id: string): Promise<void> {
  await ragClient(token).delete(`/templates/${id}`);
}
