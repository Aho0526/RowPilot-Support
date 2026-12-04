(function () {
  "use strict";

  // API エンドポイント設定
  // カスタムドメイン api.rowpilot.jp を設定した場合はこちらを優先利用可能
  const API_BASE = (() => {
    if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
      const override = new URLSearchParams(location.search).get("api");
      if (override) return override.replace(/\/$/, "");
    }
    return "https://rowpilot-api.rowpilot-jp.workers.dev";
  })();

  const SESSION_STORAGE_KEY = "rowpilot_web_fallback_token";

  const state = {
    slugOrId: null,
    publicTeam: null,
    dashboard: null,
    filteredWorkouts: [],
    webToken: null,
    appSessionId: null,
    appCode: null,
    appExpiresAtMs: 0,
    pollTimer: null,
    countdownTimer: null,
    activeViewTab: "feed",
    hasAppliedAutoPeriod: false,
    membersMap: new Map(),
    seenAthletes: new Map(),
    prIds: new Set(),
    selectedLbPiece: "2000m",
    highlightedSessionId: null,
    overlaySelectedAthletes: [],
    currentModalWorkout: null,
    currentModalSeriesMetric: "split_sec",
    hasMoreWorkouts: false,
    isLoadingMoreWorkouts: false,
    isLiveMapOpen: false,
    liveSessions: [],
    livePollTimer: null,
    liveMapInstance: null,
    liveTileLayers: null,
    liveActiveLayer: "satellite",
    liveMarkers: new Map(),
    liveSelectedUserId: null,
    liveHasAutoFitted: false,
    liveFastMode: false,
    livePollIntervalMs: 5000
  };

  const TA = window.TeamsAnalytics || {};
  const STRUCTURED_SUMMARY_KEYS = new Set([
    "splits",
    "series",
    "route",
    "weather",
    "tide",
    "tags",
    "crewMemberIds",
    "managerSessionId",
    "rpe",
    "weightKg"
  ]);

  // ── DOM Helpers ──
  const $ = (id) => document.getElementById(id);
  const tr = (key, fallback, vars) =>
    window.TeamsI18n && typeof window.TeamsI18n.t === "function"
      ? window.TeamsI18n.t(key, vars) || fallback
      : fallback;

  function setLoadingMessage(message) {
    const el = $("loading-status-text");
    if (el) {
      el.textContent = message || tr("loading", "読み込み中...");
    }
  }

  function showOnlyView(viewId) {
    const ids = ["view-loading", "view-not-found", "view-set-password", "view-auth", "view-dashboard", "view-live-map"];
    for (const id of ids) {
      const el = $(id);
      if (el) el.hidden = id !== viewId;
    }
    const isLiveView = viewId === "view-live-map";
    state.isLiveMapOpen = isLiveView;
    if (!isLiveView) {
      stopLiveMapPolling();
    }
    updateLiveMonitorHeaderButton();
    const showPortalNav = viewId === "view-auth" || viewId === "view-not-found" || viewId === "view-set-password";
    document.body.classList.toggle("show-portal-nav", showPortalNav);
    if (!showPortalNav) {
      const mobileMenu = $("mobile-menu");
      const navToggle = $("nav-toggle");
      if (mobileMenu) mobileMenu.classList.remove("open");
      if (navToggle) navToggle.classList.remove("open");
    }
  }

  function showToast(message) {
    const el = $("toast");
    el.textContent = message;
    el.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.hidden = true;
    }, 3200);
  }

  function clearElement(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function formatUserErrorMessage(err, fallback) {
    const raw = err && typeof err.message === "string" ? err.message.trim() : "";
    const lower = raw.toLowerCase();

    if (
      (err && err.name === "TypeError") ||
      lower.includes("failed to fetch") ||
      lower.includes("load failed") ||
      lower.includes("networkerror") ||
      lower.includes("network request failed")
    ) {
      return tr("errNetwork", "通信エラーが発生しました。通信環境をご確認のうえ、時間をおいて再度お試しください。");
    }

    if (/\bunauthorized\b|\bforbidden\b/.test(lower)) {
      return tr("errAuth", "認証が無効になっているか、この操作を行う権限がありません。再ログインしても解決しない場合は、サポートページからお問い合わせください。");
    }

    if (
      lower.includes("internal server error") ||
      lower.includes("unexpected token") ||
      lower.includes("json")
    ) {
      return tr("errServer", "サーバーとの通信中にエラーが発生しました。時間をおいて再度お試しいただくか、解決しない場合はサポートページからお問い合わせください。");
    }

    if (raw && !/^[A-Za-z0-9\s.,:;!?\-_()]+$/.test(raw)) {
      return raw;
    }

    return fallback || tr("errGeneric", "エラーが発生しました。通信環境をご確認のうえ、解決しない場合はサポートページからお問い合わせください。");
  }

  // ── Token / API Fetch Helper ──
  function isCrossSiteApi() {
    try {
      const apiHost = new URL(API_BASE).hostname;
      return !(
        (location.hostname === "rowpilot.jp" || location.hostname.endsWith(".rowpilot.jp")) &&
        (apiHost === "rowpilot.jp" || apiHost.endsWith(".rowpilot.jp"))
      );
    } catch {
      return true;
    }
  }

  function saveFallbackTokenIfNeeded(token) {
    if (!token) return;
    state.webToken = token;
    if (isCrossSiteApi()) {
      try {
        sessionStorage.setItem(SESSION_STORAGE_KEY, token);
      } catch {
        // ストレージ無効時は無視
      }
      try {
        localStorage.setItem(SESSION_STORAGE_KEY, token);
      } catch {
        // ストレージ無効時は無視
      }
    }
  }

  function clearFallbackToken() {
    state.webToken = null;
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // 無視
    }
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // 無視
    }
  }

  function getFallbackToken() {
    if (state.webToken) return state.webToken;
    if (!isCrossSiteApi()) return null;
    try {
      const fromSession = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (fromSession) {
        state.webToken = fromSession;
        return fromSession;
      }
    } catch {
      // 無視
    }
    try {
      const fromLocal = localStorage.getItem(SESSION_STORAGE_KEY);
      if (fromLocal) {
        state.webToken = fromLocal;
        try {
          sessionStorage.setItem(SESSION_STORAGE_KEY, fromLocal);
        } catch {
          // 無視
        }
        return fromLocal;
      }
    } catch {
      // 無視
    }
    return null;
  }

  async function apiFetch(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const fallback = getFallbackToken();
    if (fallback && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${fallback}`);
    }
    return fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      credentials: "include"
    });
  }

  // ── Formatting Helpers ──
  function formatDistance(meters) {
    const n = Number(meters);
    if (!Number.isFinite(n) || n <= 0) return "-";
    if (n >= 1000) return `${(n / 1000).toFixed(1)} km`;
    return `${Math.round(n)} m`;
  }

  function formatDuration(sec) {
    const n = Number(sec);
    if (!Number.isFinite(n) || n < 0) return "-";
    const totalTenths = Math.round(n * 10);
    const hours = Math.floor(totalTenths / 36000);
    const mins = Math.floor((totalTenths % 36000) / 600);
    const secs = Math.floor((totalTenths % 600) / 10);
    const tenths = totalTenths % 10;
    if (hours > 0) {
      return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
    }
    return `${mins}:${String(secs).padStart(2, "0")}.${tenths}`;
  }

  function formatSplit(sec) {
    const n = Number(sec);
    if (!Number.isFinite(n) || n <= 0) return "-";
    const totalTenths = Math.round(n * 10);
    const mins = Math.floor(totalTenths / 600);
    const secs = Math.floor((totalTenths % 600) / 10);
    const tenths = totalTenths % 10;
    return `${mins}:${String(secs).padStart(2, "0")}.${tenths}`;
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return "-";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return d.toLocaleString("ja-JP", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatShortDate(isoStr) {
    if (!isoStr) return "-";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const hours = String(d.getHours()).padStart(2, "0");
    const mins = String(d.getMinutes()).padStart(2, "0");
    return `${month}/${day} ${hours}:${mins}`;
  }

  function roleLabel(role) {
    switch ((role || "").toLowerCase()) {
      case "owner": return tr("roleOwner", "最高管理者");
      case "admin": return tr("roleAdmin", "管理者");
      case "manager": return tr("roleManager", "マネージャー");
      case "athlete": return tr("roleAthlete", "選手");
      case "coach": return tr("roleCoach", "Webコーチ");
      case "viewer": return tr("roleViewer", "閲覧専用");
      default: return role || "-";
    }
  }

  function normalizeWorkoutType(type) {
    return (type || "").trim().toLowerCase();
  }

  function isErgType(type) {
    const t = normalizeWorkoutType(type);
    return t === "erg" || t === "indoor";
  }

  function isOnWaterType(type) {
    const t = normalizeWorkoutType(type);
    return t === "onwater" || t === "water" || t === "gps" || t === "outdoor";
  }

  function workoutTypeClass(type) {
    if (isErgType(type)) return "erg";
    if (isOnWaterType(type)) return "onwater";
    return "other";
  }

  function workoutTypeLabel(type) {
    if (isErgType(type)) return tr("optErg", "エルゴ");
    if (isOnWaterType(type)) return tr("optWater", "水上");
    return type || tr("catOther", "その他");
  }

  // ── Route Extraction ──
  function extractSlugOrId() {
    const params = new URLSearchParams(location.search);
    const qSlug = params.get("slug");
    if (qSlug && qSlug.trim()) return qSlug.trim();

    const m = location.pathname.match(/^(?:\/(?:en|de|fr|es|it|zh|ko))?\/teams\/([^\/]+)\/?$/i);
    if (m && m[1] && m[1] !== "index.html") {
      return decodeURIComponent(m[1]);
    }
    return null;
  }

  function buildTeamUrl(key) {
    const safeKey = String(key || "").trim();
    const curLang = window.TeamsI18n && typeof window.TeamsI18n.getLang === "function" ? window.TeamsI18n.getLang() : "ja";
    const langSuffix = curLang && curLang !== "ja" ? `?lang=${encodeURIComponent(curLang)}` : "";
    if (!safeKey || !/^[a-zA-Z0-9_-]+$/.test(safeKey)) {
      return `/teams/${langSuffix}`;
    }
    return `/teams/${encodeURIComponent(safeKey)}/${langSuffix}`;
  }

  function extractSlugInput(value) {
    let raw = String(value || "").trim();
    if (!raw) return "";
    if (/^https?:\/\//i.test(raw) || raw.includes("rowpilot.jp/")) {
      try {
        const normalizedUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        raw = new URL(normalizedUrl).pathname;
      } catch {
        // URL解析に失敗した場合はそのまま扱う
      }
    }
    const teamsMatch = raw.match(/\/teams\/([^\/?#]+)/i);
    if (teamsMatch && teamsMatch[1]) {
      raw = decodeURIComponent(teamsMatch[1]);
    }
    return raw.replace(/^\/+|\/+$/g, "");
  }

  // ── Initialization ──
  async function init() {
    if (window.TeamsI18n && typeof window.TeamsI18n.applyStaticDomTranslations === "function") {
      window.TeamsI18n.applyStaticDomTranslations();
    }
    bindUIEvents();
    state.slugOrId = extractSlugOrId();

    const params = new URLSearchParams(location.search);
    const inviteToken = params.get("token");
    const mode = params.get("mode");

    // ルートポータル (/teams/) の場合
    if (!state.slugOrId) {
      document.title = "Team Web — RowPilot";
      setLoadingMessage(tr("authenticating", "認証中..."));
      try {
        const meRes = await apiFetch("/web/me");
        if (meRes.status === 401) {
          clearFallbackToken();
        } else if (meRes.ok) {
          const me = await meRes.json();
          if (me.authenticated && (me.team_slug || me.team_id)) {
            setLoadingMessage(tr("authenticatingRedirect", "認証中... チームページへ移動しています"));
            location.assign(buildTeamUrl(me.team_slug || me.team_id));
            return;
          }
          if (me.authenticated === false) {
            clearFallbackToken();
          }
        }
      } catch {
        // 未ログインとしてポータル表示を続行
      }
      enterAuthView();
      return;
    }

    // チーム指定あり: 公開情報取得
    setLoadingMessage(tr("loading", "読み込み中..."));
    try {
      const pubRes = await apiFetch(`/web/teams/${encodeURIComponent(state.slugOrId)}/public`);
      if (!pubRes.ok) {
        showOnlyView("view-not-found");
        return;
      }
      state.publicTeam = await pubRes.json();
      document.title = `${state.publicTeam.name} — RowPilot Team Web`;
    } catch {
      $("not-found-title").textContent = tr("serverConnErrTitle", "サーバーに接続できません");
      $("not-found-desc").textContent = tr("serverConnErrDesc", "通信環境をご確認のうえ、再度ページを読み込んでください。解決しない場合はサポートページからお問い合わせください。");
      showOnlyView("view-not-found");
      return;
    }

    // パスワード設定・リセットリンクの場合
    if (inviteToken && (mode === "setup" || mode === "reset")) {
      $("setup-team-pill").textContent = state.publicTeam.name;
      $("setup-title").textContent = mode === "reset" ? tr("resetPwTitle", "新しいパスワードの設定") : tr("setupTitle", "Webコーチ パスワード設定");
      showOnlyView("view-set-password");
      return;
    }

    // 既存セッションでダッシュボード取得を試みる
    setLoadingMessage(tr("authenticating", "認証中..."));
    const loaded = await tryLoadDashboard();
    if (!loaded) {
      enterAuthView();
    }
  }

  async function tryLoadDashboard() {
    if (!state.slugOrId) return false;
    try {
      const res = await apiFetch(`/web/teams/${encodeURIComponent(state.slugOrId)}/dashboard`);
      if (res.status === 401) {
        clearFallbackToken();
        return false;
      }
      if (res.status === 403 || !res.ok) {
        return false;
      }
      const data = await res.json();
      state.dashboard = data;
      state.hasMoreWorkouts = Array.isArray(data.workouts) && data.workouts.length >= 1000;
      stopAppPolling();
      renderDashboard();
      showOnlyView("view-dashboard");
      return true;
    } catch (err) {
      console.error("tryLoadDashboard failed:", err);
      return false;
    }
  }

  // ── Auth View & App Polling ──
  function enterAuthView() {
    document.body.classList.remove("is-authenticated");
    $("header-actions").hidden = true;
    $("form-coach-login").hidden = false;
    $("team-select-panel").hidden = true;
    $("form-coach-reset").hidden = true;
    $("coach-login-error").hidden = true;

    const isTeamSpecific = Boolean(state.slugOrId && state.publicTeam);
    if (isTeamSpecific) {
      $("auth-team-name").textContent = state.publicTeam.name;
      $("portal-heading").textContent = tr("portalTeamHeading", `${state.publicTeam.name} の練習記録へログイン`, { team: state.publicTeam.name });
      $("portal-desc").textContent = tr(
        "portalTeamDesc",
        "Webコーチ用アカウントのメールアドレス・パスワード、または RowPilot アプリのワンタップ・QR・6桁コードでログインできます。"
      );
      $("form-slug-jump").hidden = true;
      $("portal-showcase").hidden = true;
    } else {
      $("auth-team-name").textContent = "RowPilot Team Web";
      $("portal-heading").textContent = tr("portalHeading", "チームの練習記録を、ブラウザの大画面で。");
      $("portal-desc").textContent = tr(
        "portalDesc",
        "RowPilot Team・MAXプランの練習データを、PC・タブレット・Android端末から確認できます。ログインすると所属チームの専用ページへ自動で移動します。"
      );
      $("form-slug-jump").hidden = false;
      $("portal-showcase").hidden = false;
    }

    showOnlyView("view-auth");
    startNewAppSession();
  }

  function stopAppPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
  }

  async function startNewAppSession() {
    stopAppPolling();
    $("app-auth-error").hidden = true;
    $("app-code-display").textContent = "--- ---";
    $("polling-status-text").textContent = tr("pollingIssuing", "認証コードを発行しています...");

    try {
      const payload = state.slugOrId ? { slug_or_id: state.slugOrId } : {};
      const res = await apiFetch("/web-auth/app-session/init", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error(data.error || "Unauthorized");
        }
        throw new Error(data.error || tr("errGeneric", "認証コードの発行に失敗しました。時間をおいて再度お試しください。"));
      }

      state.appSessionId = data.session_id;
      state.appCode = data.code;
      state.appExpiresAtMs = Date.now() + (data.expires_in_sec || 300) * 1000;

      const formattedCode = `${data.code.slice(0, 3)} ${data.code.slice(3)}`;
      $("app-code-display").textContent = formattedCode;
      const deepLink = `rowpilot://web-auth?code=${encodeURIComponent(data.code)}`;
      $("btn-open-app").href = deepLink;
      $("polling-status-text").textContent = tr("pollingWaiting", "アプリでの承認を待機しています...");

      renderQRCode(deepLink);
      startCountdown();
      startPollingLoop();
    } catch (err) {
      $("app-auth-error").textContent = formatUserErrorMessage(
        err,
        tr("errGeneric", "認証コードの発行に失敗しました。通信環境をご確認のうえ再度お試しください。")
      );
      $("app-auth-error").hidden = false;
      $("polling-status-text").textContent = tr("pollingReissue", "コードを再発行してください");
    }
  }

  function renderQRCode(text) {
    const qrBox = $("qr-box");
    const wrap = $("qr-canvas-wrap");
    clearElement(wrap);
    if (typeof window.qrcode !== "function") {
      qrBox.hidden = true;
      return;
    }
    try {
      const qr = window.qrcode(0, "M");
      qr.addData(text);
      qr.make();
      const count = qr.getModuleCount();
      const margin = 2;
      const cell = 4;
      const size = (count + margin * 2) * cell;
      const svgNS = "http://www.w3.org/2000/svg";
      const svgEl = document.createElementNS(svgNS, "svg");
      svgEl.setAttribute("width", "168");
      svgEl.setAttribute("height", "168");
      svgEl.setAttribute("viewBox", `0 0 ${size} ${size}`);
      svgEl.setAttribute("shape-rendering", "crispEdges");

      const bg = document.createElementNS(svgNS, "rect");
      bg.setAttribute("width", String(size));
      bg.setAttribute("height", String(size));
      bg.setAttribute("fill", "#ffffff");
      svgEl.appendChild(bg);

      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (!qr.isDark(r, c)) continue;
          const rect = document.createElementNS(svgNS, "rect");
          rect.setAttribute("x", String((c + margin) * cell));
          rect.setAttribute("y", String((r + margin) * cell));
          rect.setAttribute("width", String(cell));
          rect.setAttribute("height", String(cell));
          rect.setAttribute("fill", "#09090f");
          svgEl.appendChild(rect);
        }
      }
      wrap.appendChild(svgEl);
      qrBox.hidden = false;
    } catch {
      qrBox.hidden = true;
    }
  }

  function startCountdown() {
    const update = () => {
      const remainSec = Math.max(0, Math.floor((state.appExpiresAtMs - Date.now()) / 1000));
      const m = String(Math.floor(remainSec / 60)).padStart(2, "0");
      const s = String(remainSec % 60).padStart(2, "0");
      $("app-code-timer").textContent =
        remainSec > 0 ? `${tr("expiresPrefix", "有効期限")} ${m}:${s}` : tr("expired", "期限切れ");
      if (remainSec <= 0) {
        stopAppPolling();
        $("polling-status-text").textContent = tr("pollingReissue", "コードを再発行してください");
      }
    };
    update();
    state.countdownTimer = setInterval(update, 1000);
  }

  function startPollingLoop() {
    state.pollTimer = setInterval(async () => {
      if (!state.appSessionId) return;
      try {
        const res = await apiFetch(`/web-auth/app-session/status?session_id=${encodeURIComponent(state.appSessionId)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.status === "approved") {
          stopAppPolling();
          saveFallbackTokenIfNeeded(data.web_token);
          $("polling-status-text").textContent = tr("loading", "読み込み中...");
          const targetKey = data.team_slug || data.team_id;
          if (!state.slugOrId || (targetKey && state.slugOrId !== data.team_slug && state.slugOrId !== data.team_id)) {
            if (targetKey) {
              location.assign(buildTeamUrl(targetKey));
              return;
            }
          }
          const ok = await tryLoadDashboard();
          if (!ok) {
            $("app-auth-error").textContent = tr("errServer", "ダッシュボードの読み込みに失敗しました。再読み込みしてください。");
            $("app-auth-error").hidden = false;
          }
        } else if (data.status === "expired") {
          stopAppPolling();
          $("polling-status-text").textContent = tr("pollingReissue", "コードを再発行してください");
        }
      } catch {
        // 一時的なネットワークエラーは無視してリトライ
      }
    }, 2500);
  }

  function isWritableTeamRole(role) {
    return ["owner", "admin", "manager", "coach"].includes(String(role || "").toLowerCase());
  }

  function formatDeltaSec(sec) {
    if (!Number.isFinite(sec)) return "-";
    if (Math.abs(sec) < 0.05) return "0.0s";
    return `+${sec.toFixed(1)}s`;
  }

  // ── Dashboard Rendering ──
  function renderDashboard() {
    const { team, viewer, members, workouts, summary } = state.dashboard;

    document.body.classList.add("is-authenticated");
    $("header-actions").hidden = false;
    $("viewer-pill").textContent = `${viewer.display_name} · ${roleLabel(viewer.role)}`;
    updateLiveMonitorHeaderButton();

    $("dash-team-name").textContent = team.name;
    const badge = $("dash-plan-badge");
    badge.textContent = (team.plan || "TEAM").toUpperCase();
    badge.className = `plan-badge ${["max", "organization", "enterprise"].includes((team.plan || "").toLowerCase()) ? "max" : ""}`;

    $("dash-subtitle").textContent = tr(
      "dashSubtitleCounts",
      `登録メンバー ${members.length}名 ・ 読み込み済み記録 ${workouts.length}件`,
      { members: members.length, workouts: workouts.length }
    );

    const isSuspended = !team.has_web_access;
    $("suspended-banner").hidden = !isSuspended;
    $("kpi-grid").hidden = isSuspended;
    $("filter-section").hidden = isSuspended;
    document.querySelector(".view-tabs").hidden = isSuspended;
    $("panel-feed").hidden = isSuspended || state.activeViewTab !== "feed";
    if ($("panel-sessions")) $("panel-sessions").hidden = isSuspended || state.activeViewTab !== "sessions";
    if ($("panel-leaderboards")) $("panel-leaderboards").hidden = isSuspended || state.activeViewTab !== "leaderboards";
    if ($("panel-assignments")) $("panel-assignments").hidden = isSuspended || state.activeViewTab !== "assignments";
    $("panel-athletes").hidden = isSuspended || state.activeViewTab !== "athletes";
    $("panel-analytics").hidden = isSuspended || state.activeViewTab !== "analytics";
    $("btn-print").hidden = isSuspended;
    const csvGroup = document.querySelector(".csv-export-group");
    if (csvGroup) csvGroup.hidden = isSuspended;
    $("btn-export-csv").hidden = isSuspended;

    const exportBtn = $("btn-export-csv");
    if (team.has_csv_export) {
      exportBtn.textContent = tr("btnExportCsv", "CSVエクスポート");
      exportBtn.disabled = false;
      exportBtn.title = tr("btnExportCsv", "CSVエクスポート");
    } else {
      exportBtn.textContent = `${tr("btnExportCsv", "CSVエクスポート")} MAX`;
      exportBtn.disabled = false;
      exportBtn.title = "MAX";
    }

    state.membersMap = new Map((members || []).map((m) => [m.id, m]));
    state.prIds = typeof TA.computePersonalRecordIds === "function"
      ? TA.computePersonalRecordIds(workouts || [])
      : new Set();

    // 選手セレクトボックス更新
    const athleteSelect = $("filter-athlete");
    const prevAthlete = athleteSelect.value;
    clearElement(athleteSelect);
    athleteSelect.appendChild(createEl("option", "", tr("optAllAthletes", "すべての選手"))).value = "";

    const seenAthletes = new Map();
    for (const m of members) {
      seenAthletes.set(m.id, m.display_name);
    }
    for (const w of workouts) {
      if (w.athlete_id && !seenAthletes.has(w.athlete_id)) {
        seenAthletes.set(w.athlete_id, w.athlete_name || tr("unknownAthlete", "不明"));
      }
    }
    state.seenAthletes = seenAthletes;

    for (const [id, name] of seenAthletes.entries()) {
      const opt = createEl("option", "", name);
      opt.value = id;
      athleteSelect.appendChild(opt);
    }
    if (prevAthlete && seenAthletes.has(prevAthlete)) {
      athleteSelect.value = prevAthlete;
    }

    // タグセレクトボックス更新
    const tagSelect = $("filter-tag");
    if (tagSelect) {
      const prevTag = tagSelect.value;
      clearElement(tagSelect);
      const allOpt = createEl("option", "", tr("optAll", "すべて"));
      allOpt.value = "";
      tagSelect.appendChild(allOpt);
      const tagSet = new Set();
      for (const w of workouts) {
        const tags = typeof TA.getVisibleTags === "function" ? TA.getVisibleTags(w) : [];
        tags.forEach((t) => tagSet.add(t));
      }
      Array.from(tagSet).sort().forEach((tag) => {
        const opt = createEl("option", "", tag);
        opt.value = tag;
        tagSelect.appendChild(opt);
      });
      if (prevTag && tagSet.has(prevTag)) {
        tagSelect.value = prevTag;
      }
    }

    // リーダーボード種目タブ生成
    const lbTabs = $("lb-piece-tabs");
    if (lbTabs && Array.isArray(TA.STANDARD_PIECES)) {
      clearElement(lbTabs);
      if (!TA.STANDARD_PIECES.includes(state.selectedLbPiece)) {
        state.selectedLbPiece = "2000m";
      }
      for (const piece of TA.STANDARD_PIECES) {
        const btn = createEl("button", `piece-tab${piece === state.selectedLbPiece ? " active" : ""}`, piece);
        btn.type = "button";
        btn.setAttribute("data-lb-piece", piece);
        btn.addEventListener("click", () => {
          state.selectedLbPiece = piece;
          lbTabs.querySelectorAll(".piece-tab").forEach((el) => {
            el.classList.toggle("active", el.getAttribute("data-lb-piece") === piece);
          });
          renderLeaderboardsPanel();
        });
        lbTabs.appendChild(btn);
      }
    }

    // 個人推移用選手セレクト更新
    const trendAthleteSel = $("analytics-trend-athlete");
    if (trendAthleteSel) {
      const prevTrendAthlete = trendAthleteSel.value;
      clearElement(trendAthleteSel);
      for (const [id, name] of seenAthletes.entries()) {
        const opt = createEl("option", "", name);
        opt.value = id;
        trendAthleteSel.appendChild(opt);
      }
      if (prevTrendAthlete && seenAthletes.has(prevTrendAthlete)) {
        trendAthleteSel.value = prevTrendAthlete;
      } else if (trendAthleteSel.options.length > 0) {
        trendAthleteSel.selectedIndex = 0;
      }
    }

    // オーバーレイ比較対象選手の初期選択
    const validOverlay = state.overlaySelectedAthletes.filter((id) => seenAthletes.has(id));
    if (validOverlay.length > 0) {
      state.overlaySelectedAthletes = validOverlay.slice(0, 4);
    } else {
      state.overlaySelectedAthletes = Array.from(seenAthletes.keys()).slice(0, 3);
    }

    // 課題追加ボタン権限表示
    const addAssignBtn = $("btn-open-assignment-modal");
    if (addAssignBtn) {
      const canManageAssign = !isSuspended && !team.is_suspended && isWritableTeamRole(viewer.role);
      addAssignBtn.hidden = !canManageAssign;
    }

    // KPI サマリー（全体固定値）
    if (summary) {
      $("kpi-7d-dist").textContent = formatDistance(summary.distance_7d_m);
      $("kpi-7d-count").textContent = tr("unitCount", `${summary.workouts_7d_count} 回`, { n: summary.workouts_7d_count });
      $("kpi-30d-dist").textContent = formatDistance(summary.distance_30d_m);
      $("kpi-30d-count").textContent = tr("unitCount", `${summary.workouts_30d_count} 回`, { n: summary.workouts_30d_count });
      $("kpi-active-athletes").textContent = tr("unitPeople", `${summary.active_athletes_30d} 名`, { n: summary.active_athletes_30d });
      $("kpi-total-members").textContent = tr("kpiTotalMembers", `全 ${members.length} 名中`, { n: members.length });
    } else {
      $("kpi-7d-dist").textContent = "-";
      $("kpi-7d-count").textContent = "-";
      $("kpi-30d-dist").textContent = "-";
      $("kpi-30d-count").textContent = "-";
      $("kpi-active-athletes").textContent = "-";
      $("kpi-total-members").textContent = "-";
    }

    if (!state.hasAppliedAutoPeriod) {
      state.hasAppliedAutoPeriod = true;
      if ($("filter-period").value === "30" && summary && summary.workouts_30d_count === 0 && workouts.length > 0) {
        $("filter-period").value = "all";
      }
    }

    applyFiltersAndRender();
  }

  function getFilterState() {
    const period = $("filter-period").value;
    let from = "";
    let to = "";
    if (period === "custom") {
      from = $("filter-from").value;
      to = $("filter-to").value;
    } else if (period !== "all") {
      const days = Number.parseInt(period, 10);
      if (Number.isFinite(days)) {
        const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
        from = d.toISOString().slice(0, 10);
      }
    }
    return {
      q: $("filter-q").value.trim().toLowerCase(),
      athleteId: $("filter-athlete").value,
      type: $("filter-type").value.toLowerCase(),
      piece: $("filter-piece") ? $("filter-piece").value : "",
      tag: $("filter-tag") ? $("filter-tag").value : "",
      reviewed: $("filter-reviewed") ? $("filter-reviewed").value : "all",
      from,
      to
    };
  }

  function updateFilterSummaryUi() {
    const q = $("filter-q") ? $("filter-q").value.trim() : "";
    const athleteId = $("filter-athlete") ? $("filter-athlete").value : "";
    const type = $("filter-type") ? $("filter-type").value : "";
    const period = $("filter-period") ? $("filter-period").value : "all";
    const piece = $("filter-piece") ? $("filter-piece").value : "";
    const tag = $("filter-tag") ? $("filter-tag").value : "";
    const reviewed = $("filter-reviewed") ? $("filter-reviewed").value : "all";

    let activeCount = 0;
    if (q) activeCount += 1;
    if (athleteId) activeCount += 1;
    if (type) activeCount += 1;
    if (period && period !== "all") activeCount += 1;
    if (piece) activeCount += 1;
    if (tag) activeCount += 1;
    if (reviewed && reviewed !== "all") activeCount += 1;

    const badge = $("filter-active-badge");
    const toggleBtn = $("btn-toggle-filters");
    const quickResetBtn = $("btn-reset-filters-quick");
    const resetBtn = $("btn-reset-filters");

    if (badge) {
      badge.hidden = activeCount === 0;
      badge.textContent = activeCount > 0 ? tr("filterActiveCount", `${activeCount}件適用中`, { n: activeCount }) : "";
    }
    if (toggleBtn) {
      toggleBtn.classList.toggle("has-active", activeCount > 0);
    }
    if (quickResetBtn) {
      quickResetBtn.hidden = activeCount === 0;
    }
    if (resetBtn) {
      resetBtn.disabled = activeCount === 0;
    }
  }

  function setFiltersOpen(isOpen) {
    const section = $("filter-section");
    const toggleBtn = $("btn-toggle-filters");
    if (section) section.classList.toggle("is-open", isOpen);
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
  }

  function resetAllFilters() {
    if ($("filter-q")) $("filter-q").value = "";
    if ($("filter-athlete")) $("filter-athlete").value = "";
    if ($("filter-type")) $("filter-type").value = "";
    if ($("filter-period")) $("filter-period").value = "all";
    if ($("filter-piece")) $("filter-piece").value = "";
    if ($("filter-tag")) $("filter-tag").value = "";
    if ($("filter-reviewed")) $("filter-reviewed").value = "all";
    if ($("filter-from")) $("filter-from").value = "";
    if ($("filter-to")) $("filter-to").value = "";
    if ($("custom-date-from-wrap")) $("custom-date-from-wrap").hidden = true;
    if ($("custom-date-to-wrap")) $("custom-date-to-wrap").hidden = true;
    applyFiltersAndRender();
  }

  function applyFiltersAndRender() {
    if (!state.dashboard) return;
    updateFilterSummaryUi();
    const workouts = state.dashboard.workouts || [];
    const f = getFilterState();

    const filtered = workouts.filter((w) => {
      if (f.athleteId) {
        const participates = typeof TA.athleteParticipates === "function"
          ? TA.athleteParticipates(w, f.athleteId)
          : w.athlete_id === f.athleteId;
        if (!participates) return false;
      }
      if (f.type) {
        if (f.type === "erg" && !isErgType(w.type)) return false;
        if (f.type === "onwater" && !isOnWaterType(w.type)) return false;
        if (f.type !== "erg" && f.type !== "onwater" && normalizeWorkoutType(w.type) !== f.type) return false;
      }
      if (f.piece) {
        const piece = typeof TA.classifyStandardPiece === "function" ? TA.classifyStandardPiece(w) : null;
        if (piece !== f.piece) return false;
      }
      if (f.tag) {
        const tags = typeof TA.getVisibleTags === "function" ? TA.getVisibleTags(w) : [];
        if (!tags.includes(f.tag)) return false;
      }
      if (f.reviewed === "reviewed" && !(Number(w.review_count) > 0)) return false;
      if (f.reviewed === "unreviewed" && Number(w.review_count) > 0) return false;
      if (f.from && (!w.recorded_on || w.recorded_on.slice(0, 10) < f.from)) return false;
      if (f.to && (!w.recorded_on || w.recorded_on.slice(0, 10) > f.to)) return false;
      if (f.q) {
        const formatText = isOnWaterType(w.type) ? "" : (w.format || "");
        const tagsText = typeof TA.getVisibleTags === "function" ? TA.getVisibleTags(w).join(" ") : "";
        const hay = `${w.athlete_name || ""} ${w.notes || ""} ${w.boat_type || ""} ${formatText} ${tagsText}`.toLowerCase();
        if (!hay.includes(f.q)) return false;
      }
      return true;
    });

    state.filteredWorkouts = filtered;

    // 4つ目のKPI（表示中のベスト500m）を更新
    let bestSplit = null;
    for (const w of filtered) {
      const s = Number(w.split_500m_sec);
      if (Number.isFinite(s) && s > 0 && (bestSplit === null || s < bestSplit)) {
        bestSplit = s;
      }
    }
    $("kpi-best-split").textContent = bestSplit ? `${formatSplit(bestSplit)}` : "-";
    $("kpi-filtered-count").textContent = tr("kpiFilteredCount", `表示中 ${filtered.length} 件`, { n: filtered.length });

    renderWorkoutFeed();
    renderSessionsPanel();
    renderLeaderboardsPanel();
    renderAssignmentsPanel();
    renderAthleteSummary();
    renderAnalytics();
  }

  function renderWorkoutFeed() {
    const tbody = $("workouts-tbody");
    clearElement(tbody);
    const list = state.filteredWorkouts;
    $("workouts-empty").hidden = list.length > 0;
    const loadMoreWrap = $("workouts-load-more-wrap");
    if (loadMoreWrap) {
      loadMoreWrap.hidden = !state.hasMoreWorkouts;
    }

    for (const w of list) {
      const trEl = document.createElement("tr");
      trEl.addEventListener("click", () => openWorkoutModal(w));

      trEl.appendChild(createEl("td", "date-cell", formatShortDate(w.recorded_on)));
      trEl.appendChild(createEl("td", "", w.athlete_name || tr("unknownAthlete", "不明")));

      const typeTd = document.createElement("td");
      const metaWrap = createEl("div", "feed-meta-cell");
      const titleLine = createEl("div", "feed-title-line");
      titleLine.appendChild(createEl("span", `type-pill ${workoutTypeClass(w.type)}`, workoutTypeLabel(w.type)));
      if (!isOnWaterType(w.type)) {
        titleLine.appendChild(document.createTextNode(w.format || "-"));
      }
      const piece = typeof TA.classifyStandardPiece === "function" ? TA.classifyStandardPiece(w) : null;
      if (piece) {
        titleLine.appendChild(createEl("span", "meta-pill meta-pill-piece", piece));
      }
      if (state.prIds && state.prIds.has(w.id)) {
        titleLine.appendChild(createEl("span", "meta-pill meta-pill-pr", tr("badgePR", "PR")));
      }
      const rpe = typeof TA.getRpe === "function" ? TA.getRpe(w) : null;
      if (rpe !== null) {
        titleLine.appendChild(createEl("span", "meta-pill meta-pill-rpe", tr("badgeRpe", `RPE ${rpe}`, { v: rpe })));
      }
      const sid = typeof TA.getManagerSessionId === "function" ? TA.getManagerSessionId(w) : null;
      if (sid) {
        titleLine.appendChild(createEl("span", "meta-pill meta-pill-session", tr("sessionTitleLabel", "セッション")));
      }
      metaWrap.appendChild(titleLine);
      typeTd.appendChild(metaWrap);
      trEl.appendChild(typeTd);

      trEl.appendChild(createEl("td", "num", formatDistance(w.distance_m)));
      trEl.appendChild(createEl("td", "num", formatDuration(w.duration_sec)));
      trEl.appendChild(createEl("td", "num", formatSplit(w.split_500m_sec)));
      trEl.appendChild(createEl("td", "num", w.stroke_rate ? `${Math.round(w.stroke_rate)} spm` : "-"));
      trEl.appendChild(createEl("td", "num", w.average_watt ? `${Math.round(w.average_watt)} W` : "-"));

      const notesTd = document.createElement("td");
      notesTd.className = "notes-cell";
      if (w.notes && w.notes.trim()) {
        notesTd.appendChild(createEl("div", "", w.notes));
      }
      const visTags = typeof TA.getVisibleTags === "function" ? TA.getVisibleTags(w) : [];
      const revCount = Number(w.review_count) || 0;
      const cmtCount = Number(w.comment_count) || 0;
      if (visTags.length > 0 || revCount > 0 || cmtCount > 0) {
        const pillRow = createEl("div", "meta-pill-row");
        visTags.slice(0, 4).forEach((t) => pillRow.appendChild(createEl("span", "tag-chip", t)));
        if (revCount > 0) {
          pillRow.appendChild(createEl("span", "meta-pill meta-pill-review", tr("unitReviewsShort", `確認 ${revCount}`, { n: revCount })));
        }
        if (cmtCount > 0) {
          pillRow.appendChild(createEl("span", "meta-pill", tr("unitCommentsShort", `コメント ${cmtCount}`, { n: cmtCount })));
        }
        notesTd.appendChild(pillRow);
      } else if (!w.notes || !w.notes.trim()) {
        notesTd.textContent = "-";
      }
      trEl.appendChild(notesTd);

      tbody.appendChild(trEl);
    }
  }

  function renderSessionsPanel() {
    const listEl = $("sessions-list");
    const emptyEl = $("sessions-empty");
    if (!listEl || !emptyEl || typeof TA.groupManagerSessions !== "function") return;
    clearElement(listEl);

    const sessions = TA.groupManagerSessions(state.filteredWorkouts, state.membersMap);
    emptyEl.hidden = sessions.length > 0;
    if (sessions.length === 0) return;

    for (const s of sessions) {
      const card = createEl("div", `session-card${s.sessionId === state.highlightedSessionId ? " session-card-highlight" : ""}`);
      card.setAttribute("data-session-id", s.sessionId);

      const head = createEl("div", "session-card-header");
      const titleWrap = document.createElement("div");
      const badgeRow = createEl("div", "meta-pill-row");
      badgeRow.appendChild(createEl("span", "meta-pill meta-pill-session", tr("sessionTitleLabel", "セッション")));
      badgeRow.appendChild(createEl("span", "meta-pill", tr("sessionCountBadge", `${s.entries.length} 艇・選手`, { n: s.entries.length })));
      if (s.format) {
        badgeRow.appendChild(createEl("span", "meta-pill", s.format));
      }
      titleWrap.appendChild(badgeRow);
      titleWrap.appendChild(createEl("div", "session-card-title", formatDateTime(s.recordedOn)));
      head.appendChild(titleWrap);
      card.appendChild(head);

      const wrap = createEl("div", "table-wrap");
      const table = createEl("table", "data-table data-table-compact");
      const thead = document.createElement("thead");
      const headTr = document.createElement("tr");
      [
        tr("sessionThRank", "順位"),
        tr("sessionThAthlete", "選手名"),
        tr("sessionThType", "種別"),
        tr("sessionThTime", "タイム"),
        tr("sessionThSplit", "500mペース"),
        tr("sessionThDeltaFirst", "1位差"),
        tr("sessionThSplitDelta", "ペース差"),
        tr("sessionThSpm", "SPM"),
        tr("sessionThWatt", "Watt"),
        tr("sessionThHr", "HR")
      ].forEach((lbl) => headTr.appendChild(createEl("th", "", lbl)));
      thead.appendChild(headTr);
      table.appendChild(thead);

      const tbody = document.createElement("tbody");
      for (const entry of s.entries) {
        const w = entry.workout;
        const rowTr = document.createElement("tr");
        rowTr.addEventListener("click", () => openWorkoutModal(w));

        const rankTd = document.createElement("td");
        rankTd.appendChild(createEl("span", `rank-badge${entry.rank <= 3 ? ` rank-badge-${entry.rank}` : ""}`, `${entry.rank}`));
        rowTr.appendChild(rankTd);

        rowTr.appendChild(createEl("td", "", w.athlete_name || tr("unknownAthlete", "不明")));
        rowTr.appendChild(createEl("td", "", workoutTypeLabel(w.type)));
        rowTr.appendChild(createEl("td", "num", formatDuration(w.duration_sec)));
        rowTr.appendChild(createEl("td", "num", formatSplit(w.split_500m_sec)));

        const dTimeTd = document.createElement("td");
        dTimeTd.className = `num ${entry.rank === 1 ? "session-delta-zero" : "session-delta-pos"}`;
        dTimeTd.textContent = entry.rank === 1 ? tr("sessionDeltaFirst", "1位") : formatDeltaSec(entry.deltaDurationSec);
        rowTr.appendChild(dTimeTd);

        const dSplitTd = document.createElement("td");
        dSplitTd.className = `num ${entry.rank === 1 ? "session-delta-zero" : "session-delta-pos"}`;
        dSplitTd.textContent = entry.rank === 1 ? "-" : formatDeltaSec(entry.deltaSplitSec);
        rowTr.appendChild(dSplitTd);

        rowTr.appendChild(createEl("td", "num", w.stroke_rate ? `${Math.round(w.stroke_rate)}` : "-"));
        rowTr.appendChild(createEl("td", "num", w.average_watt ? `${Math.round(w.average_watt)} W` : "-"));
        rowTr.appendChild(createEl("td", "num", w.avg_heart_rate ? `${Math.round(w.avg_heart_rate)}` : "-"));

        tbody.appendChild(rowTr);
      }
      table.appendChild(tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      listEl.appendChild(card);
    }
  }

  function renderLeaderboardsPanel() {
    const tbody = $("leaderboard-tbody");
    const emptyEl = $("leaderboard-empty");
    if (!tbody || !emptyEl || typeof TA.buildLeaderboard !== "function") return;
    clearElement(tbody);

    const modeFilter = $("lb-mode-filter") ? $("lb-mode-filter").value : "erg";
    const sortVal = $("lb-sort-mode") ? $("lb-sort-mode").value : "raw";
    const sortMode = sortVal === "adjusted" ? "weight_adjusted" : sortVal;

    const rows = TA.buildLeaderboard(
      state.selectedLbPiece,
      modeFilter,
      sortMode,
      state.filteredWorkouts,
      state.membersMap
    );

    emptyEl.hidden = rows.length > 0;
    for (const row of rows) {
      const w = row.workout;
      const trEl = document.createElement("tr");
      trEl.addEventListener("click", () => openWorkoutModal(w));

      const rankTd = document.createElement("td");
      rankTd.appendChild(createEl("span", `rank-badge${row.rank <= 3 ? ` rank-badge-${row.rank}` : ""}`, `${row.rank}`));
      trEl.appendChild(rankTd);

      const nameTd = document.createElement("td");
      nameTd.textContent = row.athleteName;
      if (state.prIds && state.prIds.has(w.id)) {
        nameTd.appendChild(document.createTextNode(" "));
        nameTd.appendChild(createEl("span", "meta-pill meta-pill-pr", tr("badgePR", "PR")));
      }
      trEl.appendChild(nameTd);

      trEl.appendChild(createEl("td", "date-cell", formatShortDate(w.recorded_on)));

      const typeTd = document.createElement("td");
      typeTd.appendChild(createEl("span", `type-pill ${workoutTypeClass(w.type)}`, workoutTypeLabel(w.type)));
      trEl.appendChild(typeTd);

      const resultText = row.piece.endsWith("min")
        ? formatDistance(w.distance_m)
        : formatDuration(w.duration_sec);
      trEl.appendChild(createEl("td", "num", resultText));
      trEl.appendChild(createEl("td", "num", formatSplit(row.rawSplitSec)));
      trEl.appendChild(createEl("td", "num", row.adjSplitSec ? formatSplit(row.adjSplitSec) : "-"));
      trEl.appendChild(createEl("td", "num", row.wPerKg !== null ? row.wPerKg.toFixed(2) : "-"));
      trEl.appendChild(createEl("td", "num", w.average_watt ? `${Math.round(w.average_watt)} W` : "-"));
      trEl.appendChild(createEl("td", "num", w.stroke_rate ? `${Math.round(w.stroke_rate)} spm` : "-"));
      trEl.appendChild(createEl("td", "num", w.avg_heart_rate ? `${Math.round(w.avg_heart_rate)} bpm` : "-"));

      tbody.appendChild(trEl);
    }
  }

  function renderAssignmentsPanel() {
    const listEl = $("assignments-list");
    const emptyEl = $("assignments-empty");
    if (!listEl || !emptyEl || typeof TA.evaluateAssignment !== "function") return;
    clearElement(listEl);

    const assignments = state.dashboard.assignments || [];
    emptyEl.hidden = assignments.length > 0;
    if (assignments.length === 0) return;

    const viewer = state.dashboard.viewer || {};
    const team = state.dashboard.team || {};
    const canManage = isWritableTeamRole(viewer.role) && !team.is_suspended && team.has_web_access;

    for (const a of assignments) {
      const evalRes = TA.evaluateAssignment(a, state.dashboard.members || [], state.dashboard.workouts || []);
      const card = createEl("div", "assignment-card");

      const head = createEl("div", "assignment-card-head");
      const left = document.createElement("div");
      const metaRow = createEl("div", "meta-pill-row");
      const kindLabel = a.target_kind === "standard_piece"
        ? (a.piece_key || tr("assignKindPiece", "標準メニュー計測"))
        : (a.target_kind === "distance_total" ? tr("assignKindDist", "期間内 合計距離") : tr("assignKindCount", "期間内 ワークアウト回数"));
      metaRow.appendChild(createEl("span", "meta-pill meta-pill-piece", kindLabel));
      const modeText = a.workout_mode === "erg"
        ? tr("assignModeErg", "エルゴのみ")
        : (a.workout_mode === "onwater" ? tr("assignModeWater", "水上のみ") : tr("assignModeAny", "すべて"));
      metaRow.appendChild(createEl("span", "meta-pill", modeText));
      if (a.due_date) {
        metaRow.appendChild(createEl("span", "meta-pill", `${tr("assignDuePrefix", "期限")}: ${a.due_date}`));
      }
      left.appendChild(metaRow);
      left.appendChild(createEl("h3", "", a.title));
      head.appendChild(left);

      if (canManage) {
        const delBtn = createEl("button", "btn-ghost btn-xs", tr("assignBtnDelete", "削除"));
        delBtn.type = "button";
        delBtn.addEventListener("click", async () => {
          delBtn.disabled = true;
          try {
            const res = await apiFetch(
              `/web/teams/${encodeURIComponent(state.slugOrId)}/assignments/${encodeURIComponent(a.id)}`,
              { method: "DELETE" }
            );
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(err.error || "Failed");
            }
            showToast(tr("assignDeletedToast", "課題を削除しました"));
            await tryLoadDashboard();
          } catch (err) {
            showToast(formatUserErrorMessage(err, tr("errServer", "サーバーとの通信に失敗しました。")));
            delBtn.disabled = false;
          }
        });
        head.appendChild(delBtn);
      }
      card.appendChild(head);

      const dateSpanText = `${a.start_date || "-"} ~ ${a.due_date || "-"}`;
      card.appendChild(createEl("p", "muted", a.description ? `${dateSpanText} ・ ${a.description}` : dateSpanText));

      const ratioPct = evalRes.totalCount > 0 ? Math.round((evalRes.completedCount / evalRes.totalCount) * 100) : 0;
      const sumLine = createEl("div", "bar-row-head");
      sumLine.appendChild(createEl("span", "", tr("assignProgressSummary", `達成 ${evalRes.completedCount} / ${evalRes.totalCount} 名`, {
        done: evalRes.completedCount,
        total: evalRes.totalCount
      })));
      sumLine.appendChild(createEl("strong", "", `${ratioPct}%`));
      card.appendChild(sumLine);

      const track = createEl("div", "assignment-progress-track");
      const fill = createEl("div", "assignment-progress-fill");
      fill.style.width = `${ratioPct}%`;
      track.appendChild(fill);
      card.appendChild(track);

      const membersBox = createEl("div", "assignment-members-list");
      for (const ms of evalRes.memberStatuses) {
        const row = createEl("div", `assignment-member-row${ms.isCompleted ? " is-done" : ""}`);
        row.appendChild(createEl("span", "", ms.member.display_name || "-"));

        let detailVal = ms.isCompleted ? tr("assignStatusDone", "達成") : tr("assignStatusPending", "未達成");
        if (a.target_kind === "distance_total") {
          const targetM = Number(a.target_value) || 0;
          detailVal = `${formatDistance(ms.accumulatedDistanceM)} / ${formatDistance(targetM)}`;
        } else if (a.target_kind === "workout_count") {
          const targetC = Number(a.target_value) || 0;
          detailVal = `${ms.matchedCount} / ${targetC}`;
        } else if (ms.bestWorkout) {
          detailVal = `${formatSplit(ms.bestWorkout.split_500m_sec)} ・ ${tr("assignStatusDone", "達成")}`;
        }
        row.appendChild(createEl("span", ms.isCompleted ? "assignment-status-done" : "assignment-status-pending", detailVal));
        membersBox.appendChild(row);
      }
      card.appendChild(membersBox);
      listEl.appendChild(card);
    }
  }

  function renderAthleteSummary() {
    const tbody = $("athletes-tbody");
    clearElement(tbody);
    const list = state.filteredWorkouts;
    const membersMap = state.membersMap;
    const statsMap = new Map();

    for (const w of list) {
      const participantIds = typeof TA.getParticipatingAthleteIds === "function"
        ? TA.getParticipatingAthleteIds(w)
        : [w.athlete_id || "unknown"];

      for (const id of participantIds) {
        if (!statsMap.has(id)) {
          const mem = membersMap.get(id);
          const fallbackName = id === w.athlete_id
            ? (w.athlete_name || tr("unknownAthlete", "不明"))
            : tr("unknownAthlete", "不明");
          statsMap.set(id, {
            id,
            name: mem ? mem.display_name : fallbackName,
            role: mem ? mem.role : "athlete",
            count: 0,
            distance: 0,
            bestSplit: null,
            splitSum: 0,
            splitCount: 0,
            rateSum: 0,
            rateCount: 0,
            wattSum: 0,
            wattCount: 0
          });
        }
        const s = statsMap.get(id);
        s.count += 1;
        s.distance += Number(w.distance_m) || 0;
        const split = Number(w.split_500m_sec);
        if (Number.isFinite(split) && split > 0) {
          if (s.bestSplit === null || split < s.bestSplit) s.bestSplit = split;
          s.splitSum += split;
          s.splitCount += 1;
        }
        const rate = Number(w.stroke_rate);
        if (Number.isFinite(rate) && rate > 0) {
          s.rateSum += rate;
          s.rateCount += 1;
        }
        const watt = Number(w.average_watt);
        if (Number.isFinite(watt) && watt > 0) {
          s.wattSum += watt;
          s.wattCount += 1;
        }
      }
    }

    const rows = Array.from(statsMap.values());
    const sortBy = $("athlete-sort").value;
    rows.sort((a, b) => {
      if (sortBy === "best_split") {
        if (a.bestSplit === null) return 1;
        if (b.bestSplit === null) return -1;
        return a.bestSplit - b.bestSplit;
      }
      if (sortBy === "count") return b.count - a.count;
      return b.distance - a.distance;
    });

    $("athletes-empty").hidden = rows.length > 0;

    for (const s of rows) {
      const trEl = document.createElement("tr");
      trEl.addEventListener("click", () => {
        $("filter-athlete").value = s.id;
        switchViewTab("feed");
        applyFiltersAndRender();
      });

      trEl.appendChild(createEl("td", "", s.name));
      const roleTd = document.createElement("td");
      roleTd.appendChild(createEl("span", "role-chip", roleLabel(s.role)));
      trEl.appendChild(roleTd);
      trEl.appendChild(createEl("td", "num", `${s.count}`));
      trEl.appendChild(createEl("td", "num", formatDistance(s.distance)));
      trEl.appendChild(createEl("td", "num", s.bestSplit ? formatSplit(s.bestSplit) : "-"));
      trEl.appendChild(createEl("td", "num", s.splitCount ? formatSplit(s.splitSum / s.splitCount) : "-"));
      trEl.appendChild(createEl("td", "num", s.rateCount ? `${(s.rateSum / s.rateCount).toFixed(1)} spm` : "-"));
      trEl.appendChild(createEl("td", "num", s.wattCount ? `${Math.round(s.wattSum / s.wattCount)} W` : "-"));
      tbody.appendChild(trEl);
    }
  }

  function renderAnalytics() {
    const list = state.filteredWorkouts;

    // 1. 日別集計（最新14日分）
    const dailyWrap = $("chart-daily-wrap");
    clearElement(dailyWrap);
    const byDay = new Map();
    for (const w of list) {
      if (!w.recorded_on) continue;
      const day = w.recorded_on.slice(0, 10);
      byDay.set(day, (byDay.get(day) || 0) + (Number(w.distance_m) || 0));
    }
    const dayKeys = Array.from(byDay.keys()).sort().slice(-14);
    if (dayKeys.length === 0) {
      dailyWrap.appendChild(createEl("p", "muted", tr("noChartData", "表示できるデータがありません。")));
    } else {
      const maxVal = Math.max(...dayKeys.map((k) => byDay.get(k)), 1);
      const svgNS = "http://www.w3.org/2000/svg";
      const width = 620;
      const height = 220;
      const padL = 44;
      const padB = 28;
      const padT = 16;
      const chartH = height - padB - padT;
      const chartW = width - padL - 12;
      const step = chartW / dayKeys.length;
      const barW = Math.max(10, Math.min(30, step * 0.58));

      const svg = document.createElementNS(svgNS, "svg");
      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

      // グリッド線
      for (let i = 0; i <= 3; i++) {
        const y = padT + (chartH / 3) * i;
        const line = document.createElementNS(svgNS, "line");
        line.setAttribute("x1", String(padL));
        line.setAttribute("x2", String(width - 8));
        line.setAttribute("y1", String(y));
        line.setAttribute("y2", String(y));
        line.setAttribute("stroke", "rgba(255,255,255,0.08)");
        svg.appendChild(line);

        const valKm = ((maxVal * (3 - i)) / 3 / 1000).toFixed(0);
        const label = document.createElementNS(svgNS, "text");
        label.setAttribute("x", String(padL - 6));
        label.setAttribute("y", String(y + 4));
        label.setAttribute("text-anchor", "end");
        label.setAttribute("fill", "#8a90a8");
        label.setAttribute("font-size", "10");
        label.textContent = `${valKm}k`;
        svg.appendChild(label);
      }

      dayKeys.forEach((k, idx) => {
        const val = byDay.get(k);
        const h = (val / maxVal) * chartH;
        const x = padL + step * idx + (step - barW) / 2;
        const y = padT + chartH - h;

        const rect = document.createElementNS(svgNS, "rect");
        rect.setAttribute("x", String(x));
        rect.setAttribute("y", String(y));
        rect.setAttribute("width", String(barW));
        rect.setAttribute("height", String(Math.max(2, h)));
        rect.setAttribute("rx", "4");
        rect.setAttribute("fill", "#4dcbff");
        const title = document.createElementNS(svgNS, "title");
        title.textContent = `${k}: ${formatDistance(val)}`;
        rect.appendChild(title);
        svg.appendChild(rect);

        const xText = document.createElementNS(svgNS, "text");
        xText.setAttribute("x", String(x + barW / 2));
        xText.setAttribute("y", String(height - 8));
        xText.setAttribute("text-anchor", "middle");
        xText.setAttribute("fill", "#8a90a8");
        xText.setAttribute("font-size", "10");
        xText.textContent = k.slice(5).replace("-", "/");
        svg.appendChild(xText);
      });

      dailyWrap.appendChild(svg);
    }

    // 2. 選手別ランキング横棒
    const barsWrap = $("chart-athlete-bars");
    clearElement(barsWrap);
    const byAthlete = new Map();
    for (const w of list) {
      const pIds = typeof TA.getParticipatingAthleteIds === "function"
        ? TA.getParticipatingAthleteIds(w)
        : [w.athlete_id || "unknown"];
      for (const pid of pIds) {
        const mem = state.membersMap.get(pid);
        const name = mem ? mem.display_name : (pid === w.athlete_id ? (w.athlete_name || tr("unknownAthlete", "不明")) : tr("unknownAthlete", "不明"));
        byAthlete.set(name, (byAthlete.get(name) || 0) + (Number(w.distance_m) || 0));
      }
    }
    const ranked = Array.from(byAthlete.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (ranked.length === 0) {
      barsWrap.appendChild(createEl("p", "muted", tr("noChartData", "表示できるデータがありません。")));
    } else {
      const topDist = Math.max(ranked[0][1], 1);
      for (const [name, dist] of ranked) {
        const row = createEl("div", "bar-row");
        const head = createEl("div", "bar-row-head");
        head.appendChild(createEl("span", "", name));
        head.appendChild(createEl("strong", "", formatDistance(dist)));
        const track = createEl("div", "bar-track");
        const fill = createEl("div", "bar-fill");
        fill.style.width = `${Math.max(4, Math.round((dist / topDist) * 100))}%`;
        track.appendChild(fill);
        row.appendChild(head);
        row.appendChild(track);
        barsWrap.appendChild(row);
      }
    }

    // 3. 個人推移・有酸素効率グラフ
    renderIndividualTrendCharts();

    // 4. 複数選手オーバーレイ比較
    renderOverlayComparisonSection();
  }

  function renderIndividualTrendCharts() {
    const splitWrap = $("chart-trend-split-wrap");
    const effWrap = $("chart-trend-eff-wrap");
    const athSel = $("analytics-trend-athlete");
    const pieceSel = $("analytics-trend-piece");
    if (!splitWrap || !effWrap || !athSel || !pieceSel || typeof TA.renderLineChartSvg !== "function") return;

    const athleteId = athSel.value;
    const piece = pieceSel.value;
    const emptyText = tr("trendEmptyMsg", "該当データがありません");
    if (!athleteId) {
      TA.renderLineChartSvg(splitWrap, [], { emptyText });
      TA.renderLineChartSvg(effWrap, [], { emptyText });
      return;
    }

    const athleteWorkouts = (state.dashboard?.workouts || [])
      .filter((w) => typeof TA.athleteParticipates === "function" ? TA.athleteParticipates(w, athleteId) : w.athlete_id === athleteId)
      .slice()
      .sort((a, b) => (a.recorded_on || "").localeCompare(b.recorded_on || ""));

    const splitPoints = [];
    const effPoints = [];

    athleteWorkouts.forEach((w) => {
      const dateLbl = formatShortDate(w.recorded_on).slice(0, 5);
      const wPiece = TA.classifyStandardPiece(w);
      const splitSec = Number(w.split_500m_sec);
      if (wPiece === piece && Number.isFinite(splitSec) && splitSec > 0) {
        splitPoints.push({
          x: splitPoints.length,
          y: splitSec,
          xLabel: dateLbl,
          tooltip: `${formatShortDate(w.recorded_on)} : ${formatSplit(splitSec)}`
        });
      }
      const m = TA.computeMetrics(w, state.membersMap);
      if (m.wattPerBpm !== null) {
        effPoints.push({
          x: effPoints.length,
          y: m.wattPerBpm,
          xLabel: dateLbl,
          tooltip: `${formatShortDate(w.recorded_on)} : ${m.wattPerBpm.toFixed(2)} W/bpm`
        });
      }
    });

    TA.renderLineChartSvg(splitWrap, splitPoints, {
      color: "#4dcbff",
      invertY: true,
      formatY: (val) => formatSplit(val),
      emptyText
    });

    TA.renderLineChartSvg(effWrap, effPoints, {
      color: "#3de6a4",
      invertY: false,
      formatY: (val) => val.toFixed(2),
      emptyText
    });
  }

  function extractSeriesValueForOverlay(pt, metricKey) {
    if (!pt) return null;
    if (metricKey === "watt") return Number(pt.w) > 0 ? Number(pt.w) : null;
    if (metricKey === "spm") return Number(pt.s) > 0 ? Number(pt.s) : null;
    if (metricKey === "heart_rate") return Number(pt.hr) > 20 ? Number(pt.hr) : null;
    return Number(pt.p) > 40 && Number(pt.p) < 480 ? Number(pt.p) : null;
  }

  function extractSplitValueForOverlay(sp, metricKey) {
    if (!sp) return null;
    if (metricKey === "watt") return Number(sp.watt) > 0 ? Number(sp.watt) : null;
    if (metricKey === "spm") return Number(sp.spm) > 0 ? Number(sp.spm) : null;
    if (metricKey === "heart_rate") return Number(sp.heartRate) > 20 ? Number(sp.heartRate) : null;
    return Number(sp.paceSec) > 40 && Number(sp.paceSec) < 480 ? Number(sp.paceSec) : null;
  }

  function renderOverlayComparisonSection() {
    const pillsEl = $("overlay-athlete-pills");
    const chartWrap = $("chart-overlay-wrap");
    const legendEl = $("overlay-legend");
    const pieceSel = $("overlay-piece-filter");
    const metricSel = $("overlay-metric-select");
    if (!pillsEl || !chartWrap || !pieceSel || !metricSel || typeof TA.renderOverlayComparisonChart !== "function") return;

    clearElement(pillsEl);
    const colors = Array.isArray(TA.COMPARE_COLORS) ? TA.COMPARE_COLORS : ["#4dcbff", "#3de6a4", "#ffb347", "#f472b6"];

    for (const [id, name] of state.seenAthletes.entries()) {
      const activeIdx = state.overlaySelectedAthletes.indexOf(id);
      const isSelected = activeIdx !== -1;
      const btn = createEl("button", `athlete-pill-btn${isSelected ? " active" : ""}`);
      btn.type = "button";
      const dot = createEl("span", "pill-dot");
      const dotColor = isSelected ? colors[activeIdx % colors.length] : "#64748b";
      dot.style.backgroundColor = dotColor;
      if (isSelected) {
        btn.style.setProperty("--pill-color", dotColor);
      }
      btn.appendChild(dot);
      btn.appendChild(document.createTextNode(name));
      btn.addEventListener("click", () => {
        const cur = state.overlaySelectedAthletes.slice();
        const idx = cur.indexOf(id);
        if (idx !== -1) {
          cur.splice(idx, 1);
        } else {
          if (cur.length >= 4) {
            showToast(tr("overlayMaxNote", "同時に4名まで選択できます"));
            return;
          }
          cur.push(id);
        }
        state.overlaySelectedAthletes = cur;
        renderOverlayComparisonSection();
      });
      pillsEl.appendChild(btn);
    }

    const pieceFilter = pieceSel.value;
    const metricKey = metricSel.value;
    const allWorkouts = (state.dashboard?.workouts || [])
      .slice()
      .sort((a, b) => (b.recorded_on || "").localeCompare(a.recorded_on || ""));

    const seriesList = [];
    let usesPercentAxis = false;

    state.overlaySelectedAthletes.forEach((athleteId, idx) => {
      const candidates = allWorkouts.filter((w) => {
        const matchAth = typeof TA.athleteParticipates === "function" ? TA.athleteParticipates(w, athleteId) : w.athlete_id === athleteId;
        if (!matchAth) return false;
        if (pieceFilter && TA.classifyStandardPiece(w) !== pieceFilter) return false;
        const summary = TA.getSummary(w);
        const hasSeries = Array.isArray(summary.series) && summary.series.length >= 2;
        const hasSplits = Array.isArray(summary.splits) && summary.splits.length >= 2;
        return hasSeries || hasSplits;
      });
      if (candidates.length === 0) return;

      // 標準メニュー指定時はペース最良、未指定時は最新ワークアウトを採用
      let chosen = candidates[0];
      if (pieceFilter) {
        chosen = candidates.slice().sort((a, b) => {
          const sa = Number(a.split_500m_sec) > 0 ? Number(a.split_500m_sec) : 99999;
          const sb = Number(b.split_500m_sec) > 0 ? Number(b.split_500m_sec) : 99999;
          return sa - sb;
        })[0];
      }

      const summary = TA.getSummary(chosen);
      let pts = [];
      if (Array.isArray(summary.series) && summary.series.length >= 2) {
        usesPercentAxis = true;
        const maxT = Math.max(...summary.series.map((p) => Number(p.t) || 0), 1);
        pts = summary.series
          .map((pt) => {
            const val = extractSeriesValueForOverlay(pt, metricKey);
            if (val === null) return null;
            const pct = Math.min(100, Math.max(0, ((Number(pt.t) || 0) / maxT) * 100));
            return { x: pct, y: val, label: formatDuration(pt.t) };
          })
          .filter(Boolean);
      } else if (Array.isArray(summary.splits) && summary.splits.length >= 2) {
        pts = summary.splits
          .map((sp, spIdx) => {
            const val = extractSplitValueForOverlay(sp, metricKey);
            if (val === null) return null;
            return { x: spIdx + 1, y: val, label: sp.label || `#${spIdx + 1}` };
          })
          .filter(Boolean);
      }

      if (pts.length >= 1) {
        seriesList.push({
          name: state.seenAthletes.get(athleteId) || chosen.athlete_name || "-",
          color: colors[idx % colors.length],
          workout: chosen,
          points: pts
        });
      }
    });

    TA.renderOverlayComparisonChart(
      chartWrap,
      seriesList,
      { formatSplit },
      tr("overlayEmptyMsg", "比較対象の選手を選択してください"),
      {
        metricKey,
        xAxisMode: usesPercentAxis ? "percent" : "index",
        legendContainer: legendEl
      }
    );
  }

  // ── Boat Crew Visualization ──
  const SVG_NS = "http://www.w3.org/2000/svg";

  const BOAT_SPECS = {
    "1x": { code: "1x", i18nKey: "boat1x", displayName: "シングル", rowerCount: 1, hasCoxswain: false, isScull: true, widthFactor: 0.52, iconKind: "single" },
    "2x": { code: "2x", i18nKey: "boat2x", displayName: "ダブルスカル", rowerCount: 2, hasCoxswain: false, isScull: true, widthFactor: 0.66, iconKind: "double" },
    "2-": { code: "2-", i18nKey: "boat2Minus", displayName: "ペア", rowerCount: 2, hasCoxswain: false, isScull: false, widthFactor: 0.66, iconKind: "double" },
    "4x+": { code: "4x+", i18nKey: "boat4xPlus", displayName: "舵手付きクォード", rowerCount: 4, hasCoxswain: true, isScull: true, widthFactor: 0.80, iconKind: "group" },
    "4-": { code: "4-", i18nKey: "boat4Minus", displayName: "フォア", rowerCount: 4, hasCoxswain: false, isScull: false, widthFactor: 0.80, iconKind: "group" },
    "8+": { code: "8+", i18nKey: "boat8Plus", displayName: "エイト", rowerCount: 8, hasCoxswain: true, isScull: false, widthFactor: 0.94, iconKind: "group" }
  };

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function getBoatSeatLabels(spec) {
    const labels = [];
    for (let i = 1; i <= spec.rowerCount; i++) {
      if (i === 1) labels.push("Bow");
      else if (i === spec.rowerCount) labels.push("Stroke");
      else labels.push(String(i));
    }
    if (spec.hasCoxswain) labels.push("Cox");
    return labels;
  }

  function createHeaderCrewIcon(iconKind) {
    const svg = svgEl("svg", {
      class: "crew-header-icon",
      viewBox: "0 0 28 20",
      width: "24",
      height: "17",
      "aria-hidden": "true"
    });
    const drawPerson = (cx, cy, rHead, bodyW, bodyH, opacity = "1") => {
      svg.appendChild(svgEl("circle", { cx, cy, r: rHead, fill: "currentColor", opacity }));
      svg.appendChild(svgEl("path", {
        d: `M ${cx - bodyW / 2} ${cy + rHead + bodyH} C ${cx - bodyW / 2} ${cy + rHead + 1.5} ${cx + bodyW / 2} ${cy + rHead + 1.5} ${cx + bodyW / 2} ${cy + rHead + bodyH} Z`,
        fill: "currentColor",
        opacity
      }));
    };
    if (iconKind === "single") {
      drawPerson(14, 5.5, 3.2, 11, 7.5);
    } else if (iconKind === "double") {
      drawPerson(9.5, 7, 2.5, 8.5, 6, "0.78");
      drawPerson(18, 5.8, 3, 10.5, 7.2);
    } else {
      drawPerson(6.5, 7.2, 2.3, 7.5, 5.5, "0.75");
      drawPerson(21.5, 7.2, 2.3, 7.5, 5.5, "0.75");
      drawPerson(14, 5.8, 2.9, 10, 7);
    }
    return svg;
  }

  function appendSeatIcon(svg, cx, cy, isCox, isEmpty) {
    if (isCox) {
      svg.appendChild(svgEl("circle", {
        cx, cy, r: 12,
        fill: "rgba(249, 115, 22, 0.28)"
      }));
      const g = svgEl("g", {
        transform: `translate(${cx - 6}, ${cy - 5.5})`,
        fill: "#fb923c"
      });
      g.appendChild(svgEl("path", {
        d: "M10.5 1.5L4.5 4H2a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h.8l.9 2.6a.6.6 0 0 0 .57.4h1a.5.5 0 0 0 .47-.67L5.1 8l5.4 2.5a.5.5 0 0 0 .7-.46V1.96a.5.5 0 0 0-.7-.46z"
      }));
      svg.appendChild(g);
    } else {
      svg.appendChild(svgEl("circle", {
        cx, cy, r: 12,
        fill: "rgba(77, 203, 255, 0.2)"
      }));
      const fill = isEmpty ? "rgba(138, 144, 168, 0.55)" : "#4dcbff";
      svg.appendChild(svgEl("circle", { cx, cy: cy - 2.6, r: 2.6, fill }));
      svg.appendChild(svgEl("path", {
        d: `M ${cx - 4.8} ${cy + 5.6} C ${cx - 4.8} ${cy + 1.4} ${cx + 4.8} ${cy + 1.4} ${cx + 4.8} ${cy + 5.6} Z`,
        fill
      }));
    }
  }

  function buildCrewDiagramCard(boatTypeRaw, members) {
    const spec = BOAT_SPECS[boatTypeRaw];
    if (!spec) return null;

    const card = createEl("div", "crew-diagram-card");
    const boatName = tr(spec.i18nKey, spec.displayName);

    const titleRow = createEl("div", "crew-diagram-title");
    titleRow.appendChild(createHeaderCrewIcon(spec.iconKind));
    titleRow.appendChild(createEl("span", "", `${boatName} (${spec.code})`));
    card.appendChild(titleRow);

    const totalSeats = spec.rowerCount + (spec.hasCoxswain ? 1 : 0);
    const labels = getBoatSeatLabels(spec);
    const isSmallBoat = spec.code === "1x" || spec.code === "2x" || spec.code === "2-";
    const isEight = spec.code === "8+";

    const W = 560;
    const H = isSmallBoat ? 148 : isEight ? 236 : 190;
    const centerY = isSmallBoat ? 66 : isEight ? 118 : 95;
    const boatHeight = 16;

    const boatWidth = W * spec.widthFactor;
    const boatLeft = (W - boatWidth) / 2;
    const usableWidth = boatWidth * 0.85;
    const startX = boatLeft + boatWidth * 0.075;
    const bowX = boatLeft + boatWidth * 0.03;
    const sternX = boatLeft + boatWidth * 0.97;

    const svg = svgEl("svg", {
      class: "crew-diagram-svg",
      viewBox: `0 0 ${W} ${H}`,
      role: "img",
      "aria-label": tr("crewDiagramAria", `${boatName} (${spec.code}) クルー編成図`, { name: boatName, code: spec.code })
    });

    // Boat hull gradient
    const defs = svgEl("defs");
    const grad = svgEl("linearGradient", {
      id: `hull-grad-${spec.code.replace(/[^a-z0-9]/gi, "")}`,
      x1: "0%", y1: "0%", x2: "100%", y2: "0%"
    });
    grad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#4dcbff", "stop-opacity": "0.17" }));
    grad.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#3a8aff", "stop-opacity": "0.10" }));
    defs.appendChild(grad);
    svg.appendChild(defs);

    // Boat hull path
    const hullTop = centerY - boatHeight;
    const hullBot = centerY + boatHeight;
    const hullD = [
      `M ${bowX} ${centerY}`,
      `Q ${boatLeft + boatWidth * 0.08} ${centerY - boatHeight * 0.3} ${boatLeft + boatWidth * 0.2} ${hullTop}`,
      `L ${boatLeft + boatWidth * 0.8} ${hullTop}`,
      `Q ${boatLeft + boatWidth * 0.95} ${centerY - boatHeight * 0.5} ${sternX} ${centerY}`,
      `Q ${boatLeft + boatWidth * 0.95} ${centerY + boatHeight * 0.5} ${boatLeft + boatWidth * 0.8} ${hullBot}`,
      `L ${boatLeft + boatWidth * 0.2} ${hullBot}`,
      `Q ${boatLeft + boatWidth * 0.08} ${centerY + boatHeight * 0.3} ${bowX} ${centerY}`,
      "Z"
    ].join(" ");
    svg.appendChild(svgEl("path", {
      d: hullD,
      fill: `url(#${grad.getAttribute("id")})`,
      stroke: "rgba(77, 203, 255, 0.55)",
      "stroke-width": "1.5"
    }));

    // Oars (for 1x, 2x, 2- only)
    if (isSmallBoat) {
      for (let i = 0; i < spec.rowerCount; i++) {
        const seatX = startX + (usableWidth / (totalSeats + 1)) * (i + 1);
        if (spec.isScull) {
          svg.appendChild(svgEl("polyline", {
            points: `${seatX},${centerY} ${seatX - 4},${centerY - 22}`,
            fill: "none",
            stroke: "rgba(77, 203, 255, 0.42)",
            "stroke-width": "1.6",
            "stroke-linecap": "round"
          }));
          svg.appendChild(svgEl("polyline", {
            points: `${seatX},${centerY} ${seatX - 4},${centerY + 22}`,
            fill: "none",
            stroke: "rgba(77, 203, 255, 0.42)",
            "stroke-width": "1.6",
            "stroke-linecap": "round"
          }));
        } else {
          const isTopSide = i % 2 === 0;
          svg.appendChild(svgEl("polyline", {
            points: `${seatX},${centerY} ${seatX - 6},${isTopSide ? centerY - 24 : centerY + 24}`,
            fill: "none",
            stroke: "rgba(77, 203, 255, 0.42)",
            "stroke-width": "1.6",
            "stroke-linecap": "round"
          }));
        }
      }
    }

    // Leader polylines (for 4x+, 4-, 8+)
    const seatPositions = [];
    for (let i = 0; i < totalSeats; i++) {
      const seatX = startX + (usableWidth / (totalSeats + 1)) * (i + 1);
      const rawName = i < members.length ? String(members[i] || "").trim() : "";
      const isEmpty = rawName.length === 0;
      const isCox = spec.hasCoxswain && i === totalSeats - 1;

      let layout;
      if (isSmallBoat) {
        layout = {
          drawLine: false,
          nameX: seatX,
          nameY: centerY + 46
        };
      } else {
        const isTop = isEight ? Math.floor(i / 2) % 2 === 0 : i % 2 === 0;
        const isFurther = isEight && i % 2 !== 0 && i !== totalSeats - 1;
        const offsetY = isEight ? (isFurther ? 78 : 48) : 52;
        const lineY = isTop ? centerY - offsetY : centerY + offsetY;
        const dx = isFurther ? 24 : (isEight ? 12 : 15);
        const horizLen = isEight ? 26 : 28;
        const startY = isTop ? centerY - 14 : centerY + 14;
        const midX = seatX + dx;
        const endX = midX + horizLen;

        svg.appendChild(svgEl("polyline", {
          points: `${seatX},${startY} ${midX},${lineY} ${endX},${lineY}`,
          fill: "none",
          stroke: "rgba(148, 163, 184, 0.46)",
          "stroke-width": "1.2",
          "stroke-linecap": "round",
          "stroke-linejoin": "round"
        }));

        layout = {
          drawLine: true,
          nameX: midX + horizLen / 2,
          nameY: isTop ? lineY - 7 : lineY + 15
        };
      }

      seatPositions.push({ seatX, label: labels[i], rawName, isEmpty, isCox, layout });
    }

    // Seat labels & icons inside hull
    for (const s of seatPositions) {
      const labelEl = svgEl("text", {
        x: s.seatX,
        y: centerY - boatHeight - 7,
        "text-anchor": "middle",
        fill: s.isCox ? "#fb923c" : "#4dcbff",
        "font-size": "10.5",
        "font-weight": "700"
      });
      labelEl.textContent = s.label;
      svg.appendChild(labelEl);

      appendSeatIcon(svg, s.seatX, centerY, s.isCox, s.isEmpty);
    }

    // Crew member names
    for (const s of seatPositions) {
      const displayText = s.isEmpty ? "—" : (s.rawName.length > 10 ? `${s.rawName.slice(0, 9)}…` : s.rawName);
      const nameEl = svgEl("text", {
        x: s.layout.nameX,
        y: s.layout.nameY,
        "text-anchor": "middle",
        fill: s.isEmpty ? "rgba(138, 144, 168, 0.55)" : "#f0f2f8",
        "font-size": isEight ? "10.5" : "11.5",
        "font-weight": s.isEmpty ? "400" : "600"
      });
      nameEl.textContent = displayText;
      if (!s.isEmpty && s.rawName.length > 10) {
        const titleEl = svgEl("title");
        titleEl.textContent = s.rawName;
        nameEl.appendChild(titleEl);
      }
      svg.appendChild(nameEl);
    }

    // Bow direction indicator (bottom-left)
    const bowY = H - 10;
    const bowGroup = svgEl("g", { fill: "rgba(138, 144, 168, 0.65)" });
    bowGroup.appendChild(svgEl("polygon", {
      points: `${bowX},${bowY - 3.5} ${bowX + 6},${bowY - 7} ${bowX + 6},${bowY}`
    }));
    const bowText = svgEl("text", {
      x: bowX + 10,
      y: bowY,
      "font-size": "9.5",
      "font-weight": "600"
    });
    bowText.textContent = "Bow";
    bowGroup.appendChild(bowText);
    svg.appendChild(bowGroup);

    card.appendChild(svg);
    return card;
  }

  // ── Detail Modal ──
  function renderModalStampBar(w) {
    const stampsSection = $("modal-stamps-section");
    if (!stampsSection) return;
    const viewer = state.dashboard?.viewer || {};
    const team = state.dashboard?.team || {};
    const canStamp = isWritableTeamRole(viewer.role) && !team.is_suspended && team.has_web_access;
    const summaryObj = w.stamps_summary || {};
    const myStamps = Array.isArray(w.my_stamps) ? w.my_stamps : [];

    ["reviewed", "good", "nice_fight"].forEach((stampType) => {
      const btn = $(`stamp-btn-${stampType}`);
      const cntEl = $(`stamp-count-${stampType}`);
      if (cntEl) cntEl.textContent = String(Number(summaryObj[stampType]) || 0);
      if (btn) {
        btn.classList.toggle("active", myStamps.includes(stampType));
        btn.disabled = !canStamp;
      }
    });

    const noteEl = $("modal-reviewer-note");
    if (noteEl) {
      noteEl.textContent = w.latest_reviewer_name
        ? tr("stampLatestBy", `最新確認: ${w.latest_reviewer_name}`, { name: w.latest_reviewer_name })
        : "";
    }
    stampsSection.hidden = false;
  }

  async function toggleWorkoutStamp(stampType) {
    const w = state.currentModalWorkout;
    if (!w || !state.slugOrId) return;
    const viewer = state.dashboard?.viewer || {};
    if (!isWritableTeamRole(viewer.role)) {
      showToast(tr("stampViewerReadOnly", "閲覧専用アカウントではリアクションできません"));
      return;
    }

    try {
      const res = await apiFetch(
        `/web/teams/${encodeURIComponent(state.slugOrId)}/workouts/${encodeURIComponent(w.id)}/feedback`,
        {
          method: "POST",
          body: JSON.stringify({ stamp_type: stampType })
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed");
      }
      const data = await res.json();
      w.stamps_summary = w.stamps_summary || { reviewed: 0, good: 0, nice_fight: 0 };
      w.my_stamps = Array.isArray(w.my_stamps) ? w.my_stamps.slice() : [];
      if (data.toggled === "added") {
        w.stamps_summary[stampType] = (Number(w.stamps_summary[stampType]) || 0) + 1;
        if (!w.my_stamps.includes(stampType)) w.my_stamps.push(stampType);
        w.review_count = (Number(w.review_count) || 0) + 1;
        w.latest_reviewer_name = viewer.display_name || w.latest_reviewer_name;
      } else if (data.toggled === "removed") {
        w.stamps_summary[stampType] = Math.max(0, (Number(w.stamps_summary[stampType]) || 0) - 1);
        w.my_stamps = w.my_stamps.filter((s) => s !== stampType);
        w.review_count = Math.max(0, (Number(w.review_count) || 0) - 1);
      }
      renderModalStampBar(w);
      showToast(tr("stampUpdatedToast", "リアクションを更新しました"));
      applyFiltersAndRender();
    } catch (err) {
      showToast(formatUserErrorMessage(err, tr("errServer", "サーバーとの通信に失敗しました。")));
    }
  }

  async function loadWorkoutFeedbackComments(workoutId) {
    const listEl = $("modal-comments-list");
    if (!listEl || !state.slugOrId) return;
    clearElement(listEl);

    try {
      const res = await apiFetch(
        `/web/teams/${encodeURIComponent(state.slugOrId)}/workouts/${encodeURIComponent(workoutId)}/feedback`
      );
      if (!res.ok) {
        listEl.appendChild(createEl("p", "muted", tr("commentEmptyMsg", "まだコメントはありません")));
        return;
      }
      const data = await res.json();
      if (state.currentModalWorkout?.id !== workoutId) return;

      const comments = (data.items || []).filter((it) => typeof it.comment === "string" && it.comment.trim());
      if (comments.length === 0) {
        listEl.appendChild(createEl("p", "muted", tr("commentEmptyMsg", "まだコメントはありません")));
        return;
      }

      const viewer = state.dashboard?.viewer || {};
      const team = state.dashboard?.team || {};
      const isPrivileged = ["owner", "admin", "coach"].includes(String(viewer.role || "").toLowerCase());

      for (const item of comments) {
        const box = createEl("div", "comment-item");
        const head = createEl("div", "comment-item-head");
        const left = createEl("span", "comment-item-author", `${item.author_name || "-"} · ${roleLabel(item.author_role)}`);
        const rightWrap = document.createElement("span");
        rightWrap.appendChild(document.createTextNode(formatDateTime(item.created_at)));

        const isAuthor = item.author_kind === viewer.kind && item.author_id === viewer.id;
        if ((isAuthor || isPrivileged) && !team.is_suspended && team.has_web_access) {
          const delBtn = createEl("button", "btn-ghost btn-xs", tr("commentDeleteBtn", "削除"));
          delBtn.type = "button";
          delBtn.style.marginLeft = "0.5rem";
          delBtn.addEventListener("click", async () => {
            delBtn.disabled = true;
            try {
              const delRes = await apiFetch(
                `/web/teams/${encodeURIComponent(state.slugOrId)}/workouts/${encodeURIComponent(workoutId)}/feedback/${encodeURIComponent(item.id)}`,
                { method: "DELETE" }
              );
              if (!delRes.ok) throw new Error("Failed");
              if (state.currentModalWorkout) {
                state.currentModalWorkout.comment_count = Math.max(0, (Number(state.currentModalWorkout.comment_count) || 1) - 1);
                applyFiltersAndRender();
              }
              showToast(tr("commentDeletedToast", "コメントを削除しました"));
              await loadWorkoutFeedbackComments(workoutId);
            } catch (err) {
              showToast(formatUserErrorMessage(err, tr("errServer", "サーバーとの通信に失敗しました。")));
              delBtn.disabled = false;
            }
          });
          rightWrap.appendChild(delBtn);
        }

        head.appendChild(left);
        head.appendChild(rightWrap);
        box.appendChild(head);
        box.appendChild(createEl("div", "comment-item-body", item.comment));
        listEl.appendChild(box);
      }
    } catch {
      listEl.appendChild(createEl("p", "muted", tr("commentEmptyMsg", "まだコメントはありません")));
    }
  }

  function renderModalSeriesChart() {
    const w = state.currentModalWorkout;
    const chartBox = $("modal-series-chart");
    if (!w || !chartBox || typeof TA.renderWorkoutSeriesChart !== "function") return;
    const summary = TA.getSummary(w);
    const series = Array.isArray(summary.series) ? summary.series : [];
    TA.renderWorkoutSeriesChart(
      chartBox,
      series,
      state.currentModalSeriesMetric,
      { formatSplit, formatDuration },
      tr("seriesEmptyMsg", "時系列データがありません")
    );
  }

  function openWorkoutModal(w) {
    state.currentModalWorkout = w;
    state.currentModalSeriesMetric = "split_sec";

    const modalBadge = $("modal-type-badge");
    modalBadge.className = `modal-badge ${workoutTypeClass(w.type)}`;
    modalBadge.textContent = isOnWaterType(w.type)
      ? workoutTypeLabel(w.type)
      : `${workoutTypeLabel(w.type)} / ${w.format || "-"}`;

    const piece = typeof TA.classifyStandardPiece === "function" ? TA.classifyStandardPiece(w) : null;
    const prBadge = $("modal-pr-badge");
    if (prBadge) {
      prBadge.hidden = !(state.prIds && state.prIds.has(w.id));
      prBadge.textContent = tr("badgePR", "PR");
    }
    const pieceBadge = $("modal-piece-badge");
    if (pieceBadge) {
      pieceBadge.hidden = !piece;
      pieceBadge.textContent = piece || "";
    }
    const rpeVal = typeof TA.getRpe === "function" ? TA.getRpe(w) : null;
    const rpeBadge = $("modal-rpe-badge");
    if (rpeBadge) {
      rpeBadge.hidden = rpeVal === null;
      rpeBadge.textContent = rpeVal !== null ? tr("badgeRpe", `RPE ${rpeVal}`, { v: rpeVal }) : "";
    }

    $("modal-athlete-name").textContent = w.athlete_name || tr("unknownAthleteFull", "不明な選手");
    $("modal-date").textContent = formatDateTime(w.recorded_on);

    const tagsList = $("modal-tags-list");
    if (tagsList) {
      clearElement(tagsList);
      const visTags = typeof TA.getVisibleTags === "function" ? TA.getVisibleTags(w) : [];
      tagsList.hidden = visTags.length === 0;
      visTags.forEach((tag) => tagsList.appendChild(createEl("span", "tag-chip", tag)));
    }

    const sessionJumpBtn = $("btn-modal-session-jump");
    const sessionId = typeof TA.getManagerSessionId === "function" ? TA.getManagerSessionId(w) : null;
    if (sessionJumpBtn) {
      sessionJumpBtn.hidden = !sessionId;
    }

    renderModalStampBar(w);

    const metricsEl = $("modal-metrics");
    clearElement(metricsEl);
    const metricPairs = [
      [tr("metricDist", "距離"), formatDistance(w.distance_m)],
      [tr("metricTime", "時間"), formatDuration(w.duration_sec)],
      [tr("metricSplit", "500mペース"), formatSplit(w.split_500m_sec)],
      [tr("metricRate", "レート"), w.stroke_rate ? `${Math.round(w.stroke_rate)} spm` : "-"],
      [tr("metricPower", "平均パワー"), w.average_watt ? `${Math.round(w.average_watt)} W` : "-"],
      [tr("metricCalories", "消費カロリー"), w.calories ? `${Math.round(w.calories)} kcal` : "-"]
    ];
    for (const [label, val] of metricPairs) {
      const box = createEl("div", "modal-metric-box");
      box.appendChild(createEl("span", "", label));
      box.appendChild(createEl("strong", "", val));
      metricsEl.appendChild(box);
    }

    // 体重補正・効率指標
    const effSection = $("modal-efficiency-section");
    const effMetricsEl = $("modal-efficiency-metrics");
    if (effSection && effMetricsEl && typeof TA.computeMetrics === "function") {
      clearElement(effMetricsEl);
      const m = TA.computeMetrics(w, state.membersMap);
      const effPairs = [];
      if (m.weightKg !== null) effPairs.push([tr("lblWeightKg", "体重"), `${m.weightKg.toFixed(1)} kg`]);
      if (m.wf !== null) effPairs.push([tr("lblWeightFactor", "体重係数 Wf"), m.wf.toFixed(3)]);
      if (m.adjDurationSec !== null) effPairs.push([tr("lblAdjTime", "体重補正タイム"), formatDuration(m.adjDurationSec)]);
      if (m.adjSplitSec !== null) effPairs.push([tr("lblAdjSplit", "体重補正ペース"), formatSplit(m.adjSplitSec)]);
      if (m.wPerKg !== null) effPairs.push([tr("lblWPerKg", "パワー体重比"), `${m.wPerKg.toFixed(2)} W/kg`]);
      if (m.wattPerBpm !== null) effPairs.push([tr("lblWattPerBpm", "効率 Watt/BPM"), `${m.wattPerBpm.toFixed(2)}`]);
      if (w.avg_heart_rate) effPairs.push(["HR", `${Math.round(w.avg_heart_rate)}${w.max_heart_rate ? ` / max ${Math.round(w.max_heart_rate)}` : ""} bpm`]);

      effSection.hidden = effPairs.length === 0;
      for (const [label, val] of effPairs) {
        const box = createEl("div", "modal-metric-box");
        box.appendChild(createEl("span", "", label));
        box.appendChild(createEl("strong", "", val));
        effMetricsEl.appendChild(box);
      }
    }

    // 気象・潮汐コンディション
    const summaryObj = typeof TA.getSummary === "function" ? TA.getSummary(w) : {};
    const condSection = $("modal-conditions-section");
    const condList = $("modal-conditions-list");
    if (condSection && condList) {
      clearElement(condList);
      const condEntries = [];
      if (summaryObj.weather) {
        const wt = summaryObj.weather;
        const wParts = [wt.label];
        if (wt.temperatureC !== undefined && wt.temperatureC !== null) wParts.push(`${wt.temperatureC}°C`);
        if (wt.precipitationProb !== undefined && wt.precipitationProb !== null) wParts.push(`${wt.precipitationProb}%`);
        condEntries.push([tr("lblWeather", "天候・気温"), wParts.filter(Boolean).join(" / ") || "-"]);
      }
      if (summaryObj.tide) {
        const td = summaryObj.tide;
        const tParts = [td.stationName, td.tideType];
        if (td.tideLevelCm !== undefined && td.tideLevelCm !== null) tParts.push(`${td.tideLevelCm} cm`);
        if (td.phase) tParts.push(td.phase);
        condEntries.push([tr("lblTide", "潮汐"), tParts.filter(Boolean).join(" / ") || "-"]);
      }
      condSection.hidden = condEntries.length === 0;
      for (const [k, v] of condEntries) {
        const item = createEl("div", "summary-item");
        item.appendChild(createEl("span", "", k));
        item.appendChild(createEl("strong", "", v));
        condList.appendChild(item);
      }
    }

    const notesSection = $("modal-notes-section");
    if (w.notes && w.notes.trim()) {
      $("modal-notes-text").textContent = w.notes;
      notesSection.hidden = false;
    } else {
      notesSection.hidden = true;
    }

    const crewSection = $("modal-crew-section");
    const crewGrid = $("modal-crew-grid");
    clearElement(crewGrid);
    let hasCrew = false;
    if (w.crew_info) {
      try {
        const crew = typeof w.crew_info === "string" ? JSON.parse(w.crew_info) : w.crew_info;
        if (crew && Array.isArray(crew.members)) {
          hasCrew = true;
          const boatKey = crew.boatType || w.boat_type || "";
          const diagramCard = buildCrewDiagramCard(boatKey, crew.members);
          if (diagramCard) {
            crewGrid.className = "crew-diagram-wrap";
            crewGrid.appendChild(diagramCard);
          } else {
            crewGrid.className = "crew-grid";
            crew.members.forEach((name, idx) => {
              const seatEl = createEl("div", "crew-seat");
              seatEl.appendChild(createEl("span", "", `Seat ${idx + 1}${boatKey ? ` ${boatKey}` : ""}`));
              seatEl.appendChild(createEl("strong", "", name && name.trim() ? name : tr("seatUnassigned", "未設定")));
              crewGrid.appendChild(seatEl);
            });
          }
        }
      } catch {
        // JSON不正時は非表示
      }
    }
    crewSection.hidden = !hasCrew;

    // スプリット表
    const splitsSection = $("modal-splits-section");
    const splitsTbody = $("modal-splits-tbody");
    if (splitsSection && splitsTbody) {
      clearElement(splitsTbody);
      const splits = Array.isArray(summaryObj.splits) ? summaryObj.splits : [];
      splitsSection.hidden = splits.length === 0;
      for (const sp of splits) {
        const rowTr = document.createElement("tr");
        rowTr.appendChild(createEl("td", "", sp.label || `#${sp.index || "-"}`));
        rowTr.appendChild(createEl("td", "num", formatDistance(sp.distanceM)));
        rowTr.appendChild(createEl("td", "num", formatDuration(sp.durationSec)));
        rowTr.appendChild(createEl("td", "num", formatSplit(sp.paceSec)));
        rowTr.appendChild(createEl("td", "num", sp.spm ? `${Math.round(sp.spm)}` : "-"));
        rowTr.appendChild(createEl("td", "num", sp.watt ? `${Math.round(sp.watt)}` : "-"));
        rowTr.appendChild(createEl("td", "num", sp.heartRate ? `${Math.round(sp.heartRate)}` : "-"));
        splitsTbody.appendChild(rowTr);
      }
    }

    // 時系列グラフ
    const seriesSection = $("modal-series-section");
    if (seriesSection) {
      const series = Array.isArray(summaryObj.series) ? summaryObj.series : [];
      seriesSection.hidden = series.length < 2;
      document.querySelectorAll("#modal-series-metric-tabs .series-tab").forEach((tab) => {
        tab.classList.toggle("active", tab.getAttribute("data-series-metric") === state.currentModalSeriesMetric);
      });
      if (series.length >= 2) {
        renderModalSeriesChart();
      }
    }

    // 航跡ルート
    const routeSection = $("modal-route-section");
    const routeMap = $("modal-route-map");
    if (routeSection && routeMap && typeof TA.renderRouteSvg === "function") {
      const routePts = Array.isArray(summaryObj.route) ? summaryObj.route : [];
      if (routePts.length >= 2) {
        const rendered = TA.renderRouteSvg(routeMap, routePts, {
          start: tr("routeStart", "START"),
          goal: tr("routeGoal", "GOAL")
        });
        routeSection.hidden = !rendered;
      } else {
        clearElement(routeMap);
        routeSection.hidden = true;
      }
    }

    // 構造化済み以外のサマリー
    const sumSection = $("modal-summary-section");
    const sumList = $("modal-summary-list");
    clearElement(sumList);
    let hasSummary = false;
    if (summaryObj && typeof summaryObj === "object" && !Array.isArray(summaryObj)) {
      const entries = Object.entries(summaryObj)
        .filter(([k]) => !STRUCTURED_SUMMARY_KEYS.has(k))
        .slice(0, 12);
      if (entries.length > 0) {
        hasSummary = true;
        for (const [k, v] of entries) {
          const item = createEl("div", "summary-item");
          item.appendChild(createEl("span", "", k));
          item.appendChild(createEl("strong", "", typeof v === "object" ? JSON.stringify(v) : String(v)));
          sumList.appendChild(item);
        }
      }
    }
    sumSection.hidden = !hasSummary;

    // コメントフォーム制御
    const commentForm = $("form-modal-comment");
    const viewer = state.dashboard?.viewer || {};
    const team = state.dashboard?.team || {};
    const canComment = String(viewer.role || "").toLowerCase() !== "viewer" && !team.is_suspended && team.has_web_access;
    if (commentForm) {
      commentForm.hidden = !canComment;
      if ($("modal-comment-input")) $("modal-comment-input").value = "";
    }
    loadWorkoutFeedbackComments(w.id);

    $("detail-modal").hidden = false;
  }

  function closeWorkoutModal() {
    $("detail-modal").hidden = true;
    state.currentModalWorkout = null;
  }

  // ── Assignment Modal ──
  function updateAssignmentFormFields() {
    const kind = $("assign-kind")?.value || "standard_piece";
    const pieceWrap = $("assign-piece-wrap");
    const targetInput = $("assign-target-value");
    if (pieceWrap) {
      pieceWrap.hidden = kind !== "standard_piece";
    }
    if (targetInput) {
      if (kind === "distance_total") {
        targetInput.placeholder = tr("assignTargetDistHint", "目標合計距離 (km)");
        targetInput.step = "0.1";
        targetInput.required = true;
      } else if (kind === "workout_count") {
        targetInput.placeholder = tr("assignTargetCountHint", "目標回数");
        targetInput.step = "1";
        targetInput.required = true;
      } else {
        targetInput.placeholder = tr("assignTargetPieceHint", "任意: 目標タイム秒");
        targetInput.step = "0.1";
        targetInput.required = false;
      }
    }
  }

  function openAssignmentModal() {
    const modal = $("assignment-modal");
    if (!modal) return;
    $("assign-title").value = "";
    $("assign-kind").value = "standard_piece";
    $("assign-piece").value = "2000m";
    $("assign-mode").value = "any";
    $("assign-target-value").value = "";
    $("assign-description").value = "";
    $("assign-error").hidden = true;

    const today = new Date();
    const due = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
    $("assign-start-date").value = today.toISOString().slice(0, 10);
    $("assign-due-date").value = due.toISOString().slice(0, 10);
    updateAssignmentFormFields();
    modal.hidden = false;
  }

  function closeAssignmentModal() {
    const modal = $("assignment-modal");
    if (modal) modal.hidden = true;
  }

  async function handleAssignmentSubmit(e) {
    e.preventDefault();
    const errEl = $("assign-error");
    const submitBtn = $("btn-assign-submit");
    errEl.hidden = true;

    const title = $("assign-title").value.trim();
    if (!title) {
      errEl.textContent = tr("assignErrTitleRequired", "課題タイトルを入力してください。");
      errEl.hidden = false;
      return;
    }
    const kind = $("assign-kind").value;
    const pieceKey = kind === "standard_piece" ? $("assign-piece").value : null;
    const workoutMode = $("assign-mode").value;
    const rawTarget = $("assign-target-value").value.trim();
    const parsedTarget = rawTarget !== "" ? Number(rawTarget) : null;
    // iOSアプリと統一し、距離課題は km 入力をメートルに変換して送信する
    const targetVal = (kind === "distance_total" && Number.isFinite(parsedTarget))
      ? Math.round(parsedTarget * 1000)
      : parsedTarget;
    const startDate = $("assign-start-date").value;
    const dueDate = $("assign-due-date").value;
    const description = $("assign-description").value.trim();

    submitBtn.disabled = true;
    try {
      const res = await apiFetch(`/web/teams/${encodeURIComponent(state.slugOrId)}/assignments`, {
        method: "POST",
        body: JSON.stringify({
          title,
          target_kind: kind,
          piece_key: pieceKey,
          workout_mode: workoutMode,
          target_value: targetVal,
          start_date: startDate,
          due_date: dueDate,
          description: description || null
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || tr("errServer", "通信に失敗しました。"));
      }
      closeAssignmentModal();
      showToast(tr("assignCreatedToast", "課題を作成しました"));
      await tryLoadDashboard();
    } catch (err) {
      errEl.textContent = formatUserErrorMessage(err, tr("errServer", "通信に失敗しました。"));
      errEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  }

  // ── Contact / Feedback Modal ──
  function getContactPlaceholder(cat) {
    if (cat === "bug") return tr("phContactBug", "発生した画面や操作手順、表示されたエラーなどをご記入ください");
    if (cat === "feature") return tr("phContactFeature", "あると嬉しい機能や改善したい点をご記入ください");
    return tr("phContactOther", "お問い合わせ内容をご記入ください");
  }

  function getSelectedContactCategory() {
    const checked = document.querySelector('input[name="contact-category"]:checked');
    return checked ? checked.value : "bug";
  }

  function updateContactPlaceholder() {
    const msgEl = $("contact-message");
    if (!msgEl) return;
    msgEl.placeholder = getContactPlaceholder(getSelectedContactCategory());
  }

  function openContactModal() {
    const modal = $("contact-modal");
    if (!modal) return;
    $("contact-error").hidden = true;
    const teamName = (state.dashboard && state.dashboard.team && state.dashboard.team.name)
      || (state.publicTeam && state.publicTeam.name)
      || "";
    if ($("contact-club") && !$("contact-club").value.trim()) {
      $("contact-club").value = teamName;
    }
    const viewerEmail = state.dashboard && state.dashboard.viewer && state.dashboard.viewer.email
      ? state.dashboard.viewer.email
      : "";
    if ($("contact-email") && !$("contact-email").value.trim() && viewerEmail) {
      $("contact-email").value = viewerEmail;
    }
    updateContactPlaceholder();
    modal.hidden = false;
  }

  function closeContactModal() {
    const modal = $("contact-modal");
    if (modal) modal.hidden = true;
  }

  async function handleContactSubmit(e) {
    e.preventDefault();
    const errEl = $("contact-error");
    errEl.hidden = true;

    const category = getSelectedContactCategory();
    const clubName = $("contact-club").value.trim();
    const message = $("contact-message").value.trim();
    const needsReply = $("contact-needs-reply").checked;
    const replyEmail = $("contact-email").value.trim();

    if (!clubName) {
      errEl.textContent = tr("errClubRequired", "クラブ名を入力してください。");
      errEl.hidden = false;
      return;
    }
    if (!message) {
      errEl.textContent = tr("errMsgRequired", "内容を入力してください。");
      errEl.hidden = false;
      return;
    }
    if (needsReply && (!replyEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyEmail))) {
      errEl.textContent = tr("errReplyEmailInvalid", "返信を希望する場合は、有効なメールアドレスを入力してください。");
      errEl.hidden = false;
      return;
    }

    const submitBtn = $("btn-contact-submit");
    submitBtn.disabled = true;
    submitBtn.textContent = tr("btnSending", "送信中...");

    try {
      const targetKey = state.slugOrId || (state.dashboard && state.dashboard.team && (state.dashboard.team.slug || state.dashboard.team.id));
      const res = await apiFetch(`/web/teams/${encodeURIComponent(targetKey)}/feedback`, {
        method: "POST",
        body: JSON.stringify({
          category,
          club_name: clubName,
          message,
          needs_reply: needsReply,
          reply_email: needsReply ? replyEmail : "",
          page_url: location.href
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error(data.error || "Unauthorized");
        }
        throw new Error(data.error || tr("contactSendFailed", "送信に失敗しました。時間をおいて再度お試しください。"));
      }
      $("contact-message").value = "";
      $("contact-needs-reply").checked = false;
      $("contact-reply-wrap").hidden = true;
      closeContactModal();
      showToast(tr("contactSentToast", "送信しました。ご連絡ありがとうございます"));
    } catch (err) {
      errEl.textContent = formatUserErrorMessage(
        err,
        tr("contactSendFailed", "送信に失敗しました。通信環境をご確認のうえ再度お試しください。")
      );
      errEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = tr("btnSend", "送信する");
    }
  }

  // ── View / Tab Switching ──
  function switchViewTab(tabName) {
    state.activeViewTab = tabName;
    document.querySelectorAll("[data-view-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-view-tab") === tabName);
    });
    $("panel-feed").hidden = tabName !== "feed";
    if ($("panel-sessions")) $("panel-sessions").hidden = tabName !== "sessions";
    if ($("panel-leaderboards")) $("panel-leaderboards").hidden = tabName !== "leaderboards";
    if ($("panel-assignments")) $("panel-assignments").hidden = tabName !== "assignments";
    $("panel-athletes").hidden = tabName !== "athletes";
    $("panel-analytics").hidden = tabName !== "analytics";
  }

  // ── Event Binding ──
  function bindUIEvents() {
    const navToggle = $("nav-toggle");
    const mobileMenu = $("mobile-menu");
    if (navToggle && mobileMenu) {
      navToggle.addEventListener("click", () => {
        const open = mobileMenu.classList.toggle("open");
        navToggle.classList.toggle("open", open);
      });
      mobileMenu.querySelectorAll("a").forEach((a) => {
        a.addEventListener("click", () => {
          mobileMenu.classList.remove("open");
          navToggle.classList.remove("open");
        });
      });
    }

    window.addEventListener("popstate", () => {
      location.reload();
    });

    document.querySelectorAll("[data-view-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchViewTab(btn.getAttribute("data-view-tab")));
    });

    document.querySelectorAll(".toggle-pw").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = $(btn.getAttribute("data-target"));
        if (!input) return;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.textContent = show ? tr("btnHide", "隠す") : tr("btnShow", "表示");
      });
    });

    $("btn-regen-code").addEventListener("click", startNewAppSession);

    $("form-slug-jump").addEventListener("submit", async (e) => {
      e.preventDefault();
      const key = extractSlugInput($("slug-jump-input").value);
      if (!key || !/^[a-zA-Z0-9_-]+$/.test(key)) {
        showToast(tr("slugToastInvalid", "専用URLのチーム識別子（半角英数字・ハイフン・アンダースコア）を入力してください"));
        return;
      }
      const submitBtn = $("form-slug-jump").querySelector("button[type='submit']");
      if (submitBtn) submitBtn.disabled = true;

      setLoadingMessage(tr("authenticating", "認証中..."));
      showOnlyView("view-loading");

      let resolvedKey = key;
      try {
        const res = await apiFetch(`/web/teams/${encodeURIComponent(key)}/public`);
        if (res.status === 404) {
          showOnlyView("view-auth");
          showToast(tr("notFoundTitle", "指定された専用URLのチームが見つかりません"));
          return;
        }
        if (res.ok) {
          const team = await res.json();
          resolvedKey = team.slug || team.id || key;
          state.publicTeam = team;
          state.slugOrId = resolvedKey;
          document.title = `${team.name} — RowPilot Team Web`;

          const loaded = await tryLoadDashboard();
          if (loaded) {
            history.pushState(null, "", buildTeamUrl(resolvedKey));
            return;
          }

          history.pushState(null, "", buildTeamUrl(resolvedKey));
          enterAuthView();
          return;
        }
      } catch (err) {
        showOnlyView("view-auth");
        showToast(
          formatUserErrorMessage(
            err,
            tr("errNetwork", "通信エラーが発生しました。通信環境をご確認のうえ再度お試しください。")
          )
        );
        return;
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
      showOnlyView("view-auth");
      showToast(tr("errServer", "チーム情報の取得に失敗しました。通信環境をご確認のうえ再度お試しください。"));
    });

    $("btn-show-reset").addEventListener("click", () => {
      $("form-coach-login").hidden = true;
      $("team-select-panel").hidden = true;
      $("form-coach-reset").hidden = false;
      $("reset-error").hidden = true;
      $("reset-success").hidden = true;
    });

    $("btn-back-login").addEventListener("click", () => {
      $("form-coach-reset").hidden = true;
      $("team-select-panel").hidden = true;
      $("form-coach-login").hidden = false;
      $("coach-login-error").hidden = true;
    });

    $("btn-cancel-team-select").addEventListener("click", () => {
      $("team-select-panel").hidden = true;
      $("form-coach-login").hidden = false;
      $("coach-login-error").hidden = true;
    });

    $("form-coach-login").addEventListener("submit", handleCoachLogin);
    $("form-coach-reset").addEventListener("submit", handleCoachResetRequest);
    $("form-set-password").addEventListener("submit", handleSetPassword);

    $("btn-contact").addEventListener("click", openContactModal);

    if ($("btn-live-monitor")) {
      $("btn-live-monitor").addEventListener("click", () => {
        if (state.isLiveMapOpen) {
          closeLiveMapView();
        } else {
          openLiveMapView();
        }
      });
    }
    if ($("btn-live-back")) {
      $("btn-live-back").addEventListener("click", closeLiveMapView);
    }
    if ($("btn-live-refresh")) {
      $("btn-live-refresh").addEventListener("click", () => fetchAndRenderLiveSessions(true));
    }
    if ($("btn-live-fit")) {
      $("btn-live-fit").addEventListener("click", fitLiveMapToBoats);
    }
    if ($("btn-live-layer-satellite")) {
      $("btn-live-layer-satellite").addEventListener("click", () => setLiveMapLayer("satellite"));
    }
    if ($("btn-live-layer-standard")) {
      $("btn-live-layer-standard").addEventListener("click", () => setLiveMapLayer("standard"));
    }
    if ($("live-map-badge")) {
      $("live-map-badge").addEventListener("click", toggleLiveFastTestMode);
      $("live-map-badge").addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleLiveFastTestMode();
        }
      });
    }
    document.addEventListener("visibilitychange", () => {
      if (!state.isLiveMapOpen) return;
      if (document.visibilityState === "visible") {
        startLiveMapPolling();
      } else {
        stopLiveMapPolling();
      }
    });

    $("btn-refresh").addEventListener("click", async () => {
      if (state.isLiveMapOpen) {
        await fetchAndRenderLiveSessions(true);
        showToast("ライブ位置情報を更新しました");
        return;
      }
      const ok = await tryLoadDashboard();
      if (ok) {
        showToast(tr("refreshOk", "最新の記録を取得しました"));
      } else {
        showToast(tr("refreshFail", "最新の記録を取得できませんでした。通信環境をご確認のうえ再度お試しください。"));
      }
    });

    $("btn-logout").addEventListener("click", async () => {
      stopLiveMapPolling();
      try {
        await apiFetch("/web-auth/logout", { method: "POST" });
      } catch {
        // 無視
      }
      clearFallbackToken();
      document.body.classList.remove("is-authenticated");
      state.dashboard = null;
      state.slugOrId = null;
      state.publicTeam = null;
      location.assign(buildTeamUrl(""));
    });

    $("btn-print").addEventListener("click", () => window.print());
    $("btn-export-csv").addEventListener("click", handleExportCsv);
    if ($("btn-load-more-workouts")) {
      $("btn-load-more-workouts").addEventListener("click", handleLoadMoreWorkouts);
    }

    $("filter-q").addEventListener("input", applyFiltersAndRender);
    ["filter-athlete", "filter-type", "filter-piece", "filter-tag", "filter-reviewed", "filter-from", "filter-to"].forEach((id) => {
      if ($(id)) $(id).addEventListener("change", applyFiltersAndRender);
    });

    if ($("lb-mode-filter")) $("lb-mode-filter").addEventListener("change", renderLeaderboardsPanel);
    if ($("lb-sort-mode")) $("lb-sort-mode").addEventListener("change", renderLeaderboardsPanel);
    if ($("analytics-trend-athlete")) $("analytics-trend-athlete").addEventListener("change", renderIndividualTrendCharts);
    if ($("analytics-trend-piece")) $("analytics-trend-piece").addEventListener("change", renderIndividualTrendCharts);
    if ($("overlay-piece-filter")) $("overlay-piece-filter").addEventListener("change", renderOverlayComparisonSection);
    if ($("overlay-metric-select")) $("overlay-metric-select").addEventListener("change", renderOverlayComparisonSection);

    $("filter-period").addEventListener("change", () => {
      const isCustom = $("filter-period").value === "custom";
      $("custom-date-from-wrap").hidden = !isCustom;
      $("custom-date-to-wrap").hidden = !isCustom;
      applyFiltersAndRender();
    });

    if ($("btn-toggle-filters")) {
      $("btn-toggle-filters").addEventListener("click", () => {
        const section = $("filter-section");
        const nextOpen = !(section && section.classList.contains("is-open"));
        setFiltersOpen(nextOpen);
      });
    }
    if ($("btn-close-filters")) {
      $("btn-close-filters").addEventListener("click", () => setFiltersOpen(false));
    }
    if ($("btn-reset-filters")) {
      $("btn-reset-filters").addEventListener("click", resetAllFilters);
    }
    if ($("btn-reset-filters-quick")) {
      $("btn-reset-filters-quick").addEventListener("click", resetAllFilters);
    }
    updateFilterSummaryUi();

    $("athlete-sort").addEventListener("change", renderAthleteSummary);

    $("modal-close").addEventListener("click", closeWorkoutModal);
    $("detail-modal").addEventListener("click", (e) => {
      if (e.target === $("detail-modal")) closeWorkoutModal();
    });

    if ($("btn-modal-session-jump")) {
      $("btn-modal-session-jump").addEventListener("click", () => {
        const w = state.currentModalWorkout;
        const sid = w && typeof TA.getManagerSessionId === "function" ? TA.getManagerSessionId(w) : null;
        if (!sid) return;
        closeWorkoutModal();
        state.highlightedSessionId = sid;
        switchViewTab("sessions");
        renderSessionsPanel();
        const card = document.querySelector(`[data-session-id="${CSS.escape(sid)}"]`);
        if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }

    ["reviewed", "good", "nice_fight"].forEach((stampType) => {
      const btn = $(`stamp-btn-${stampType}`);
      if (btn) btn.addEventListener("click", () => toggleWorkoutStamp(stampType));
    });

    document.querySelectorAll("#modal-series-metric-tabs .series-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.currentModalSeriesMetric = btn.getAttribute("data-series-metric") || "split_sec";
        document.querySelectorAll("#modal-series-metric-tabs .series-tab").forEach((el) => {
          el.classList.toggle("active", el === btn);
        });
        renderModalSeriesChart();
      });
    });

    if ($("form-modal-comment")) {
      $("form-modal-comment").addEventListener("submit", async (e) => {
        e.preventDefault();
        const w = state.currentModalWorkout;
        const input = $("modal-comment-input");
        const submitBtn = $("btn-modal-comment-submit");
        if (!w || !input) return;
        const text = input.value.trim();
        if (!text) return;

        submitBtn.disabled = true;
        try {
          const res = await apiFetch(
            `/web/teams/${encodeURIComponent(state.slugOrId)}/workouts/${encodeURIComponent(w.id)}/feedback`,
            {
              method: "POST",
              body: JSON.stringify({ comment: text })
            }
          );
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || "Failed");
          }
          input.value = "";
          w.comment_count = (Number(w.comment_count) || 0) + 1;
          showToast(tr("commentAddedToast", "コメントを投稿しました"));
          applyFiltersAndRender();
          await loadWorkoutFeedbackComments(w.id);
        } catch (err) {
          showToast(formatUserErrorMessage(err, tr("errServer", "サーバーとの通信に失敗しました。")));
        } finally {
          submitBtn.disabled = false;
        }
      });
    }

    if ($("btn-open-assignment-modal")) {
      $("btn-open-assignment-modal").addEventListener("click", openAssignmentModal);
    }
    if ($("assignment-modal")) {
      $("assignment-modal-close").addEventListener("click", closeAssignmentModal);
      $("btn-assign-cancel").addEventListener("click", closeAssignmentModal);
      $("assignment-modal").addEventListener("click", (e) => {
        if (e.target === $("assignment-modal")) closeAssignmentModal();
      });
      $("assign-kind").addEventListener("change", updateAssignmentFormFields);
      $("form-assignment").addEventListener("submit", handleAssignmentSubmit);
    }

    if ($("contact-modal")) {
      $("contact-modal-close").addEventListener("click", closeContactModal);
      $("btn-contact-cancel").addEventListener("click", closeContactModal);
      $("contact-modal").addEventListener("click", (e) => {
        if (e.target === $("contact-modal")) closeContactModal();
      });
      $("form-contact").addEventListener("submit", handleContactSubmit);
      document.querySelectorAll('input[name="contact-category"]').forEach((radio) => {
        radio.addEventListener("change", updateContactPlaceholder);
      });
      $("contact-needs-reply").addEventListener("change", () => {
        const needsReply = $("contact-needs-reply").checked;
        $("contact-reply-wrap").hidden = !needsReply;
        if (needsReply) {
          $("contact-email").focus();
        }
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!$("detail-modal").hidden) closeWorkoutModal();
        if ($("assignment-modal") && !$("assignment-modal").hidden) closeAssignmentModal();
        if ($("contact-modal") && !$("contact-modal").hidden) closeContactModal();
      }
    });
  }

  // ── MAX Live Boat Monitor ──
  function escapeHtmlLive(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function liveSessionVisualClass(session) {
    if (session.connection_state === "lost") return "lost";
    if (session.status === "paused") return "paused";
    if (session.connection_state === "stale") return "stale";
    return "active";
  }

  function liveSessionStatusText(session) {
    if (session.connection_state === "lost") return "信号途絶";
    if (session.status === "paused") return "一時停止";
    if (session.connection_state === "stale") return "更新遅延";
    return "航行中";
  }

  function formatLivePace(sec) {
    if (!Number.isFinite(sec) || sec <= 0 || sec >= 3600) return "--:--";
    const totalTenths = Math.round(sec * 10);
    const mins = Math.floor(totalTenths / 600);
    const secs = Math.floor((totalTenths % 600) / 10);
    const tenths = totalTenths % 10;
    return `${mins}:${String(secs).padStart(2, "0")}.${tenths}`;
  }

  function formatLiveElapsed(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "00:00";
    const total = Math.floor(sec);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function formatLiveDistance(m) {
    if (!Number.isFinite(m) || m < 0) return "0 m";
    if (m >= 1000) return `${(m / 1000).toFixed(2)} km`;
    return `${Math.round(m)} m`;
  }

  function formatLiveAge(ageSec) {
    const s = Number.isFinite(ageSec) ? Math.max(0, Math.floor(ageSec)) : 0;
    if (s < 5) return "たった今";
    if (s < 60) return `${s}秒前`;
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return rem > 0 ? `${mins}分${rem}秒前` : `${mins}分前`;
  }

  function updateLiveMonitorHeaderButton() {
    const btn = $("btn-live-monitor");
    const label = $("btn-live-monitor-label");
    if (!btn || !label) return;
    const canView = Boolean(state.dashboard && state.dashboard.team && state.dashboard.team.can_view_live_tracking);
    btn.hidden = !canView;
    btn.classList.toggle("is-active-view", state.isLiveMapOpen);
    label.textContent = state.isLiveMapOpen ? "ダッシュボードに戻る" : "チーム内の艇を監視する";
  }

  function ensureLiveMapInitialized() {
    if (state.liveMapInstance) return true;
    const container = $("live-leaflet-map");
    if (!container) return false;
    if (typeof window.L === "undefined") {
      const errEl = $("live-map-error");
      if (errEl) {
        errEl.textContent = "地図ライブラリの読み込みに失敗しました。ページを再読み込みしてください。";
        errEl.hidden = false;
      }
      return false;
    }

    const map = window.L.map(container, {
      center: [36.2048, 138.2529],
      zoom: 6,
      zoomControl: true
    });

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!state.liveHasAutoFitted && state.liveMapInstance && state.liveSessions.length === 0) {
            state.liveMapInstance.setView([pos.coords.latitude, pos.coords.longitude], 14, { animate: false });
          }
        },
        () => {
          // 位置情報未許可時は広域表示のまま維持
        },
        { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }
      );
    }

    const satelliteLayer = window.L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 19,
        attribution: "Tiles &copy; Esri"
      }
    );

    const standardLayer = window.L.tileLayer(
      "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors"
      }
    );

    state.liveTileLayers = { satellite: satelliteLayer, standard: standardLayer };
    state.liveMapInstance = map;
    setLiveMapLayer(state.liveActiveLayer || "satellite");
    return true;
  }

  function setLiveMapLayer(layerName) {
    state.liveActiveLayer = layerName === "standard" ? "standard" : "satellite";
    const satBtn = $("btn-live-layer-satellite");
    const stdBtn = $("btn-live-layer-standard");
    if (satBtn) satBtn.classList.toggle("active", state.liveActiveLayer === "satellite");
    if (stdBtn) stdBtn.classList.toggle("active", state.liveActiveLayer === "standard");

    if (!state.liveMapInstance || !state.liveTileLayers) return;
    const { satellite, standard } = state.liveTileLayers;
    if (state.liveActiveLayer === "satellite") {
      if (state.liveMapInstance.hasLayer(standard)) state.liveMapInstance.removeLayer(standard);
      if (!state.liveMapInstance.hasLayer(satellite)) satellite.addTo(state.liveMapInstance);
    } else {
      if (state.liveMapInstance.hasLayer(satellite)) state.liveMapInstance.removeLayer(satellite);
      if (!state.liveMapInstance.hasLayer(standard)) standard.addTo(state.liveMapInstance);
    }
  }

  function openLiveMapView() {
    if (!state.dashboard || !state.dashboard.team || !state.dashboard.team.can_view_live_tracking) {
      showToast("ライブ位置監視は MAX プランで閲覧権限があるメンバーのみ利用できます");
      return;
    }
    const team = state.dashboard.team;
    const titleEl = $("live-map-team-name");
    if (titleEl) {
      titleEl.textContent = `${team.name} — ライブ位置監視`;
    }
    state.liveHasAutoFitted = false;
    state.liveSelectedUserId = null;
    showOnlyView("view-live-map");

    if (ensureLiveMapInitialized()) {
      setTimeout(() => {
        if (state.liveMapInstance) {
          state.liveMapInstance.invalidateSize();
        }
      }, 60);
    }
    startLiveMapPolling();
  }

  function closeLiveMapView() {
    stopLiveMapPolling();
    showOnlyView("view-dashboard");
  }

  function updateLiveFastBadgeUI() {
    const badge = $("live-map-badge");
    if (!badge) return;
    badge.classList.toggle("is-fast", Boolean(state.liveFastMode));
    badge.textContent = state.liveFastMode ? "MAX LIVE · 1s" : "MAX LIVE";
  }

  async function toggleLiveFastTestMode() {
    if (!state.dashboard || !state.dashboard.team) return;
    const teamKey = state.slugOrId || state.dashboard.team.slug || state.dashboard.team.id;
    const nextEnabled = !state.liveFastMode;
    try {
      const res = await apiFetch(`/web/teams/${encodeURIComponent(teamKey)}/live-tracking-test-mode`, {
        method: "PUT",
        body: JSON.stringify({ enabled: nextEnabled })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        showToast((body && body.error) || "更新間隔の切り替えに失敗しました");
        return;
      }
      const data = await res.json();
      applyLivePollInterval(Boolean(data.fast_mode), Number(data.poll_interval_sec) || (data.fast_mode ? 1 : 5));
      showToast(
        state.liveFastMode
          ? "テストモード: 1秒更新に切り替えました（15分で自動解除）"
          : "通常モード: 5秒更新に戻しました"
      );
      await fetchAndRenderLiveSessions(false);
    } catch {
      showToast("更新間隔の切り替えに失敗しました");
    }
  }

  function applyLivePollInterval(fastMode, intervalSec) {
    const clampedSec = Math.max(1, Math.min(60, Number.isFinite(intervalSec) ? intervalSec : 5));
    const nextMs = clampedSec * 1000;
    const changed = state.liveFastMode !== fastMode || state.livePollIntervalMs !== nextMs;
    state.liveFastMode = fastMode;
    state.livePollIntervalMs = nextMs;
    updateLiveFastBadgeUI();
    if (changed && state.isLiveMapOpen && state.livePollTimer) {
      restartLivePollTimerOnly();
    }
  }

  function restartLivePollTimerOnly() {
    if (state.livePollTimer) {
      clearInterval(state.livePollTimer);
      state.livePollTimer = null;
    }
    state.livePollTimer = setInterval(() => {
      if (!state.isLiveMapOpen || document.visibilityState !== "visible") return;
      fetchAndRenderLiveSessions(false);
    }, state.livePollIntervalMs || 5000);
  }

  function startLiveMapPolling() {
    stopLiveMapPolling();
    updateLiveFastBadgeUI();
    fetchAndRenderLiveSessions(false);
    restartLivePollTimerOnly();
  }

  function stopLiveMapPolling() {
    if (state.livePollTimer) {
      clearInterval(state.livePollTimer);
      state.livePollTimer = null;
    }
  }

  async function fetchAndRenderLiveSessions(manual) {
    if (!state.dashboard || !state.dashboard.team) return;
    const teamKey = state.slugOrId || state.dashboard.team.slug || state.dashboard.team.id;
    const errEl = $("live-map-error");
    const statusEl = $("live-map-status-text");

    try {
      const res = await apiFetch(`/web/teams/${encodeURIComponent(teamKey)}/live-sessions`);
      if (res.status === 401) {
        stopLiveMapPolling();
        clearFallbackToken();
        enterAuthView();
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const msg = (body && body.error) || "ライブ位置情報の取得に失敗しました。";
        if (errEl) {
          errEl.textContent = msg;
          errEl.hidden = false;
        }
        return;
      }
      const data = await res.json();
      if (errEl) errEl.hidden = true;
      const isFast = Boolean(data.fast_mode);
      const pollSec = Number(data.poll_interval_sec) || (isFast ? 1 : 5);
      applyLivePollInterval(isFast, pollSec);
      renderLiveSessions(data);
      if (statusEl) {
        const nowStr = new Date().toLocaleTimeString("ja-JP", { hour12: false });
        const count = Array.isArray(data.sessions) ? data.sessions.length : 0;
        const intervalNote = isFast ? `${pollSec}秒ごとに自動更新・テストモード` : `${pollSec}秒ごとに自動更新`;
        statusEl.textContent = count > 0
          ? `${count} 艇を監視中 ・ 最終更新 ${nowStr}（${intervalNote}）`
          : `現在航行中の艇なし ・ 最終確認 ${nowStr}（${intervalNote}）`;
      }
    } catch (err) {
      if (errEl) {
        errEl.textContent = formatUserErrorMessage(err, "ライブ位置情報を取得できませんでした。");
        errEl.hidden = false;
      }
      if (manual) {
        showToast("ライブ位置情報を更新できませんでした");
      }
    }
  }

  function buildLiveMarkerIcon(session) {
    const cls = liveSessionVisualClass(session);
    const spmText = Number.isFinite(session.spm) ? `${session.spm}` : "0";
    const safeName = escapeHtmlLive(session.display_name || "メンバー");
    const arrowHtml = Number.isFinite(session.course) && session.course >= 0
      ? `<span class="live-marker-arrow" style="transform:rotate(${Math.round(session.course)}deg)"></span>`
      : "";
    return window.L.divIcon({
      className: "live-marker-wrapper",
      html: `<div class="live-marker-pin ${cls}">
        <div class="live-marker-label">${safeName} · ${spmText}</div>
        <div class="live-marker-dot">${arrowHtml}</div>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0]
    });
  }

  function renderLiveSessions(data) {
    const sessions = Array.isArray(data && data.sessions) ? data.sessions : [];
    state.liveSessions = sessions;

    const emptyOverlay = $("live-empty-overlay");
    const countPill = $("live-boat-count");
    const listEl = $("live-boat-list");

    if (countPill) countPill.textContent = `${sessions.length} 艇`;
    if (emptyOverlay) emptyOverlay.hidden = sessions.length > 0;

    if (state.liveSelectedUserId && !sessions.some((s) => s.user_id === state.liveSelectedUserId)) {
      state.liveSelectedUserId = null;
    }

    // マップマーカー同期
    if (state.liveMapInstance && typeof window.L !== "undefined") {
      const activeIds = new Set(sessions.map((s) => s.user_id));
      for (const [uid, marker] of state.liveMarkers.entries()) {
        if (!activeIds.has(uid)) {
          state.liveMapInstance.removeLayer(marker);
          state.liveMarkers.delete(uid);
        }
      }

      for (const s of sessions) {
        const latLng = [s.latitude, s.longitude];
        const icon = buildLiveMarkerIcon(s);
        let marker = state.liveMarkers.get(s.user_id);
        if (marker) {
          marker.setLatLng(latLng);
          marker.setIcon(icon);
        } else {
          marker = window.L.marker(latLng, { icon }).addTo(state.liveMapInstance);
          marker.on("click", () => {
            state.liveSelectedUserId = s.user_id;
            focusLiveBoat(s);
            renderLiveBoatSidebar(state.liveSessions);
          });
          state.liveMarkers.set(s.user_id, marker);
        }
      }

      if (!state.liveHasAutoFitted && sessions.length > 0) {
        state.liveHasAutoFitted = true;
        fitLiveMapToBoats();
      }
    }

    if (listEl) {
      renderLiveBoatSidebar(sessions);
    }
  }

  function renderLiveBoatSidebar(sessions) {
    const listEl = $("live-boat-list");
    if (!listEl) return;
    clearElement(listEl);

    if (!sessions.length) {
      listEl.appendChild(
        createEl("div", "live-boat-empty-side", "現在、チーム内の艇は出ていないようです。")
      );
      return;
    }

    for (const s of sessions) {
      const card = createEl("button", `live-boat-card${state.liveSelectedUserId === s.user_id ? " selected" : ""}`);
      card.type = "button";
      card.addEventListener("click", () => {
        state.liveSelectedUserId = s.user_id;
        focusLiveBoat(s);
        renderLiveBoatSidebar(state.liveSessions);
      });

      const head = createEl("div", "live-boat-card-head");
      const nameWrap = createEl("div", "live-boat-name");
      nameWrap.appendChild(createEl("span", `live-status-dot ${liveSessionVisualClass(s)}`));
      nameWrap.appendChild(document.createTextNode(s.display_name || "メンバー"));
      head.appendChild(nameWrap);
      head.appendChild(createEl("span", "live-boat-age", `${liveSessionStatusText(s)} · ${formatLiveAge(s.age_sec)}`));
      card.appendChild(head);

      const metrics = createEl("div", "live-boat-metrics");
      const addMetric = (label, val) => {
        const box = createEl("div", "live-metric-box");
        box.appendChild(createEl("span", "live-metric-label", label));
        box.appendChild(createEl("span", "live-metric-val", val));
        metrics.appendChild(box);
      };
      addMetric("SPM", Number.isFinite(s.spm) ? `${s.spm}` : "0");
      addMetric("ペース", formatLivePace(s.pace_500m_sec));
      addMetric("速度", Number.isFinite(s.speed_kmh) ? `${s.speed_kmh.toFixed(1)} km/h` : "--");
      addMetric("距離", formatLiveDistance(s.distance_m));
      addMetric("経過", formatLiveElapsed(s.elapsed_sec));
      addMetric("心拍", Number.isFinite(s.heart_rate) ? `${s.heart_rate} bpm` : "--");
      card.appendChild(metrics);

      const subRow = createEl("div", "live-boat-subrow");
      if (Number.isFinite(s.battery_level)) {
        subRow.appendChild(createEl("span", "", `バッテリー ${Math.round(s.battery_level * 100)}%`));
      }
      if (Number.isFinite(s.horizontal_accuracy)) {
        subRow.appendChild(createEl("span", "", `GPS ±${Math.round(s.horizontal_accuracy)}m`));
      }
      if (subRow.childNodes.length > 0) {
        card.appendChild(subRow);
      }

      listEl.appendChild(card);
    }
  }

  function focusLiveBoat(session) {
    if (!state.liveMapInstance || !session) return;
    state.liveMapInstance.setView([session.latitude, session.longitude], Math.max(state.liveMapInstance.getZoom(), 16), {
      animate: true
    });
  }

  function fitLiveMapToBoats() {
    if (!state.liveMapInstance || !state.liveSessions.length) return;
    if (state.liveSessions.length === 1) {
      focusLiveBoat(state.liveSessions[0]);
      return;
    }
    const bounds = window.L.latLngBounds(state.liveSessions.map((s) => [s.latitude, s.longitude]));
    state.liveMapInstance.fitBounds(bounds, { padding: [48, 48], maxZoom: 16 });
  }

  function renderTeamSelection(teams) {
    const list = $("team-select-list");
    clearElement(list);

    for (const team of teams) {
      const btn = createEl("button", "team-select-btn");
      btn.type = "button";
      btn.appendChild(createEl("span", "team-select-name", team.name || "RowPilot Team"));
      if (team.slug) {
        btn.appendChild(createEl("span", "team-select-slug", `/teams/${team.slug}/`));
      }
      btn.addEventListener("click", () => submitCoachLogin(team.id));
      list.appendChild(btn);
    }

    $("form-coach-login").hidden = true;
    $("form-coach-reset").hidden = true;
    $("team-select-panel").hidden = false;
  }

  async function submitCoachLogin(overrideSlugOrId) {
    const errEl = $("coach-login-error");
    errEl.hidden = true;

    const email = $("coach-email").value.trim();
    const password = $("coach-password").value;
    if (!email || !password) {
      errEl.textContent = tr("errEmailPwRequired", "メールアドレスとパスワードを入力してください。");
      errEl.hidden = false;
      return;
    }

    const btn = $("btn-coach-login");
    btn.disabled = true;
    document.querySelectorAll(".team-select-btn").forEach((b) => {
      b.disabled = true;
    });

    try {
      const targetSlug = overrideSlugOrId || state.slugOrId;
      const payload = targetSlug
        ? { slug_or_id: targetSlug, email, password }
        : { email, password };

      const res = await apiFetch("/web-auth/coach/login", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error(data.error || tr("errAuthFailed", "認証に失敗しました。入力内容をご確認のうえ、解決しない場合はサポートページからお問い合わせください。"));
        }
        throw new Error(data.error || tr("errLoginFailed", "ログインに失敗しました。時間をおいて再度お試しください。"));
      }

      if (data.requires_team_selection && Array.isArray(data.teams)) {
        renderTeamSelection(data.teams);
        return;
      }

      saveFallbackTokenIfNeeded(data.web_token);
      $("coach-password").value = "";

      const targetKey = data.team_slug || data.team_id;
      if (!state.slugOrId || (targetKey && state.slugOrId !== data.team_slug && state.slugOrId !== data.team_id)) {
        if (targetKey) {
          location.assign(buildTeamUrl(targetKey));
          return;
        }
      }

      $("team-select-panel").hidden = true;
      $("form-coach-login").hidden = false;
      const ok = await tryLoadDashboard();
      if (!ok) {
        throw new Error(tr("errDashboardLoad", "ダッシュボードの読み込みに失敗しました。通信環境をご確認のうえ、解決しない場合はサポートページからお問い合わせください。"));
      }
    } catch (err) {
      $("team-select-panel").hidden = true;
      $("form-coach-login").hidden = false;
      errEl.textContent = formatUserErrorMessage(
        err,
        tr("errLoginFailed", "ログインに失敗しました。通信環境をご確認のうえ、解決しない場合はサポートページからお問い合わせください。")
      );
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      document.querySelectorAll(".team-select-btn").forEach((b) => {
        b.disabled = false;
      });
    }
  }

  async function handleCoachLogin(e) {
    e.preventDefault();
    await submitCoachLogin(null);
  }

  async function handleCoachResetRequest(e) {
    e.preventDefault();
    const errEl = $("reset-error");
    const okEl = $("reset-success");
    errEl.hidden = true;
    okEl.hidden = true;

    const email = $("reset-email").value.trim();
    if (!email) {
      errEl.textContent = tr("errEmailRequired", "メールアドレスを入力してください。");
      errEl.hidden = false;
      return;
    }

    const btn = $("btn-submit-reset");
    btn.disabled = true;
    try {
      const payload = state.slugOrId
        ? { slug_or_id: state.slugOrId, email }
        : { email };
      const res = await apiFetch("/web-auth/coach/request-reset", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error(data.error || "Unauthorized");
        }
        throw new Error(data.error || tr("errSendFailed", "送信に失敗しました。時間をおいて再度お試しください。"));
      }
      okEl.textContent = data.message || tr("resetSentMsg", "再設定メールを送信しました。");
      okEl.hidden = false;
    } catch (err) {
      errEl.textContent = formatUserErrorMessage(
        err,
        tr("errSendFailed", "送信に失敗しました。通信環境をご確認のうえ再度お試しください。")
      );
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  async function handleSetPassword(e) {
    e.preventDefault();
    const errEl = $("setup-error");
    errEl.hidden = true;

    const pw = $("setup-password").value;
    const pw2 = $("setup-password-confirm").value;
    if (pw.length < 8) {
      errEl.textContent = tr("errPwMinLen", "パスワードは8文字以上で設定してください。");
      errEl.hidden = false;
      return;
    }
    if (pw !== pw2) {
      errEl.textContent = tr("errPwMismatch", "確認用のパスワードが一致していません。");
      errEl.hidden = false;
      return;
    }

    const params = new URLSearchParams(location.search);
    const token = params.get("token");
    const btn = $("btn-submit-setup");
    btn.disabled = true;
    try {
      const res = await apiFetch("/web-auth/coach/set-password", {
        method: "POST",
        body: JSON.stringify({ token, password: pw })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error(data.error || tr("errInvalidSetupLink", "設定リンクが無効または期限切れです。チームの管理者に再招待を依頼するか、サポートページからお問い合わせください。"));
        }
        throw new Error(data.error || tr("errSetupFailed", "設定に失敗しました。時間をおいて再度お試しください。"));
      }
      saveFallbackTokenIfNeeded(data.web_token);
      // URLからtokenを消す（?lang= は維持）
      const cleanKey = (state.publicTeam && state.publicTeam.slug) || state.slugOrId;
      history.replaceState(null, "", buildTeamUrl(cleanKey));
      const ok = await tryLoadDashboard();
      if (!ok) {
        enterAuthView();
      } else {
        showToast(tr("setupSuccessToast", "パスワードを設定してログインしました"));
      }
    } catch (err) {
      errEl.textContent = formatUserErrorMessage(
        err,
        tr("errSetupFailed", "設定に失敗しました。通信環境をご確認のうえ、解決しない場合はサポートページからお問い合わせください。")
      );
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  async function handleLoadMoreWorkouts() {
    if (!state.dashboard || !state.slugOrId || state.isLoadingMoreWorkouts || !state.hasMoreWorkouts) return;
    const btn = $("btn-load-more-workouts");
    state.isLoadingMoreWorkouts = true;
    if (btn) btn.disabled = true;
    try {
      const offset = (state.dashboard.workouts || []).length;
      const res = await apiFetch(`/web/teams/${encodeURIComponent(state.slugOrId)}/workouts?limit=500&offset=${offset}`);
      if (!res.ok) throw new Error("Failed to load more");
      const data = await res.json();
      const more = Array.isArray(data.workouts) ? data.workouts : (Array.isArray(data) ? data : []);
      const existingIds = new Set((state.dashboard.workouts || []).map((w) => w.id));
      for (const w of more) {
        if (!existingIds.has(w.id)) {
          state.dashboard.workouts.push(w);
        }
      }
      state.hasMoreWorkouts = more.length >= 500;
      renderDashboard();
    } catch (err) {
      showToast(formatUserErrorMessage(err, tr("errGeneric", "追加データの読み込みに失敗しました。")));
    } finally {
      state.isLoadingMoreWorkouts = false;
      if (btn) btn.disabled = false;
    }
  }

  async function handleExportCsv() {
    if (!state.dashboard || !state.dashboard.team) return;
    if (!state.dashboard.team.has_csv_export) {
      showToast(tr("csvMaxOnly", "CSVエクスポートは MAX プラン限定機能です"));
      return;
    }

    const f = getFilterState();
    const mode = $("csv-export-mode") ? $("csv-export-mode").value : "raw";
    const qs = new URLSearchParams();
    qs.set("mode", mode);
    if (f.from) qs.set("from", f.from);
    if (f.to) qs.set("to", f.to);
    if (f.athleteId) qs.set("athlete_id", f.athleteId);
    if (mode === "leaderboard") {
      // リーダーボードタブの専用選択状態（種目・環境・並び順）を優先反映
      const lbMode = $("lb-mode-filter") ? $("lb-mode-filter").value : "";
      const lbSort = $("lb-sort-mode") ? $("lb-sort-mode").value : "raw";
      if (state.selectedLbPiece) qs.set("piece", state.selectedLbPiece);
      if (lbMode && lbMode !== "all") qs.set("type", lbMode);
      if (lbSort) qs.set("sort", lbSort);
    } else {
      if (f.type) qs.set("type", f.type);
      if (f.piece) qs.set("piece", f.piece);
    }
    if (f.tag) qs.set("tag", f.tag);
    if (f.reviewed && f.reviewed !== "all") qs.set("reviewed", f.reviewed);
    if (f.q) qs.set("q", f.q);

    try {
      const res = await apiFetch(`/web/teams/${encodeURIComponent(state.slugOrId)}/export.csv?${qs.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (res.status === 401 || res.status === 403) {
          throw new Error(err.error || "Unauthorized");
        }
        throw new Error(err.error || tr("csvDownloadFailed", "CSVのダウンロードに失敗しました"));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const suffix = mode === "raw" ? "workouts" : mode;
      a.download = `rowpilot-${state.slugOrId}-${suffix}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(tr("csvDownloadedToast", "CSVをダウンロードしました"));
    } catch (err) {
      showToast(
        formatUserErrorMessage(
          err,
          tr("csvDownloadFailed", "CSVのダウンロードに失敗しました。通信環境をご確認のうえ再度お試しください。")
        )
      );
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
