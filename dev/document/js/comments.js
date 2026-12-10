/**
 * comments.js — コメントパネルモジュール
 * - 生徒モード: 全先生のコメントを一覧で表示
 * - 先生モード: 自端末のドラフト/提出済み表示、他先生のレビューは別セクションで一覧表示
 */

const renderMarkdown = (text) => {
  if (typeof window.marked !== 'undefined') {
    return window.marked.parse(text || '');
  }
  return `<pre style="white-space:pre-wrap">${escapeHtml(text || '')}</pre>`;
};

const escapeHtml = (str) =>
  String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const parseUtcDate = (dateStr) => {
  if (!dateStr) return null;
  let str = String(dateStr).trim();
  if (!str.endsWith('Z') && !str.includes('+')) {
    str = str.replace(' ', 'T') + 'Z';
  }
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
};

const formatDateJST = (dateStr) => {
  const d = parseUtcDate(dateStr);
  if (!d) return '';
  return d.toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const AUTOSAVE_DELAY_MS = 1500;

export class Comments {
  constructor(container, { onReviewSelect, onAddReview, onSaveReview, onDraftRestore } = {}) {
    this.container = container;
    this.onReviewSelect = onReviewSelect ?? (() => {});
    this.onAddReview = onAddReview ?? (() => {});
    this.onSaveReview = onSaveReview ?? (() => {});
    this.onDraftRestore = onDraftRestore ?? (() => {});

    this._timer = null;
    this._lastSavedComment = '';
    this._lastSavedName = '';
    this._editable = false;
    this._reviews = [];
    this._activeReviewId = null;
    this._pendingDraft = null; // 旧バージョンの未提出ドラフト引き継ぎ用
    this._hasVersionRequest = false; // 生徒がレビュー依頼を送ったか否か
    this._collapsedComments = new Set(); // 折りたたまれたコメントIDのセット

    this._build();
  }

  /**
   * レビューデータをセット
   * @param {Array} reviews
   * @param {number|null} activeReviewId
   * @param {boolean} hasVersionRequest 生徒がレビュー依頼を送ったか否か（バージョンあり = true）
   */
  setContent(reviews, activeReviewId, hasVersionRequest = false) {
    const prevActiveId = this._activeReviewId;
    this._reviews = reviews || [];
    this._activeReviewId = activeReviewId;
    this._hasVersionRequest = hasVersionRequest;

    // 先生モードで入力中（フォーカスあり）かつアクティブIDも変わっていない場合はレンダーしない
    if (this._editable && prevActiveId === activeReviewId) {
      const focused = document.activeElement;
      const isEditingComment = focused && this.container.contains(focused) &&
        (focused.matches('.cm-textarea') || focused.matches('.cm-teacher-name-input'));
      if (isEditingComment) return;
    }

    this._render();
  }

  /** 編集可否（先生モードかどうか）をセット */
  setEditable(enabled) {
    if (this._editable === enabled) return; // 変化なければスキップ
    this._editable = enabled;
    this._render();
  }

  /**
   * 引き継ぎ用ドラフトをセット（生徒の次回依頼で旧バージョンの未提出があった場合）
   * @param {{ teacherName: string, comment: string, savedAt: number } | null} draft
   */
  setPendingDraft(draft) {
    this._pendingDraft = draft;
    if (this._editable) {
      this._render();
    }
  }

  /** 現在の編集中のコメント内容を取得 */
  getContent() {
    const textarea = this.container.querySelector('.cm-textarea');
    return textarea ? textarea.value : '';
  }

  /** 手動保存（閲覧専用のため無効） */
  async forceSave() {
    clearTimeout(this._timer);
  }

  _build() {
    this.container.innerHTML = `<div class="cm-dynamic-content"></div>`;
    this._contentEl = this.container.querySelector('.cm-dynamic-content');
  }

  _render() {
    if (this._editable) {
      this._renderTeacherView();
    } else {
      this._renderStudentView();
    }
  }

  /** 先生モード用表示 */
  _renderTeacherView() {
    const myReview = this._reviews.find(r => r.is_mine) || null;
    const otherReviews = this._reviews.filter(r => !r.is_mine && r.submitted_at);

    // レビュー依頼なし（バージョン自体がまだない）
    if (!this._hasVersionRequest && this._reviews.length === 0) {
      this._contentEl.innerHTML = `
        <div class="cm-notice cm-notice--warning" style="margin: 16px;">
          ⚠️ 生徒が「レビュー依頼」を送信すると、添削を開始できます。
        </div>
      `;
      return;
    }

    // バージョンはあるがマイレビューがまだない（閲覧専用のため新規作成不可）
    if (!myReview) {
      this._contentEl.innerHTML = `
        <div class="cm-notice cm-notice--default" style="margin: 16px;">
          提出済みのため新規添削はできません（閲覧専用）
        </div>
        ${this._renderOtherReviewsSection(otherReviews)}
      `;
      return;
    }

    // マイレビューが存在する（閲覧専用のため常に編集不可）
    this._activeReviewId = myReview.id;
    this._lastSavedComment = myReview.markdown_comment || '';
    this._lastSavedName = myReview.teacher_name || '';

    const isSubmitted = !!myReview.submitted_at;

    this._contentEl.innerHTML = `
      <div class="cm-header" style="padding: 12px; display: flex; flex-direction: column; gap: 8px; border-bottom: 1px solid var(--color-border-light);">
        <div style="display: flex; align-items: center; gap: 8px; width: 100%;">
          <label style="font-size: 12px; font-weight: 600; min-width: 60px;">先生の名前:</label>
          <input type="text" class="cm-teacher-name-input" value="${escapeHtml(myReview.teacher_name || '')}" placeholder="先生の名前" style="flex: 1; padding: 6px 10px; font-size: 12px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: var(--color-bg);" readonly>
        </div>
        <span class="cm-status cm-status--saved" aria-live="polite" style="font-size: 11px;">閲覧専用</span>
      </div>
      <div class="cm-body" style="display: flex; flex-direction: column; padding: 12px; flex-shrink: 0;">
        <textarea
          class="cm-textarea"
          placeholder="先生のコメントはありません"
          spellcheck="false"
          aria-label="レビューコメント"
          style="width: 100%; min-height: 200px; height: 220px; padding: 12px; font-family: var(--font-sans); font-size: 13.5px; line-height: 1.6; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-bg); resize: vertical; color: var(--color-text-primary);"
          readonly
        >${escapeHtml(myReview.markdown_comment || '')}</textarea>
      </div>
      <div class="cm-notice cm-notice--default" style="margin: 0 12px 12px 12px; font-size:12px; flex-shrink: 0;">${isSubmitted ? 'この添削は提出済みです（編集不可）' : '提出済みのため編集できません（閲覧専用）'}</div>
      ${this._renderOtherReviewsSection(otherReviews)}
    `;

    this._statusEl = this._contentEl.querySelector('.cm-status');
  }

  /** 他の先生のレビューセクションをレンダリング */
  _renderOtherReviewsSection(otherReviews) {
    if (otherReviews.length === 0) return '';

    const cards = otherReviews.map((r, index) => {
      const name = r.teacher_name ? `${r.teacher_name}先生` : `先生 ${index + 1}`;
      const commentHtml = renderMarkdown(r.markdown_comment);
      const timeStr = formatDateJST(r.submitted_at);
      const isCollapsed = this._collapsedComments.has(r.id);
      return `
        <div class="cm-card ${isCollapsed ? 'cm-card--collapsed' : ''}" data-review-id="${r.id}" style="background: var(--color-surface); border: 1px solid var(--color-border-light); border-radius: var(--radius-md); padding: 12px; margin-bottom: 8px;">
          <div class="cm-card-header" title="クリックして最小化/展開" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: ${isCollapsed ? '0' : '8px'}; cursor: pointer; user-select: none;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <span class="cm-card-collapse-icon" style="font-size: 10px; color: var(--color-text-muted);">${isCollapsed ? '▶' : '▼'}</span>
              <span style="font-weight: 600; font-size: 12px; color: var(--color-text-muted);">${escapeHtml(name)}（提出済み）</span>
            </div>
            <span style="font-size: 11px; color: var(--color-text-muted);">${timeStr}</span>
          </div>
          <div class="cm-card-body" style="font-size: 13px; line-height: 1.6; color: var(--color-text-primary); ${isCollapsed ? 'display: none;' : ''}">${commentHtml}</div>
        </div>
      `;
    }).join('');

    return `
      <div style="margin: 0 12px 12px 12px; padding-top: 12px; border-top: 1px solid var(--color-border-light); flex-shrink: 0;">
        <p style="font-size: 11px; font-weight: 600; color: var(--color-text-muted); margin: 0 0 8px 0; text-transform: uppercase; letter-spacing: 0.05em;">他の先生のレビュー</p>
        ${cards}
      </div>
    `;
  }

  /** 生徒モード用表示: 提出された全先生のコメントをカード形式で縦並び表示 */
  _renderStudentView() {
    // 提出済みのレビューのみをフィルタ
    const submittedReviews = this._reviews.filter(r => !!r.submitted_at);

    if (submittedReviews.length === 0) {
      this._contentEl.innerHTML = `
        <div style="padding: 24px; text-align: center; color: var(--color-text-muted);">
          <p class="cm-empty">先生からのコメントはまだありません。</p>
        </div>
      `;
      return;
    }

    const cards = submittedReviews.map((r, index) => {
      const name = r.teacher_name ? `${r.teacher_name}先生` : `先生 ${index + 1}`;
      const commentHtml = renderMarkdown(r.markdown_comment);
      const timeStr = formatDateJST(r.submitted_at);
      const isCollapsed = this._collapsedComments.has(r.id);

      return `
        <div class="cm-card ${isCollapsed ? 'cm-card--collapsed' : ''}" data-review-id="${r.id}" style="background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: 16px; margin: 12px; box-shadow: var(--shadow-sm);">
          <div class="cm-card-header" title="クリックして最小化/展開" style="display: flex; justify-content: space-between; align-items: center; border-bottom: ${isCollapsed ? 'none' : '1px solid var(--color-border-light)'}; padding-bottom: ${isCollapsed ? '0' : '8px'}; margin-bottom: ${isCollapsed ? '0' : '12px'}; cursor: pointer; user-select: none;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <span class="cm-card-collapse-icon" style="font-size: 10px; color: var(--color-text-muted); width: 14px; text-align: center;">${isCollapsed ? '▶' : '▼'}</span>
              <span style="font-weight: 600; font-size: 14px; color: var(--color-accent);">${escapeHtml(name)}からのアドバイス</span>
            </div>
            <span style="font-size: 11px; color: var(--color-text-muted);">${timeStr}</span>
          </div>
          <div class="cm-card-body" style="font-size: 13.5px; line-height: 1.6; color: var(--color-text-primary); white-space: pre-wrap; ${isCollapsed ? 'display: none;' : ''}">
            ${commentHtml}
          </div>
        </div>
      `;
    }).join('');

    this._contentEl.innerHTML = `
      <div style="display: flex; flex-direction: column; min-height: 100%;">
        ${cards}
      </div>
    `;

    // コメントカード折りたたみイベント登録
    this._contentEl.querySelectorAll('.cm-card').forEach(card => {
      const header = card.querySelector('.cm-card-header');
      const body = card.querySelector('.cm-card-body');
      const icon = card.querySelector('.cm-card-collapse-icon');
      const rId = parseInt(card.dataset.reviewId, 10);

      header?.addEventListener('click', () => {
        const currentlyCollapsed = this._collapsedComments.has(rId);
        if (currentlyCollapsed) {
          this._collapsedComments.delete(rId);
          body.style.display = '';
          icon.textContent = '▼';
          header.style.borderBottom = '1px solid var(--color-border-light)';
          header.style.paddingBottom = '8px';
          header.style.marginBottom = '12px';
          card.classList.remove('cm-card--collapsed');
        } else {
          this._collapsedComments.add(rId);
          body.style.display = 'none';
          icon.textContent = '▶';
          header.style.borderBottom = 'none';
          header.style.paddingBottom = '0';
          header.style.marginBottom = '0';
          card.classList.add('cm-card--collapsed');
        }
      });
    });
  }

  _scheduleAutoSave() {
    // 閲覧専用のため無効
  }

  async _save() {
    // 閲覧専用のため無効
  }

  _setStatus(state) {
    if (!this._statusEl) return;
    const labels = {
      editing: '入力中...',
      saving:  '保存中...',
      saved:   '自動保存済み',
      error:   '保存失敗',
    };
    this._statusEl.textContent = labels[state] ?? '';
    this._statusEl.className = `cm-status cm-status--${state}`;
  }
}
