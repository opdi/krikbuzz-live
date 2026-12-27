import { useAuthStore } from '../store/useAuthStore.js';

const API_BASE = import.meta.env?.VITE_API_BASE_URL || 'http://localhost:4000';

export class ApiError extends Error {
  constructor(message, status = 0, details = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = Array.isArray(details) ? details.map(String) : [];
  }
}

async function parseResponseBody(res) {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      return { data: await res.json(), text: '' };
    } catch {
      return { data: null, text: '' };
    }
  }
  try {
    const text = await res.text();
    return { data: null, text: text.trim() };
  } catch {
    return { data: null, text: '' };
  }
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Network error. Please check your connection.', 0, []);
  }

  const { data, text } = await parseResponseBody(res);

  if (!res.ok) {
    if (res.status === 401 && token) {
      useAuthStore.getState().logout();
    }
    const message = data?.error || text || `Request failed (${res.status})`;
    const details = Array.isArray(data?.details) ? data.details : [];
    throw new ApiError(message, res.status, details);
  }

  return data;
}

export const apiClient = {
  signup({ email, password, name }) {
    return request('/api/auth/signup', {
      method: 'POST',
      body: { email, password, name },
    });
  },

  login({ email, password }) {
    return request('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
  },

  getMatches() {
    return request('/api/matches');
  },

  getBalls(matchId, since = 0) {
    return request(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`);
  },

  submitPrediction(matchId, { innings, over, bucket }, token) {
    return request(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: 'POST',
      body: { innings, over, bucket },
      token,
    });
  },

  getMyPredictions(matchId, token) {
    return request(`/api/matches/${encodeURIComponent(matchId)}/predictions/me`, {
      token,
    });
  },

  getLeaderboard(matchId) {
    return request(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`);
  },

  sendChat(matchId, text, token) {
    return request(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      body: { text },
      token,
    });
  },

  askMatch(matchId, question, token) {
    return request(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: { question },
      token,
    });
  },
};
