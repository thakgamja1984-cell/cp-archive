/* 배포본: publish.py 가 cp-archive/app.js 를 감싸 생성했습니다.
   lock.js 가 암호를 풀어 window.CP_ARCHIVE 를 채운 뒤 window.__cpStartApp() 을 호출합니다. */
/* =============================================================================
   소아 뇌성마비 아카이브 — app.js
   data/archive.js 의 window.CP_ARCHIVE 만 읽어 목록·필터·검색·상세를 그립니다.
   새 항목은 데이터 파일에 추가하면 자동 반영됩니다.
   ========================================================================== */
window.__cpStartApp = function () {
  "use strict";

  var DATA = window.CP_ARCHIVE || { categories: [], items: [], site: {} };
  var CATS = DATA.categories;
  var ITEMS = DATA.items.slice();
  var CAT_MAP = {};
  CATS.forEach(function (c) { CAT_MAP[c.id] = c; });

  /* 카테고리를 고르기 전에는 카드를 그리지 않고 조용한 첫 화면만 보여 줍니다.
     category 가 null 이면 "아직 아무것도 고르지 않은" 상태입니다. */
  var state = { query: "", category: null };
  var lastFocus = null;

  /* ------------------------------------------------------------ 유틸 */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[\s\u00a0\-–—_·.,()[\]{}'"’“”\/]/g, "");
  }

  function itemText(it) {
    var parts = [it.title, it.titleEn, it.summary, (it.tags || []).join(" "), (it.keywords || []).join(" ")];
    (it.stats || []).forEach(function (s) { parts.push(s.label + " " + s.value); });
    (it.glance || []).forEach(function (g) { parts.push(g.label + " " + g.text); });
    (it.sections || []).forEach(function (sec) {
      parts.push(sec.heading || "");
      (sec.paragraphs || []).forEach(function (p) { parts.push(p); });
      (sec.list || []).forEach(function (p) { parts.push(p); });
      if (sec.table) {
        parts.push((sec.table.head || []).join(" "));
        (sec.table.rows || []).forEach(function (r) { parts.push(r.join(" ")); });
      }
    });
    if (it.source) parts.push(it.source.journal || "", it.source.authors || "");
    return norm(parts.join(" "));
  }

  // 검색용 텍스트는 처음 한 번만 계산
  ITEMS.forEach(function (it) { it._search = itemText(it); });

  function sortedItems() {
    var order = {};
    CATS.forEach(function (c, i) { order[c.id] = i + 1; });
    order.paper = 0; // 같은 날짜에서는 논문을 먼저 보여 줍니다
    return ITEMS.slice().sort(function (a, b) {
      var da = a.date || "", db = b.date || "";
      if (da !== db) return db.localeCompare(da);
      var oa = order[a.category] == null ? 99 : order[a.category];
      var ob = order[b.category] == null ? 99 : order[b.category];
      if (oa !== ob) return oa - ob;
      return 0;
    });
  }

  function countBy(catId) {
    if (catId === "all") return ITEMS.length;
    return ITEMS.filter(function (i) { return i.category === catId; }).length;
  }

  function fmtDate(iso) {
    if (!iso) return "";
    var p = iso.split("-");
    if (p.length !== 3) return iso;
    return p[0] + "." + p[1] + "." + p[2];
  }

  function catName(id) {
    return (CAT_MAP[id] && CAT_MAP[id].name) || id;
  }

  /* ------------------------------------------------------------ 헤더/히어로 */
  var navEl = document.getElementById("siteNav");
  var filterEl = document.getElementById("filterRow");
  var statusEl = document.getElementById("statusLine");
  var gridEl = document.getElementById("cardGrid");
  var emptyEl = document.getElementById("emptyState");
  var landingEl = document.getElementById("landingHint");
  var searchEl = document.getElementById("searchInput");
  var clearEl = document.getElementById("searchClear");

  function renderChrome() {
    var navHtml = "";
    var filterHtml = "";
    navHtml += '<button class="site-nav__link" type="button" data-cat="all">전체<span class="site-nav__count">' + ITEMS.length + "</span></button>";
    filterHtml += '<button class="chip" type="button" data-cat="all" aria-pressed="false">전체<span class="chip__n">' + ITEMS.length + "</span></button>";
    CATS.forEach(function (c) {
      var n = countBy(c.id);
      navHtml += '<button class="site-nav__link" type="button" data-cat="' + c.id + '">' +
        esc(c.name) + '<span class="site-nav__count">' + n + "</span></button>";
      filterHtml += '<button class="chip" type="button" data-cat="' + c.id + '" aria-pressed="false">' +
        esc(c.name) + '<span class="chip__n">' + n + "</span></button>";
    });
    navEl.innerHTML = navHtml;
    filterEl.innerHTML = filterHtml;

    var papers = countBy("paper");

    var fu = document.getElementById("footerUpdated");
    if (fu) {
      fu.textContent = DATA.site.updated || "";
      fu.setAttribute("datetime", DATA.site.updated || "");
    }

    var fc = document.getElementById("footCount");
    if (fc) fc.textContent = "치료 정리 " + (ITEMS.length - papers) + " · 논문 " + papers;
  }

  /* ------------------------------------------------------------ 카드 */
  function cardHTML(it, idx) {
    var cat = CAT_MAP[it.category] || { name: it.category };
    var statsHtml = "";
    if (it.stats && it.stats.length) {
      statsHtml = '<ul class="stats">' + it.stats.map(function (s) {
        return '<li class="stats__item"><span class="stats__label">' + esc(s.label) +
          '</span><span class="stats__value">' + esc(s.value) + "</span></li>";
      }).join("") + "</ul>";
    }

    var tags = (it.tags || []).slice(0, 5);
    var tagsHtml = tags.length
      ? '<ul class="card__tags">' + tags.map(function (t, i) {
          return '<li' + (i === 0 ? ' class="is-cat"' : "") + ">" + esc(t) + "</li>";
        }).join("") + "</ul>"
      : "";

    var pdfBtn = it.pdf
      ? '<a class="btn btn--ghost btn--pdf" href="' + esc(it.pdf) + '" target="_blank" rel="noopener" data-pdf="1">' +
          pdfIcon() + "PDF 보기</a>"
      : "";

    var source = "";
    if (it.source && it.source.journal) {
      source = '<span class="card__source">' + esc(it.source.journal) +
        (it.source.pmid ? " · PMID " + esc(it.source.pmid) : "") + "</span>";
    }

    return '<li class="card' + (it.category === "paper" ? " card--paper" : "") + '" data-cat="' + esc(it.category) + '" data-id="' + esc(it.id) + '">' +
      '<div class="card__top">' +
        '<span class="card__cat">' + esc(cat.name) + "</span>" + source +
        '<span class="card__date">' + fmtDate(it.date) + "</span>" +
      "</div>" +
      '<h3 class="card__title"><button class="card__open" type="button" data-open="' + esc(it.id) + '">' + esc(it.title) + "</button></h3>" +
      (it.titleEn ? '<p class="card__title-en">' + esc(it.titleEn) + "</p>" : "") +
      '<p class="card__verdict">' + esc(it.summary) + "</p>" +
      statsHtml + tagsHtml +
      '<div class="card__actions">' +
        '<button class="btn btn--primary" type="button" data-open="' + esc(it.id) + '">자세히 보기</button>' +
        pdfBtn +
      "</div>" +
    "</li>";
  }

  function pdfIcon() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">' +
      '<path d="M14 3v5h5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M19 8.5V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h8.5L19 8.5Z" stroke-linejoin="round"/>' +
      "</svg>";
  }

  function visibleItems() {
    var q = norm(state.query);
    return sortedItems().filter(function (it) {
      if (state.category !== null && state.category !== "all" && it.category !== state.category) return false;
      if (q && it._search.indexOf(q) === -1) return false;
      return true;
    });
  }

  /* 아직 카테고리도 고르지 않고 검색어도 없는 첫 화면 */
  function isLanding() {
    return state.category === null && !state.query;
  }

  function render() {
    var landing = isLanding();
    var list = landing ? [] : visibleItems();
    gridEl.innerHTML = list.map(cardHTML).join("");
    emptyEl.hidden = landing || list.length !== 0;
    if (landingEl) landingEl.hidden = !landing;

    if (landing) {
      statusEl.innerHTML = "";
    } else {
      var parts = [];
      if (state.query) parts.push('"' + state.query + '" 검색');
      if (state.category !== null && state.category !== "all") parts.push(catName(state.category));
      statusEl.innerHTML = parts.length
        ? parts.join(" · ") + " — <b>" + list.length + "</b>개 항목"
        : "전체 <b>" + list.length + "</b>개 항목" + (DATA.site.updated ? " · 최근 업데이트 " + fmtDate(DATA.site.updated) : "");
    }

    // 네비/필터 활성 표시
    [navEl, filterEl].forEach(function (row) {
      Array.prototype.forEach.call(row.querySelectorAll("[data-cat]"), function (btn) {
        var on = btn.getAttribute("data-cat") === state.category;
        if (btn.classList.contains("chip")) btn.setAttribute("aria-pressed", on ? "true" : "false");
        else if (on) btn.setAttribute("aria-current", "true");
        else btn.removeAttribute("aria-current");
      });
    });
  }

  /* ------------------------------------------------------------ 모달 */
  var modal = document.getElementById("modal");
  var modalPanel = document.getElementById("modalPanel");
  var modalContent = document.getElementById("modalContent");
  var modalClose = document.getElementById("modalClose");
  var ACCENTS = { pt: "#ac4163", ot: "#ab4c31", st: "#7a529e", si: "#436f68", paper: "#ac4163" };

  function sectionHTML(sec) {
    var html = '<section class="section"><h3 class="section__title">' + esc(sec.heading) + "</h3>";
    (sec.paragraphs || []).forEach(function (p) { html += "<p>" + esc(p) + "</p>"; });
    if (sec.list && sec.list.length) {
      html += "<ul>" + sec.list.map(function (li) { return "<li>" + esc(li) + "</li>"; }).join("") + "</ul>";
    }
    if (sec.table) {
      html += '<div class="table-wrap"><table><thead><tr>' +
        (sec.table.head || []).map(function (h) { return "<th scope=\"col\">" + esc(h) + "</th>"; }).join("") +
        "</tr></thead><tbody>" +
        (sec.table.rows || []).map(function (r) {
          return "<tr>" + r.map(function (c, i) {
            return i === 0 ? '<th scope="row">' + esc(c) + "</th>" : "<td>" + esc(c) + "</td>";
          }).join("") + "</tr>";
        }).join("") +
        "</tbody></table></div>";
    }
    if (sec.note) html += '<p class="note">' + esc(sec.note) + "</p>";
    html += "</section>";
    return html;
  }

  function modalHTML(it) {
    var cat = CAT_MAP[it.category] || { name: it.category };
    var accent = ACCENTS[it.category] || "#ac4163";

    var metaBits = [];
    if (it.date) metaBits.push("<span>정리 " + fmtDate(it.date) + "</span>");
    if (it.source) {
      if (it.source.citation) metaBits.push("<span>" + esc(it.source.citation) + "</span>");
      else if (it.source.journal) metaBits.push("<span>" + esc(it.source.journal) + "</span>");
      if (it.source.pmid) metaBits.push("<span>PMID " + esc(it.source.pmid) + "</span>");
    }
    var glance = "";
    if (it.glance && it.glance.length) {
      glance =
        '<div class="glance">' +
          '<div class="glance__head"><h3 class="glance__title">한눈에 보는 요약</h3><span class="glance__rule"></span></div>' +
          '<div class="glance__grid">' +
            it.glance.map(function (g) {
              return '<div class="glance__item"><span class="glance__label">' + esc(g.label) +
                '</span><p class="glance__text">' + esc(g.text) + "</p></div>";
            }).join("") +
          "</div>" +
        "</div>";
    }

    var body = (it.sections || []).map(sectionHTML).join("");

    var sourceBlock = "";
    if (it.source) {
      sourceBlock =
        '<div class="modal__source">' +
          "<b>출처</b> " + esc(it.source.authors || "") + "<br />" +
          esc(it.source.journal || "") + (it.source.citation ? ". " + esc(it.source.citation) : "") +
          (it.source.published ? " · " + fmtDate(it.source.published) + " 발행" : "") + "<br />" +
          (it.source.pmid ? "PMID " + esc(it.source.pmid) + " · " : "") +
          (it.source.pmcid ? esc(it.source.pmcid) + " · " : "") +
          (it.source.doi ? "DOI " + esc(it.source.doi) : "") +
        "</div>";
    }

    var links = "";
    if (it.links && it.links.length) {
      links = '<ul class="modal__links">' + it.links.map(function (l) {
        return '<li><a href="' + esc(l.url) + '"' + (l.url.charAt(0) === "#" ? "" : ' target="_blank" rel="noopener"') + ">" + esc(l.label) + " ↗</a></li>";
      }).join("") + "</ul>";
    }

    var actions = it.pdf
      ? '<div class="modal__actions">' +
          '<a class="btn btn--primary" href="' + esc(it.pdf) + '" target="_blank" rel="noopener">' + pdfIcon() + "PDF 열기</a>" +
          '<a class="btn btn--ghost" href="' + esc(it.pdf) + '" download>저장</a>' +
        "</div>"
      : "";

    return '<div style="--panel-accent:' + accent + '">' +
      '<div class="modal__head">' +
        '<span class="modal__cat">' + esc(cat.name) + "</span>" +
        '<h2 class="modal__title" id="modalTitle">' + esc(it.title) + "</h2>" +
        (it.titleEn ? '<p class="modal__title-en">' + esc(it.titleEn) + "</p>" : "") +
        '<p class="modal__verdict">' + esc(it.summary) + "</p>" +
        '<div class="modal__meta">' + metaBits.join("") + "</div>" +
      "</div>" +
      '<div class="modal__body">' + glance + body + sourceBlock + "</div>" +
      (links || actions
        ? '<div class="modal__foot">' + links + actions + "</div>"
        : "") +
    "</div>";
  }

  function openModal(id, pushHash) {
    var it = ITEMS.filter(function (i) { return i.id === id; })[0];
    if (!it) return;
    lastFocus = document.activeElement;
    modalContent.innerHTML = modalHTML(it);
    modal.hidden = false;
    modal.classList.add("is-open");
    document.body.style.overflow = "hidden";
    modal.scrollTop = 0;
    var panel = modalPanel;
    panel.style.setProperty("--panel-accent", ACCENTS[it.category] || "#ac4163");
    modalClose.focus({ preventScroll: true });
    if (pushHash !== false) {
      try { history.replaceState(null, "", "#item=" + encodeURIComponent(id)); } catch (e) { /* 무시 */ }
    }
    document.title = it.title + " · 소아 뇌성마비 아카이브";
  }

  function closeModal() {
    modal.classList.remove("is-open");
    modal.hidden = true;
    document.body.style.overflow = "";
    modalContent.innerHTML = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* 무시 */ }
    document.title = (DATA.site.title || "소아 뇌성마비 아카이브") + " · 치료와 논문 정리";
  }

  function trapFocus(e) {
    if (!modal.classList.contains("is-open") || e.key !== "Tab") return;
    var f = modalPanel.querySelectorAll('a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* ------------------------------------------------------------ 이벤트 */
  function setCategory(cat) {
    state.category = cat;
    render();
    var top = document.getElementById("collection").getBoundingClientRect().top + window.pageYOffset - 90;
    if (window.pageYOffset > top) window.scrollTo({ top: top, behavior: "smooth" });
  }

  navEl.addEventListener("click", function (e) {
    var b = e.target.closest("[data-cat]");
    if (b) setCategory(b.getAttribute("data-cat"));
  });

  filterEl.addEventListener("click", function (e) {
    var b = e.target.closest("[data-cat]");
    if (b) setCategory(b.getAttribute("data-cat"));
  });

  gridEl.addEventListener("click", function (e) {
    var openBtn = e.target.closest("[data-open]");
    if (openBtn) { openModal(openBtn.getAttribute("data-open")); return; }
    // 내부 앵커(#item=...) 링크는 모달로 열기
    var a = e.target.closest('a[href^="#item="]');
    if (a) {
      e.preventDefault();
      openModal(decodeURIComponent(a.getAttribute("href").replace("#item=", "")));
    }
  });

  searchEl.addEventListener("input", function () {
    state.query = searchEl.value.trim();
    clearEl.classList.toggle("is-visible", !!state.query);
    render();
  });

  clearEl.addEventListener("click", function () {
    searchEl.value = "";
    state.query = "";
    clearEl.classList.remove("is-visible");
    searchEl.focus();
    render();
  });

  document.getElementById("resetFilters").addEventListener("click", function () {
    searchEl.value = "";
    state.query = "";
    state.category = "all";
    clearEl.classList.remove("is-visible");
    render();
  });

  modalClose.addEventListener("click", closeModal);
  modal.addEventListener("click", function (e) {
    if (e.target.getAttribute("data-close") === "true") closeModal();
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && modal.classList.contains("is-open")) closeModal();
    trapFocus(e);
    // "/" 로 검색창 이동
    if (e.key === "/" && !modal.classList.contains("is-open")) {
      var t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      searchEl.focus();
    }
  });

  window.addEventListener("hashchange", function () {
    var m = location.hash.match(/^#item=(.+)$/);
    if (m) {
      if (isLanding()) { state.category = "all"; render(); }
      openModal(decodeURIComponent(m[1]), false);
    } else if (modal.classList.contains("is-open")) closeModal();
  });

  /* ------------------------------------------------ 오늘 올라온 자료 (첫 화면) */
  /* 첫 화면 안내 아래에 오늘 날짜(한국 시간) 자료를 최대 2줄로 보여 줍니다.
     아직 오늘 자료가 없는 시간대(자료는 보통 오전 8시 30분에 올라옵니다)에는
     빈 박스 대신 가장 최근 날짜의 자료를 "최근 올라온 자료"로 보여 줍니다. */
  var todayEl = document.getElementById("todaySection");
  var todayLabelEl = document.getElementById("todayLabel");
  var todayDateEl = document.getElementById("todayDate");
  var todayListEl = document.getElementById("todayList");

  function seoulISODate() {
    var now = new Date();
    try {
      var parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit"
      }).formatToParts(now);
      var o = {};
      parts.forEach(function (p) { o[p.type] = p.value; });
      if (o.year && o.month && o.day) return o.year + "-" + o.month + "-" + o.day;
    } catch (e) { /* Intl 을 못 씨는 환경은 아래로 */ }
    return new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }

  function todayRowHTML(it) {
    var cat = CAT_MAP[it.category] || { name: it.category };
    return '<li>' +
      '<button class="today__row" type="button" data-open="' + esc(it.id) + '">' +
        '<span class="today__badge" data-cat="' + esc(it.category) + '">' + esc(cat.name) + "</span>" +
        '<span class="today__title">' + esc(it.title) + "</span>" +
        '<span class="today__arrow" aria-hidden="true">→</span>' +
      "</button>" +
    "</li>";
  }

  function renderToday(force) {
    if (!todayEl || !todayListEl) return;
    var today = seoulISODate();
    if (!force && todayEl.getAttribute("data-day") === today) return;
    todayEl.setAttribute("data-day", today);

    var ordered = sortedItems().filter(function (it) { return !!it.date; });
    var isToday = ordered.some(function (it) { return it.date === today; });
    var day = isToday ? today : (ordered.length ? ordered[0].date : null);
    var picked = day
      ? ordered.filter(function (it) { return it.date === day; }).slice(0, 2)
      : [];

    if (!picked.length) { todayEl.hidden = true; return; }

    todayLabelEl.textContent = isToday ? "오늘 올라온 자료" : "최근 올라온 자료";
    todayDateEl.textContent = fmtDate(day);
    todayListEl.innerHTML = picked.map(todayRowHTML).join("");
    todayEl.hidden = false;
  }

  if (todayListEl) {
    todayListEl.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-open]");
      if (btn) openModal(btn.getAttribute("data-open"));
    });
  }

  /* ------------------------------------------------------------ 시작 */
  // #item=... 공유 링크로 들어오면 모달 뒤에 카드 목록도 함께 펼쳐 둔다
  var deepLink = null;
  var m = location.hash.match(/^#item=(.+)$/);
  if (m) {
    var deepId = decodeURIComponent(m[1]);
    if (ITEMS.some(function (i) { return i.id === deepId; })) deepLink = deepId;
  }
  if (deepLink) state.category = "all";

  renderChrome();
  render();
  renderToday(true);

  if (deepLink) openModal(deepLink, false);

  // 콘솔 확인용 (검증 스크립트에서 사용)
  window.__CP_ARCHIVE_READY = true;
};
