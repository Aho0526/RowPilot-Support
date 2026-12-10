/**
 * editor.js — エッセイエディタモジュール
 * 自動保存（デバウンス）・文字数カウント・読み取り専用切替に対応
 */

const AUTOSAVE_DELAY_MS = 2500;  // 入力停止後 2.5秒でセーブ

// ================================================================
// Editor クラス
// ================================================================
export class Editor {
  /**
   * @param {HTMLTextAreaElement} textarea  エディタ textarea 要素
   * @param {HTMLElement} statusEl          保存ステータス表示要素
   * @param {HTMLElement} countEl           文字数カウント表示要素
   * @param {object} options
   * @param {number} options.essayId        エッセイ ID
   */
  constructor(textarea, statusEl, countEl, { essayId } = {}) {
    this.textarea = textarea;
    this.statusEl = statusEl;
    this.countEl = countEl;
    this.essayId = essayId ?? 1;
    this._timer = null;
    this._lastSavedContent = '';
    this._readOnly = true;

    this._setupHighlighter();
    this._bindEvents();
    this.setReadOnly(true, { muteBackground: false });
  }

  // ── 公開API ─────────────────────────────────────────────────

  /** 初期コンテンツを設定 */
  setContent(content) {
    this.textarea.value = content ?? '';
    this._lastSavedContent = this.textarea.value;
    if (window._paper) {
      window._paper.syncMasterToPaper();
      window._paper.updateTotalCharCount();
    } else {
      this._updateCount();
    }
    this._renderHighlight();
  }

  /** 読み取り専用モード切替（アーカイブ化済みのため常に編集不可） */
  setReadOnly(_enabled, { muteBackground = true } = {}) {
    this._readOnly = true;
    this.textarea.readOnly = true;
    this.textarea.classList.add('editor--readonly');
    if (this.textarea.parentNode) {
      this.textarea.parentNode.classList.toggle('editor-wrapper--readonly', muteBackground);
    }
  }

  /** 現在のコンテンツを取得 */
  getContent() {
    return this.textarea.value;
  }

  /** 手動保存（閲覧専用のため無効） */
  async forceSave() {
    clearTimeout(this._timer);
  }

  // ── プライベート ────────────────────────────────────────────

  _setupHighlighter() {
    if (!this.textarea) return;
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'editor-backdrop';

    const parent = this.textarea.parentNode;
    const wrapper = document.createElement('div');
    wrapper.className = 'editor-wrapper';

    parent.insertBefore(wrapper, this.textarea);
    wrapper.appendChild(this.backdrop);
    wrapper.appendChild(this.textarea);

    const syncScroll = () => {
      if (this.backdrop && this.textarea) {
        this.backdrop.scrollTop = this.textarea.scrollTop;
        this.backdrop.scrollLeft = this.textarea.scrollLeft;
      }
    };

    this.textarea.addEventListener('scroll', syncScroll);
    this._renderHighlight();
  }

  _renderHighlight() {
    if (!this.backdrop || !this.textarea) return;
    const val = this.textarea.value || '';
    const escaped = escapeHtml(val);
    const highlighted = escaped.replace(/(^|[^:])\/\/(.*)$/gm, '$1<span class="editor-comment">//$2</span>')
      + (val.endsWith('\n') ? '<br>&nbsp;' : '');
    this.backdrop.innerHTML = highlighted;
  }

  _bindEvents() {
    // 閲覧専用のため入力・保存イベントは無効化
    this.textarea.addEventListener('beforeinput', (e) => {
      e.preventDefault();
    });
  }

  _scheduleAutoSave() {
    // 閲覧専用のため無効
  }

  async _save() {
    // 閲覧専用のため無効
  }

  _updateCount() {
    if (window._paper) {
      window._paper.updateTotalCharCount();
      return;
    }
    if (!this.countEl) return;
    // 1. // 以降のコメントを除外
    const noComments = (this.textarea.value || '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    // 2. 【...】見出しヘッダーを除外
    const noHeaders = noComments.replace(/^【[^】]+】\s*$/gm, '');
    // 3. 基本情報フィールドの行を除外
    const noMeta = noHeaders.replace(/^(氏名|フリガナ|学校名|高校学科|選抜名|学部|学科|コース|受付番号)\s*:.*$/gm, '');
    // 4. スペース（半角・全角）および改行を除外してカウント
    const cleanLen = noMeta.replace(/\s/g, '').length;
    this.countEl.textContent = `${cleanLen.toLocaleString()} 字`;
    this.countEl.classList.remove('count--over');
  }

  _setStatus() {
    if (!this.statusEl) return;
    this.statusEl.textContent = '提出済み';
    this.statusEl.className = 'save-status status--saved';
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
