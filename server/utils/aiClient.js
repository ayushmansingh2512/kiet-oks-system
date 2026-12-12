import axios from 'axios';

const fastApiClient = axios.create({
  baseURL: process.env.FASTAPI_URL || 'http://localhost:8000',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
    'X-Internal-API-Key': process.env.INTERNAL_API_KEY || '',
  },
});

export async function ingestToAI(payload) {
  const { data } = await fastApiClient.post('/ingest', payload);
  return data;
}

export async function deleteFromAI(sourceId) {
  try {
    const { data } = await fastApiClient.delete(`/ingest/${encodeURIComponent(sourceId)}`);
    return data;
  } catch (err) {
    console.warn(`AI delete cleanup warning for ${sourceId}:`, err.message);
    return null;
  }
}

export async function queryOksAI(payload) {
  const { data } = await fastApiClient.post('/query-oks', payload);
  return data;
}

export async function getAiHealth() {
  const { data } = await fastApiClient.get('/health', { timeout: 5000 });
  return data;
}
