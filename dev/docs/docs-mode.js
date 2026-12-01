(function () {
  "use strict";

  function normalizeInlineText(str) {
    return str.replace(/\s+/g, " ");
  }

  function inlineToMarkdown(node) {
    if (!node) return "";
    if (node.nodeType === Node.TEXT_NODE) {
      return normalizeInlineText(node.textContent);
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";

    const tag = node.tagName.toLowerCase();
    if (tag === "br") return "  \n";

    const childrenMd = () =>
      Array.from(node.childNodes).map(inlineToMarkdown).join("");

    switch (tag) {
      case "strong":
      case "b": {
        const inner = childrenMd().trim();
        return inner ? `**${inner}**` : "";
      }
      case "em":
      case "i": {
        const inner = childrenMd().trim();
        return inner ? `*${inner}*` : "";
      }
      case "code": {
        const raw = node.textContent;
        if (raw.includes("`")) return "`` " + raw + " ``";
        return "`" + raw + "`";
      }
      case "a": {
        const text = childrenMd().trim();
        const href = node.getAttribute("href") || "";
        return href ? `[${text || href}](${href})` : text;
      }
      case "svg":
      case "script":
      case "style":
        return "";
      default:
        return childrenMd();
    }
  }

  function listToMarkdown(listEl, indent) {
    const isOrdered = listEl.tagName.toLowerCase() === "ol";
    const lines = [];
    let index = 1;

    Array.from(listEl.children).forEach((li) => {
      if (li.tagName.toLowerCase() !== "li") return;
      const prefix = isOrdered ? `${index++}. ` : "- ";
      const textParts = [];
      const nestedBlocks = [];

      Array.from(li.childNodes).forEach((child) => {
        if (
          child.nodeType === Node.ELEMENT_NODE &&
          (child.tagName.toLowerCase() === "ul" ||
            child.tagName.toLowerCase() === "ol")
        ) {
          nestedBlocks.push(listToMarkdown(child, indent + "  "));
        } else {
          textParts.push(inlineToMarkdown(child));
        }
      });

      const line = textParts.join("").trim();
      lines.push(`${indent}${prefix}${line}`);
      nestedBlocks.forEach((b) => {
        if (b) lines.push(b);
      });
    });

    return lines.join("\n");
  }

  function tableToMarkdown(tableEl) {
    const rows = Array.from(tableEl.querySelectorAll("tr"));
    if (rows.length === 0) return "";

    const matrix = rows.map((tr) =>
      Array.from(tr.children).map((cell) =>
        inlineToMarkdown(cell).trim().replace(/\|/g, "\\|").replace(/\n+/g, " ")
      )
    );

    const colCount = Math.max(...matrix.map((r) => r.length));
    const padRow = (r) => {
      const copy = r.slice();
      while (copy.length < colCount) copy.push("");
      return "| " + copy.join(" | ") + " |";
    };

    const lines = [];
    lines.push(padRow(matrix[0]));
    lines.push("| " + Array(colCount).fill("---").join(" | ") + " |");
    for (let i = 1; i < matrix.length; i++) {
      lines.push(padRow(matrix[i]));
    }
    return lines.join("\n");
  }

  function preToMarkdown(preEl) {
    const codeEl = preEl.querySelector("code");
    let lang = "";
    if (codeEl) {
      const m = (codeEl.className || "").match(/language-([a-z0-9_-]+)/i);
      if (m) lang = m[1];
    }
    const text = (codeEl ? codeEl.textContent : preEl.textContent).replace(
      /^\n+|\n+$/g,
      ""
    );
    const fence = text.includes("```") ? "````" : "```";
    return `${fence}${lang}\n${text}\n${fence}`;
  }

  function blockToMarkdown(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return "";
    const tag = el.tagName.toLowerCase();
    const cls = el.classList;

    if (
      cls.contains("page-nav") ||
      cls.contains("toc-box") ||
      cls.contains("callout-icon")
    ) {
      return "";
    }

    if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4" || tag === "h5" || tag === "h6") {
      const level = Number(tag.slice(1));
      const text = inlineToMarkdown(el).trim();
      return text ? `${"#".repeat(level)} ${text}` : "";
    }

    if (tag === "p") {
      return inlineToMarkdown(el).trim();
    }

    if (tag === "hr") {
      return "---";
    }

    if (tag === "ul" || tag === "ol") {
      return listToMarkdown(el, "");
    }

    if (tag === "pre") {
      return preToMarkdown(el);
    }

    if (tag === "table") {
      return tableToMarkdown(el);
    }

    if (cls.contains("table-wrap")) {
      const tbl = el.querySelector("table");
      return tbl ? tableToMarkdown(tbl) : "";
    }

    if (cls.contains("mermaid-wrap")) {
      const pre = el.querySelector("pre");
      return pre ? preToMarkdown(pre) : "";
    }

    if (cls.contains("callout")) {
      const body = el.querySelector(".callout-body") || el;
      const text = inlineToMarkdown(body).trim();
      if (!text) return "";
      return text
        .split("\n")
        .map((line) => `> ${line.trim()}`)
        .join("\n");
    }

    if (cls.contains("doc-meta-footer")) {
      const text = inlineToMarkdown(el)
        .replace(/ {2}\n/g, "\n")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .join("\n");
      return text ? `---\n\n${text}` : "";
    }

    // Fallback: recurse on children
    const parts = Array.from(el.children).map(blockToMarkdown).filter(Boolean);
    return parts.join("\n\n");
  }

  function buildDocumentMarkdown() {
    const sections = [];

    const titleEl = document.querySelector(".doc-header .doc-title");
    if (titleEl) {
      sections.push(`# ${titleEl.textContent.trim()}`);
    }

    const metaItems = Array.from(
      document.querySelectorAll(".doc-header .doc-meta-item")
    )
      .map((el) => el.textContent.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (metaItems.length > 0) {
      sections.push(metaItems.map((m) => `- ${m}`).join("\n"));
    }

    const overviewEl = document.querySelector(".doc-header .doc-overview");
    if (overviewEl) {
      const ov = inlineToMarkdown(overviewEl).trim();
      if (ov) sections.push(ov);
    }

    const bodyEl = document.querySelector(".doc-body");
    if (bodyEl) {
      sections.push("---");
      Array.from(bodyEl.children).forEach((child) => {
        const md = blockToMarkdown(child);
        if (md) sections.push(md);
      });
    }

    return sections.join("\n\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }

  function getDownloadFilename() {
    const segs = window.location.pathname.split("/").filter(Boolean);
    const last = segs[segs.length - 1] || "document";
    return last.replace(/\.html?$/i, "") + ".md";
  }

  function syncReturnLinks() {
    try {
      const savedIndex = sessionStorage.getItem("rowpilot_docs_index_path");
      if (savedIndex && /^\/([a-z]{2}\/)?dev\/docs\/$/.test(savedIndex)) {
        document
          .querySelectorAll('a[href="/dev/docs/"]')
          .forEach((a) => a.setAttribute("href", savedIndex));
        const devPath = savedIndex.replace(/docs\/$/, "");
        document
          .querySelectorAll('a[href="/dev/"]')
          .forEach((a) => a.setAttribute("href", devPath));
      }
    } catch (_) {
      // ignore
    }
  }

  function init() {
    syncReturnLinks();

    const header = document.querySelector(".top-header");
    const contentArea = document.querySelector(".content-area");
    if (!header || !contentArea) return;

    // Ensure Human / AI toggle exists in header
    let switcher = document.getElementById("doc-mode-switch");
    if (!switcher) {
      switcher = document.createElement("div");
      switcher.id = "doc-mode-switch";
      switcher.className = "mode-switch";
      switcher.setAttribute("role", "group");
      switcher.setAttribute("aria-label", "View mode");
      switcher.innerHTML =
        '<button type="button" class="mode-btn active" data-mode="human" aria-pressed="true">Human</button>' +
        '<button type="button" class="mode-btn" data-mode="ai" aria-pressed="false">AI</button>';

      const githubLink = header.querySelector(".header-github-link");
      if (githubLink) {
        header.insertBefore(switcher, githubLink);
      } else {
        header.appendChild(switcher);
      }
    }

    // Build Markdown view container
    const markdownText = buildDocumentMarkdown();

    const aiView = document.createElement("div");
    aiView.id = "ai-markdown-view";
    aiView.className = "ai-markdown-view";
    aiView.innerHTML =
      '<div class="ai-md-toolbar">' +
      '  <div class="ai-md-info">' +
      '    <span class="ai-md-badge">MARKDOWN</span>' +
      '    <span class="ai-md-filename"></span>' +
      '  </div>' +
      '  <div class="ai-md-actions">' +
      '    <button type="button" class="ai-md-btn" id="btn-copy-md">Copy Markdown</button>' +
      '    <button type="button" class="ai-md-btn" id="btn-download-md">Download .md</button>' +
      '  </div>' +
      '</div>' +
      '<pre class="ai-md-pre"><code class="ai-md-code"></code></pre>';

    aiView.querySelector(".ai-md-filename").textContent = getDownloadFilename();
    aiView.querySelector(".ai-md-code").textContent = markdownText;
    contentArea.appendChild(aiView);

    const btnCopy = aiView.querySelector("#btn-copy-md");
    btnCopy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(markdownText);
      } catch (_) {
        const ta = document.createElement("textarea");
        ta.value = markdownText;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      const orig = btnCopy.textContent;
      btnCopy.textContent = "Copied";
      setTimeout(() => {
        btnCopy.textContent = orig;
      }, 1500);
    });

    const btnDownload = aiView.querySelector("#btn-download-md");
    btnDownload.addEventListener("click", () => {
      const blob = new Blob([markdownText], {
        type: "text/markdown;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = getDownloadFilename();
      a.click();
      URL.revokeObjectURL(url);
    });

    const modeButtons = switcher.querySelectorAll(".mode-btn");
    function setMode(mode) {
      const isAi = mode === "ai";
      document.body.classList.toggle("ai-mode", isAi);
      modeButtons.forEach((btn) => {
        const active = btn.dataset.mode === mode;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      });
      try {
        const url = new URL(window.location.href);
        if (isAi) {
          url.searchParams.set("mode", "ai");
        } else {
          url.searchParams.delete("mode");
        }
        window.history.replaceState({}, "", url.toString());
      } catch (_) {
        // ignore
      }
    }

    modeButtons.forEach((btn) => {
      btn.addEventListener("click", () => setMode(btn.dataset.mode));
    });

    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "ai") {
      setMode("ai");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
