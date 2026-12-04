/**
 * teams-analytics.js
 * RowPilot Team Web 向けのスポーツ科学計算・ランキング・課題判定・SVG可視化モジュール
 */
(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const STANDARD_PIECES = ["500m", "1000m", "2000m", "5000m", "6000m", "20min", "30min", "60min"];
  const SYSTEM_TAGS = new Set([
    "PracticeMode",
    "ManagerMode",
    "Indoor",
    "distance",
    "time",
    "interval",
    "calories",
    "justRow"
  ]);
  const COMPARE_COLORS = ["#4dcbff", "#3de6a4", "#ffb347", "#f472b6"];

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function clearElement(el) {
    if (!el) return;
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function parseJsonObject(raw) {
    if (!raw) return null;
    if (typeof raw === "object" && !Array.isArray(raw)) return raw;
    if (typeof raw !== "string") return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function parseJsonArray(raw) {
    if (Array.isArray(raw)) return raw;
    if (!raw || typeof raw !== "string") return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function isErgType(type) {
    const t = String(type || "").trim().toLowerCase();
    return t === "erg" || t === "indoor";
  }

  function isOnWaterType(type) {
    const t = String(type || "").trim().toLowerCase();
    return t === "onwater" || t === "water" || t === "gps" || t === "outdoor";
  }

  function getSummary(w) {
    if (!w) return {};
    if (w._parsedSummary !== undefined) return w._parsedSummary;
    const obj = parseJsonObject(w.summary_json) || {};
    w._parsedSummary = obj;
    return obj;
  }

  function getAllTags(w) {
    const summary = getSummary(w);
    const raw = parseJsonArray(w.tags_json).length ? parseJsonArray(w.tags_json) : parseJsonArray(summary.tags);
    const seen = new Set();
    const out = [];
    for (const item of raw) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
    }
    return out;
  }

  function getVisibleTags(w) {
    return getAllTags(w).filter((t) => !SYSTEM_TAGS.has(t));
  }

  function getRpe(w) {
    const raw = w.rpe ?? getSummary(w).rpe;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
  }

  function getManagerSessionId(w) {
    const raw = w.manager_session_id || getSummary(w).managerSessionId || "";
    const trimmed = String(raw).trim();
    return trimmed || null;
  }

  function getLinkedCrewMemberIds(w) {
    const fromCol = parseJsonArray(w.crew_member_ids_json);
    const summary = getSummary(w);
    const crew = parseJsonObject(w.crew_info);
    const source = fromCol.length ? fromCol : (parseJsonArray(summary.crewMemberIds).length ? parseJsonArray(summary.crewMemberIds) : parseJsonArray(crew?.memberIds));
    const seen = new Set();
    const out = [];
    for (const id of source) {
      if (typeof id !== "string") continue;
      const trimmed = id.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
    }
    return out;
  }

  function getParticipatingAthleteIds(w) {
    const out = [];
    const seen = new Set();
    if (w.athlete_id && !seen.has(w.athlete_id)) {
      seen.add(w.athlete_id);
      out.push(w.athlete_id);
    }
    for (const cid of getLinkedCrewMemberIds(w)) {
      if (!seen.has(cid)) {
        seen.add(cid);
        out.push(cid);
      }
    }
    return out;
  }

  function athleteParticipates(w, athleteId) {
    if (!athleteId) return true;
    return w.athlete_id === athleteId || getLinkedCrewMemberIds(w).includes(athleteId);
  }

  function getEffectiveWeightKg(w, membersMap) {
    const candidates = [
      w.effective_weight_kg,
      w.weight_kg,
      getSummary(w).weightKg,
      membersMap && w.athlete_id ? membersMap.get(w.athlete_id)?.weight_kg : null
    ];
    for (const c of candidates) {
      const n = Number(c);
      if (Number.isFinite(n) && n >= 20 && n <= 250) {
        return n;
      }
    }
    return null;
  }

  function computeMetrics(w, membersMap) {
    const weightKg = getEffectiveWeightKg(w, membersMap);
    const splitSec = Number(w.split_500m_sec);
    const durSec = Number(w.duration_sec);
    const watt = Number(w.average_watt);
    const avgHr = Number(w.avg_heart_rate);
    const isErg = isErgType(w.type);

    let wf = null;
    let adjSplitSec = null;
    let adjDurationSec = null;
    let wPerKg = null;
    let wattPerBpm = null;

    if (weightKg !== null) {
      wf = Math.pow(weightKg / 122.47, 0.222);
      if (isErg) {
        if (Number.isFinite(splitSec) && splitSec > 0) adjSplitSec = splitSec * wf;
        if (Number.isFinite(durSec) && durSec > 0) adjDurationSec = durSec * wf;
      }
      if (Number.isFinite(watt) && watt > 0) wPerKg = watt / weightKg;
    }
    if (Number.isFinite(watt) && watt > 0 && Number.isFinite(avgHr) && avgHr > 20 && avgHr < 255) {
      wattPerBpm = watt / avgHr;
    }
    return { weightKg, wf, adjSplitSec, adjDurationSec, wPerKg, wattPerBpm };
  }

  function classifyStandardPiece(w) {
    if (!w) return null;
    const fmt = String(w.format || "").trim().toLowerCase();
    const tags = getAllTags(w).map((t) => t.toLowerCase());
    if (fmt === "interval" || tags.includes("interval")) return null;

    const dist = Number(w.distance_m);
    const dur = Number(w.duration_sec);
    const matchDist = () => {
      if (!Number.isFinite(dist) || dist <= 0) return null;
      if (Math.abs(dist - 500) <= 5) return "500m";
      if (Math.abs(dist - 1000) <= 10) return "1000m";
      if (Math.abs(dist - 2000) <= 10) return "2000m";
      if (Math.abs(dist - 5000) <= 15) return "5000m";
      if (Math.abs(dist - 6000) <= 20) return "6000m";
      return null;
    };
    const matchTime = () => {
      if (!Number.isFinite(dur) || dur <= 0) return null;
      if (Math.abs(dur - 1200) <= 10) return "20min";
      if (Math.abs(dur - 1800) <= 15) return "30min";
      if (Math.abs(dur - 3600) <= 30) return "60min";
      return null;
    };
    if (fmt === "time" && isErgType(workout.type)) return matchTime();
    if (fmt === "distance") return matchDist();
    return matchDist() || matchTime();
  }

  function computePersonalRecordIds(workouts) {
    const bestByKey = new Map();
    for (const w of workouts || []) {
      const piece = classifyStandardPiece(w);
      const split = Number(w.split_500m_sec);
      if (!piece || !Number.isFinite(split) || split <= 0 || !w.athlete_id) continue;
      const modeKey = isErgType(w.type) ? "erg" : "water";
      const key = `${w.athlete_id}::${piece}::${modeKey}`;
      const existing = bestByKey.get(key);
      if (!existing || split < Number(existing.split_500m_sec)) {
        bestByKey.set(key, w);
      }
    }
    return new Set(Array.from(bestByKey.values(), (w) => w.id));
  }

  function buildLeaderboard(piece, typeFilter, sortMode, workouts, membersMap) {
    const bestMap = new Map();
    for (const w of workouts || []) {
      if (classifyStandardPiece(w) !== piece) continue;
      if (typeFilter === "erg" && !isErgType(w.type)) continue;
      if (typeFilter === "onwater" && !isOnWaterType(w.type)) continue;
      const split = Number(w.split_500m_sec);
      if (!Number.isFinite(split) || split <= 0) continue;

      const m = computeMetrics(w, membersMap);
      let sortScore;
      let higherBetter = false;
      if (sortMode === "weight_adjusted" || sortMode === "adjusted") {
        if (m.adjSplitSec === null) continue;
        sortScore = m.adjSplitSec;
      } else if (sortMode === "wkg") {
        if (m.wPerKg === null) continue;
        sortScore = m.wPerKg;
        higherBetter = true;
      } else {
        sortScore = split;
      }

      const key = w.athlete_id || w.athlete_name || w.id;
      const prev = bestMap.get(key);
      const better = !prev || (higherBetter ? sortScore > prev.sortScore : sortScore < prev.sortScore);
      if (better) {
        bestMap.set(key, { w, sortScore, rawSplitSec: split, metrics: m });
      }
    }

    const sorted = Array.from(bestMap.values()).sort((a, b) =>
      sortMode === "wkg" ? b.sortScore - a.sortScore : a.sortScore - b.sortScore
    );

    return sorted.map((item, idx) => ({
      rank: idx + 1,
      piece,
      isErg: isErgType(item.w.type),
      athleteId: item.w.athlete_id,
      athleteName: item.w.athlete_name || (membersMap && membersMap.get(item.w.athlete_id)?.display_name) || "-",
      workout: item.w,
      rawSplitSec: item.rawSplitSec,
      weightKg: item.metrics.weightKg,
      adjSplitSec: item.metrics.adjSplitSec,
      adjDurationSec: item.metrics.adjDurationSec,
      wPerKg: item.metrics.wPerKg,
      wattPerBpm: item.metrics.wattPerBpm
    }));
  }

  function groupManagerSessions(workouts, membersMap) {
    const groups = new Map();
    for (const w of workouts || []) {
      const sid = getManagerSessionId(w);
      if (!sid) continue;
      if (!groups.has(sid)) groups.set(sid, []);
      groups.get(sid).push(w);
    }

    const out = [];
    for (const [sessionId, items] of groups.entries()) {
      const ranked = items.slice().sort((a, b) => {
        const sA = Number(a.split_500m_sec) > 0 ? Number(a.split_500m_sec) : 99999;
        const sB = Number(b.split_500m_sec) > 0 ? Number(b.split_500m_sec) : 99999;
        if (sA !== sB) return sA - sB;
        return (Number(b.distance_m) || 0) - (Number(a.distance_m) || 0);
      });
      const leader = ranked[0];
      const leaderSplit = Number(leader?.split_500m_sec) > 0 ? Number(leader.split_500m_sec) : null;
      const leaderDur = Number(leader?.duration_sec) > 0 ? Number(leader.duration_sec) : null;

      const entries = ranked.map((w, idx) => {
        const m = computeMetrics(w, membersMap);
        const s = Number(w.split_500m_sec);
        const d = Number(w.duration_sec);
        const deltaSplitSec = idx === 0
          ? 0
          : (leaderSplit !== null && Number.isFinite(s) && s > 0 ? s - leaderSplit : null);
        const deltaDurationSec = idx === 0
          ? 0
          : (leaderDur !== null && Number.isFinite(d) && d > 0 ? d - leaderDur : null);
        return {
          rank: idx + 1,
          workout: w,
          deltaSplitSec,
          deltaDurationSec,
          weightKg: m.weightKg,
          adjSplitSec: m.adjSplitSec,
          wPerKg: m.wPerKg,
          wattPerBpm: m.wattPerBpm
        };
      });

      const recordedOn = items.map((i) => i.recorded_on || "").sort()[0] || leader.recorded_on || "";
      out.push({
        sessionId,
        recordedOn,
        format: leader.format || "",
        entries
      });
    }

    return out.sort((a, b) => (b.recordedOn || "").localeCompare(a.recordedOn || ""));
  }

  function evaluateAssignment(assignment, members, workouts) {
    const activeMembers = (members || []).filter((m) => (m.role || "").toLowerCase() !== "pending");
    const eligibleWorkouts = (workouts || []).filter((w) => {
      if (assignment.workout_mode === "erg" && !isErgType(w.type)) return false;
      if (assignment.workout_mode === "onwater" && !isOnWaterType(w.type)) return false;
      const day = (w.recorded_on || "").slice(0, 10);
      if (!day) return false;
      if (assignment.start_date && day < assignment.start_date) return false;
      if (assignment.due_date && day > assignment.due_date) return false;
      return true;
    });

    const memberStatuses = activeMembers.map((member) => {
      const matched = eligibleWorkouts.filter((w) => {
        if (!athleteParticipates(w, member.id)) return false;
        if (assignment.target_kind === "standard_piece") {
          return classifyStandardPiece(w) === assignment.piece_key;
        }
        return true;
      });
      const dist = matched.reduce((acc, w) => acc + (Number(w.distance_m) || 0), 0);
      let best = null;
      for (const w of matched) {
        const sp = Number(w.split_500m_sec);
        if (!Number.isFinite(sp) || sp <= 0) continue;
        if (!best || sp < Number(best.split_500m_sec)) best = w;
      }

      let isCompleted = false;
      let progressRatio = 0;
      if (assignment.target_kind === "distance_total") {
        const target = Math.max(1, Number(assignment.target_value) || 1);
        isCompleted = dist >= target;
        progressRatio = Math.min(1, dist / target);
      } else if (assignment.target_kind === "workout_count") {
        const target = Math.max(1, Number(assignment.target_value) || 1);
        isCompleted = matched.length >= target;
        progressRatio = Math.min(1, matched.length / target);
      } else {
        isCompleted = matched.length > 0;
        progressRatio = isCompleted ? 1 : 0;
      }
      return {
        member,
        isCompleted,
        progressRatio,
        matchedCount: matched.length,
        accumulatedDistanceM: dist,
        bestWorkout: best
      };
    }).sort((a, b) => {
      if (a.isCompleted !== b.isCompleted) return a.isCompleted ? -1 : 1;
      return b.progressRatio - a.progressRatio;
    });

    const completedCount = memberStatuses.filter((s) => s.isCompleted).length;
    return {
      assignment,
      completedCount,
      totalCount: memberStatuses.length,
      memberStatuses
    };
  }

  // ── SVG Visualization Renderers ──

  function renderLineChartSvg(container, points, opts) {
    clearElement(container);
    if (!points || points.length === 0) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = opts.emptyText || "-";
      container.appendChild(p);
      return;
    }

    const W = opts.width || 620;
    const H = opts.height || 210;
    const padL = 52;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const cw = W - padL - padR;
    const ch = H - padT - padB;

    const ys = points.map((pt) => pt.y);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);
    if (minY === maxY) {
      minY -= 1;
      maxY += 1;
    } else {
      const margin = (maxY - minY) * 0.12;
      minY -= margin;
      maxY += margin;
    }

    const minX = points[0].x;
    const maxX = points[points.length - 1].x === minX ? minX + 1 : points[points.length - 1].x;

    const toPxX = (x) => padL + ((x - minX) / (maxX - minX)) * cw;
    const toPxY = (y) => {
      const ratio = (y - minY) / (maxY - minY);
      return opts.invertY ? (padT + ratio * ch) : (padT + (1 - ratio) * ch);
    };

    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}` });

    // Gridlines
    for (let i = 0; i <= 3; i++) {
      const frac = i / 3;
      const gy = padT + frac * ch;
      svg.appendChild(svgEl("line", {
        x1: padL, x2: W - padR, y1: gy, y2: gy,
        stroke: "rgba(255,255,255,0.08)"
      }));
      const val = opts.invertY
        ? minY + frac * (maxY - minY)
        : maxY - frac * (maxY - minY);
      const lbl = svgEl("text", {
        x: padL - 6, y: gy + 4,
        "text-anchor": "end", fill: "#8a90a8", "font-size": "10"
      });
      lbl.textContent = opts.formatY ? opts.formatY(val) : String(Math.round(val));
      svg.appendChild(lbl);
    }

    // X axis labels (start, mid, end)
    [0, Math.floor(points.length / 2), points.length - 1].forEach((idx, i, arr) => {
      if (i > 0 && idx === arr[i - 1]) return;
      const pt = points[idx];
      const lbl = svgEl("text", {
        x: toPxX(pt.x), y: H - 7,
        "text-anchor": idx === 0 ? "start" : (idx === points.length - 1 ? "end" : "middle"),
        fill: "#8a90a8", "font-size": "10"
      });
      lbl.textContent = pt.xLabel || String(pt.x);
      svg.appendChild(lbl);
    });

    // Area + Polyline
    const coords = points.map((pt) => `${toPxX(pt.x).toFixed(1)},${toPxY(pt.y).toFixed(1)}`);
    if (points.length >= 2) {
      const firstX = toPxX(points[0].x).toFixed(1);
      const lastX = toPxX(points[points.length - 1].x).toFixed(1);
      const baseY = (padT + ch).toFixed(1);
      svg.appendChild(svgEl("path", {
        d: `M ${firstX},${baseY} L ${coords.join(" L ")} L ${lastX},${baseY} Z`,
        fill: opts.color || "#4dcbff",
        "fill-opacity": "0.14"
      }));
      svg.appendChild(svgEl("polyline", {
        points: coords.join(" "),
        fill: "none",
        stroke: opts.color || "#4dcbff",
        "stroke-width": "2.2",
        "stroke-linecap": "round",
        "stroke-linejoin": "round"
      }));
    }

    for (const pt of points) {
      const c = svgEl("circle", {
        cx: toPxX(pt.x).toFixed(1),
        cy: toPxY(pt.y).toFixed(1),
        r: points.length > 35 ? "2.6" : "3.8",
        fill: opts.color || "#4dcbff",
        stroke: "#10111d",
        "stroke-width": "1.2"
      });
      if (pt.tooltip) {
        const title = svgEl("title");
        title.textContent = pt.tooltip;
        c.appendChild(title);
      }
      svg.appendChild(c);
    }

    container.appendChild(svg);
  }

  function normalizeSeriesMetricKey(metricKey) {
    if (metricKey === "split_sec") return "pace";
    if (metricKey === "heart_rate") return "hr";
    return metricKey || "pace";
  }

  function renderWorkoutSeriesChart(container, seriesPoints, metricKey, formatters, emptyText) {
    const normKey = normalizeSeriesMetricKey(metricKey);
    const colorMap = {
      pace: "#4dcbff",
      spm: "#3de6a4",
      watt: "#ffb347",
      hr: "#f472b6"
    };
    const pts = [];
    for (const pt of seriesPoints || []) {
      let yVal = null;
      let yText = "";
      if (normKey === "pace" && Number(pt.p) > 40 && Number(pt.p) < 480) {
        yVal = Number(pt.p);
        yText = formatters.formatSplit(yVal);
      } else if (normKey === "spm" && Number(pt.s) > 0) {
        yVal = Number(pt.s);
        yText = `${Math.round(yVal)} spm`;
      } else if (normKey === "watt" && Number(pt.w) > 0) {
        yVal = Number(pt.w);
        yText = `${Math.round(yVal)} W`;
      } else if (normKey === "hr" && Number(pt.hr) > 20) {
        yVal = Number(pt.hr);
        yText = `${Math.round(yVal)} bpm`;
      }
      if (yVal === null) continue;
      const tVal = Number(pt.t) || 0;
      const tLabel = formatters.formatDuration(tVal);
      pts.push({
        x: tVal,
        y: yVal,
        xLabel: tLabel,
        tooltip: `${tLabel} : ${yText}`
      });
    }

    renderLineChartSvg(container, pts, {
      color: colorMap[normKey] || "#4dcbff",
      invertY: normKey === "pace",
      formatY: (val) => normKey === "pace" ? formatters.formatSplit(val) : String(Math.round(val)),
      emptyText
    });
  }

  function renderRouteSvg(container, routePoints, labels) {
    clearElement(container);
    if (!routePoints || routePoints.length < 2) return false;

    const lats = routePoints.map((p) => Number(p.lat));
    const lons = routePoints.map((p) => Number(p.lon));
    const midLatRad = ((Math.min(...lats) + Math.max(...lats)) / 2) * (Math.PI / 180);
    const cosLat = Math.max(0.2, Math.cos(midLatRad));

    const xs = lons.map((lon) => lon * cosLat);
    const ys = lats;
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const spanX = Math.max(1e-6, maxX - minX);
    const spanY = Math.max(1e-6, maxY - minY);

    const W = 540;
    const H = 220;
    const pad = 26;
    const usableW = W - pad * 2;
    const usableH = H - pad * 2;
    const scale = Math.min(usableW / spanX, usableH / spanY);
    const drawW = spanX * scale;
    const drawH = spanY * scale;
    const offsetX = (W - drawW) / 2;
    const offsetY = (H - drawH) / 2;

    const mapPt = (i) => ({
      x: offsetX + (xs[i] - minX) * scale,
      y: offsetY + (maxY - ys[i]) * scale
    });

    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}` });
    svg.appendChild(svgEl("rect", {
      x: 0, y: 0, width: W, height: H, rx: 12,
      fill: "rgba(9, 14, 26, 0.75)"
    }));

    // Subtle grid
    for (let g = 1; g <= 3; g++) {
      svg.appendChild(svgEl("line", {
        x1: 0, x2: W, y1: (H / 4) * g, y2: (H / 4) * g,
        stroke: "rgba(255,255,255,0.04)"
      }));
      svg.appendChild(svgEl("line", {
        x1: (W / 4) * g, x2: (W / 4) * g, y1: 0, y2: H,
        stroke: "rgba(255,255,255,0.04)"
      }));
    }

    let currentSegment = [];
    const flushSolid = () => {
      if (currentSegment.length >= 2) {
        svg.appendChild(svgEl("polyline", {
          points: currentSegment.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "),
          fill: "none",
          stroke: "#4dcbff",
          "stroke-width": "3",
          "stroke-linecap": "round",
          "stroke-linejoin": "round"
        }));
      }
    };

    for (let i = 0; i < routePoints.length; i++) {
      const pt = mapPt(i);
      if (routePoints[i].gap && i > 0) {
        flushSolid();
        const prev = mapPt(i - 1);
        svg.appendChild(svgEl("line", {
          x1: prev.x.toFixed(1), y1: prev.y.toFixed(1),
          x2: pt.x.toFixed(1), y2: pt.y.toFixed(1),
          stroke: "#8a90a8",
          "stroke-width": "2.2",
          "stroke-dasharray": "5 5"
        }));
        currentSegment = [pt];
      } else {
        currentSegment.push(pt);
      }
    }
    flushSolid();

    const startPt = mapPt(0);
    const endPt = mapPt(routePoints.length - 1);

    svg.appendChild(svgEl("circle", {
      cx: startPt.x.toFixed(1), cy: startPt.y.toFixed(1), r: 5.5,
      fill: "#3de6a4", stroke: "#09090f", "stroke-width": "1.8"
    }));
    const startLbl = svgEl("text", {
      x: startPt.x + 8, y: startPt.y + 4,
      fill: "#3de6a4", "font-size": "10.5", "font-weight": "700"
    });
    startLbl.textContent = labels?.start || "Start";
    svg.appendChild(startLbl);

    svg.appendChild(svgEl("circle", {
      cx: endPt.x.toFixed(1), cy: endPt.y.toFixed(1), r: 5.5,
      fill: "#ff6b6b", stroke: "#09090f", "stroke-width": "1.8"
    }));
    const goalLbl = svgEl("text", {
      x: endPt.x + 8, y: endPt.y - 6,
      fill: "#ff8585", "font-size": "10.5", "font-weight": "700"
    });
    goalLbl.textContent = labels?.goal || "Goal";
    svg.appendChild(goalLbl);

    container.appendChild(svg);
    return true;
  }

  function renderOverlayComparisonChart(container, seriesList, formatters, emptyText, options = {}) {
    clearElement(container);
    if (options.legendContainer) {
      clearElement(options.legendContainer);
    }
    if (!seriesList || seriesList.length === 0) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = emptyText || "-";
      container.appendChild(p);
      return;
    }

    const allPoints = seriesList.flatMap((s) => s.points);
    if (allPoints.length === 0) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = emptyText || "-";
      container.appendChild(p);
      return;
    }

    const normMetric = normalizeSeriesMetricKey(options.metricKey || "pace");
    const isPace = normMetric === "pace";
    const invertY = isPace;
    const xAxisMode = options.xAxisMode || "index";

    const formatMetricVal = (val) => {
      if (isPace) return formatters.formatSplit(val);
      if (normMetric === "watt") return `${Math.round(val)} W`;
      if (normMetric === "spm") return `${Math.round(val)} spm`;
      if (normMetric === "hr") return `${Math.round(val)} bpm`;
      return String(Math.round(val));
    };

    const W = 620;
    const H = 240;
    const padL = 54;
    const padR = 16;
    const padT = 18;
    const padB = 30;
    const cw = W - padL - padR;
    const ch = H - padT - padB;

    const xs = allPoints.map((pt) => pt.x);
    const ys = allPoints.map((pt) => pt.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs) === minX ? minX + 1 : Math.max(...xs);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);
    if (minY === maxY) {
      minY -= isPace ? 2 : 5;
      maxY += isPace ? 2 : 5;
    } else {
      const m = (maxY - minY) * 0.12;
      minY -= m;
      maxY += m;
    }

    const toPxX = (x) => padL + ((x - minX) / (maxX - minX)) * cw;
    const toPxY = (y) => {
      const ratio = (y - minY) / (maxY - minY);
      return invertY ? (padT + ratio * ch) : (padT + (1 - ratio) * ch);
    };

    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}` });
    for (let i = 0; i <= 3; i++) {
      const frac = i / 3;
      const gy = padT + frac * ch;
      svg.appendChild(svgEl("line", {
        x1: padL, x2: W - padR, y1: gy, y2: gy,
        stroke: "rgba(255,255,255,0.08)"
      }));
      const val = invertY
        ? minY + frac * (maxY - minY)
        : maxY - frac * (maxY - minY);
      const lbl = svgEl("text", {
        x: padL - 6, y: gy + 4,
        "text-anchor": "end", fill: "#8a90a8", "font-size": "10"
      });
      lbl.textContent = isPace ? formatters.formatSplit(val) : String(Math.round(val));
      svg.appendChild(lbl);
    }

    if (xAxisMode === "percent") {
      [0, 25, 50, 75, 100].forEach((pct) => {
        const tx = toPxX(pct);
        const lbl = svgEl("text", {
          x: tx, y: H - 8,
          "text-anchor": pct === 0 ? "start" : (pct === 100 ? "end" : "middle"),
          fill: "#8a90a8", "font-size": "10"
        });
        lbl.textContent = `${pct}%`;
        svg.appendChild(lbl);
      });
    } else {
      const stepX = Math.max(1, Math.ceil((maxX - minX) / 8));
      for (let x = Math.ceil(minX); x <= Math.floor(maxX); x += stepX) {
        const tx = toPxX(x);
        const lbl = svgEl("text", {
          x: tx, y: H - 8,
          "text-anchor": "middle", fill: "#8a90a8", "font-size": "10"
        });
        lbl.textContent = `#${x}`;
        svg.appendChild(lbl);
      }
    }

    seriesList.forEach((serie, idx) => {
      const color = serie.color || COMPARE_COLORS[idx % COMPARE_COLORS.length];
      const coords = serie.points.map((p) => `${toPxX(p.x).toFixed(1)},${toPxY(p.y).toFixed(1)}`);
      if (coords.length >= 2) {
        svg.appendChild(svgEl("polyline", {
          points: coords.join(" "),
          fill: "none",
          stroke: color,
          "stroke-width": "2.4",
          "stroke-linecap": "round",
          "stroke-linejoin": "round"
        }));
      }
      serie.points.forEach((p) => {
        const dot = svgEl("circle", {
          cx: toPxX(p.x).toFixed(1),
          cy: toPxY(p.y).toFixed(1),
          r: serie.points.length > 35 ? "2.6" : "3.8",
          fill: color,
          stroke: "#10111d",
          "stroke-width": "1.2"
        });
        const title = svgEl("title");
        const xTxt = p.label || (xAxisMode === "percent" ? `${Math.round(p.x)}%` : `#${p.x}`);
        title.textContent = `${serie.name} ${xTxt}: ${formatMetricVal(p.y)}`;
        dot.appendChild(title);
        svg.appendChild(dot);
      });
    });

    container.appendChild(svg);

    const targetLegend = options.legendContainer || container;
    const legend = options.legendContainer ? options.legendContainer : document.createElement("div");
    if (!options.legendContainer) {
      legend.className = "overlay-legend";
    }
    seriesList.forEach((serie, idx) => {
      const color = serie.color || COMPARE_COLORS[idx % COMPARE_COLORS.length];
      const item = document.createElement("span");
      item.className = "overlay-legend-item";
      const swatch = document.createElement("span");
      swatch.className = "pill-dot";
      swatch.style.backgroundColor = color;
      swatch.style.width = "10px";
      swatch.style.height = "10px";
      swatch.style.borderRadius = "50%";
      swatch.style.display = "inline-block";
      item.appendChild(swatch);
      const summaryVal = isPace
        ? formatters.formatSplit(serie.workout?.split_500m_sec)
        : (normMetric === "watt" && serie.workout?.average_watt ? `${Math.round(serie.workout.average_watt)} W`
          : (normMetric === "spm" && serie.workout?.stroke_rate ? `${Math.round(serie.workout.stroke_rate)} spm`
            : (normMetric === "hr" && serie.workout?.avg_heart_rate ? `${Math.round(serie.workout.avg_heart_rate)} bpm`
              : formatters.formatSplit(serie.workout?.split_500m_sec))));
      item.appendChild(document.createTextNode(`${serie.name} ${summaryVal}`));
      legend.appendChild(item);
    });
    if (!options.legendContainer) {
      targetLegend.appendChild(legend);
    }
  }

  window.TeamsAnalytics = {
    STANDARD_PIECES,
    COMPARE_COLORS,
    parseJsonObject,
    parseJsonArray,
    isErgType,
    isOnWaterType,
    getSummary,
    getAllTags,
    getVisibleTags,
    getRpe,
    getManagerSessionId,
    getLinkedCrewMemberIds,
    getParticipatingAthleteIds,
    athleteParticipates,
    getEffectiveWeightKg,
    computeMetrics,
    classifyStandardPiece,
    computePersonalRecordIds,
    buildLeaderboard,
    groupManagerSessions,
    evaluateAssignment,
    renderLineChartSvg,
    renderWorkoutSeriesChart,
    renderRouteSvg,
    renderOverlayComparisonChart
  };
})();
