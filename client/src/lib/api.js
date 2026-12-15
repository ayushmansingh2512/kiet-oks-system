import axios from 'axios';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export const api = axios.create({
  baseURL: `${API_BASE}/api`,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('kiet_oks_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function getAiWsUrl(path = '/voice/web-test') {
  const base = (import.meta.env.VITE_AI_WS_URL || 'ws://localhost:8000').replace(/\/$/, '');
  return `${base}${path}`;
}
