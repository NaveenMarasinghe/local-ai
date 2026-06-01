import axios from 'axios';

let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

const httpClient = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
});

httpClient.interceptors.request.use((config) => {
  if (authToken) {
    config.headers.Authorization = `Bearer ${authToken}`;
  }
  return config;
});

export default httpClient;
