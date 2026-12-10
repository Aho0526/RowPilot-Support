/**
 * api.js — API 通信モジュール
 * バックエンド (Cloudflare Workers) との全通信を集約
 */

// 開発時は localhost:8787、本番は同じドメインの /document/api を使用
const API_BASE = (() => {
  const { hostname, protocol } = window.location;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || !hostname || protocol === 'file:') {
    return 'http://localhost:8787/document/api';
  }
  return '/document/api';
})();

/**
 * 汎用 fetch ラッパー
 */
async function request(method, path, body = null) {
  const opts = {
    method,
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
    },
  };
  if (body !== null) opts.body = JSON.stringify(body);

  // タイムスタンプパラメータを付与してブラウザ/CDNキャッシュを完全バイパス
  const separator = path.includes('?') ? '&' : '?';
  const url = `${API_BASE}${path}${separator}_t=${Date.now()}`;

  const res = await fetch(url, opts);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return res.json();
}

// ── Essays ───────────────────────────────────────────────────────

/** エッセイ取得（最新バージョン含む） */
export const getEssay = (essayId) =>
  request('GET', `/essays/${essayId}`);

/** 自動保存（提出済み・閲覧専用のため無効化） */
export const saveEssay = () =>
  Promise.reject(new Error('提出済みのため編集できません'));

/** レビュー依頼（提出済み・閲覧専用のため無効化） */
export const requestReview = () =>
  Promise.reject(new Error('提出済みのため編集できません'));

/** バージョン一覧取得 */
export const getVersions = (essayId) =>
  request('GET', `/essays/${essayId}/versions`);

/** 特定バージョンの内容取得 */
export const getVersion = (essayId, versionId) =>
  request('GET', `/essays/${essayId}/versions/${versionId}`);

// ── Reviews ──────────────────────────────────────────────────────

/**
 * バージョンに紐づくレビュー取得
 * @param {number} versionId
 * @param {string} [deviceId] 指定すると is_mine フラグが付与される
 */
export const getReview = (versionId, deviceId = '') => {
  const q = deviceId ? `version_id=${versionId}&device_id=${encodeURIComponent(deviceId)}` : `version_id=${versionId}`;
  return request('GET', `/reviews?${q}`);
};

/** レビュー新規作成（提出済み・閲覧専用のため無効化） */
export const createReview = () =>
  Promise.reject(new Error('提出済みのため編集できません'));

/** レビュー更新（提出済み・閲覧専用のため無効化） */
export const updateReview = () =>
  Promise.reject(new Error('提出済みのため編集できません'));

/** レビュー提出確定（提出済み・閲覧専用のため無効化） */
export const submitReview = () =>
  Promise.reject(new Error('提出済みのため編集できません'));
