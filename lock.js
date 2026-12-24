/* =============================================================================
   lock.js — 배포본 전용 잠금 화면 + Web Crypto 복호화 (publish.py 가 생성)
   · data/archive.enc.json 을 PBKDF2-SHA256(100,000) + AES-256-GCM 으로 복호화해
     window.CP_ARCHIVE 에 넣은 뒤 window.__cpStartApp() 으로 본 앱을 깨운다.
   · PDF 는 pdfs/<name>.pdf.enc 를 받아 메모리에서 복호화해 Blob 으로 연다.
   ========================================================================== */
(function () {
  "use strict";

  var ARCHIVE_URL = "data/archive.enc.json";
  var STORE_KEY = "cpArchiveKey.v1";
  var MIN_ITER = 100000;
  /* 빌드 시각 — PDF 암호문도 이전 빌드 캐시를 쓰지 않도록 URL 에 붙인다 */
  var BUILD_VERSION = "20261225083406";

  var lockEl = document.getElementById("cpLock");
  var formEl = document.getElementById("cpLockForm");
  var inputEl = document.getElementById("cpLockPassword");
  var rememberEl = document.getElementById("cpLockRemember");
  var submitEl = document.getElementById("cpLockSubmit");
  var statusEl = document.getElementById("cpLockStatus");
  var peekEl = document.getElementById("cpLockPeek");

  var archivePayload = null;   /* 암호문(헤더 포함) 캐시 */
  var currentKey = null;       /* CryptoKey */
  var fails = 0;
  var busy = false;
  var toastEl = null;
  var toastTimer = 0;
  var LOCKED_REGIONS = [];

  try {
    LOCKED_REGIONS = Array.prototype.slice.call(
      document.querySelectorAll(".site-header, main, .site-footer")
    );
  } catch (e) {
    LOCKED_REGIONS = [];
  }

  /* ---------------------------------------------------------- 유틸 */
  function b64ToBytes(b64) {
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToB64(bytes) {
    var bin = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function setStatus(msg, kind) {
    if (!statusEl) return;
    statusEl.textContent = msg || "";
    statusEl.className = "lock__status" + (kind ? " is-" + kind : "");
  }

  function toast(msg, kind) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "cp-toast";
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      document.body.appendChild(toastEl);
    }
    if (!msg) {
      toastEl.className = "cp-toast";
      toastEl.textContent = "";
      return;
    }
    toastEl.textContent = msg;
    toastEl.className = "cp-toast is-on" + (kind ? " is-" + kind : "");
    clearTimeout(toastTimer);
    if (kind !== "error") {
      toastTimer = setTimeout(function () {
        toastEl.className = "cp-toast";
        toastEl.textContent = "";
      }, 2600);
    }
  }

  function fetchJSON(url, cacheMode) {
    return fetch(url, { cache: cacheMode || "default" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status + " (" + url + ")");
      return res.json();
    });
  }

  /* ---------------------------------------------------------- 암호 */
  function deriveKey(password, kdf) {
    var iterations = Number((kdf && kdf.iterations) || 0);
    if (!kdf || !kdf.salt || iterations < MIN_ITER) {
      return Promise.reject(new Error("암호화 설정을 읽지 못했습니다."));
    }
    return crypto.subtle
      .importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"])
      .then(function (baseKey) {
        return crypto.subtle.deriveKey(
          { name: "PBKDF2", salt: b64ToBytes(kdf.salt), iterations: iterations, hash: "SHA-256" },
          baseKey,
          { name: "AES-GCM", length: 256 },
          true,
          ["encrypt", "decrypt"]
        );
      });
  }

  function importStoredKey(b64key) {
    return crypto.subtle.importKey("raw", b64ToBytes(b64key), { name: "AES-GCM" }, true, [
      "encrypt",
      "decrypt"
    ]);
  }

  function decryptPayload(key, payload) {
    if (!payload || !payload.cipher || !payload.cipher.iv || !payload.data) {
      return Promise.reject(new Error("암호문 형식이 올바르지 않습니다."));
    }
    var iv = b64ToBytes(payload.cipher.iv);
    var data = b64ToBytes(payload.data);
    return crypto.subtle
      .decrypt({ name: "AES-GCM", iv: iv, tagLength: 128 }, key, data)
      .then(function (buf) { return new Uint8Array(buf); });
  }

  /* ---------------------------------------------------------- 저장 */
  function readStoredKey() {
    try {
      return sessionStorage.getItem(STORE_KEY) || localStorage.getItem(STORE_KEY) || null;
    } catch (e) {
      return null;
    }
  }

  function clearStoredKey() {
    try { sessionStorage.removeItem(STORE_KEY); } catch (e) {}
    try { localStorage.removeItem(STORE_KEY); } catch (e) {}
  }

  function storeKey(key, persist) {
    return crypto.subtle.exportKey("raw", key).then(function (raw) {
      var b64key = bytesToB64(new Uint8Array(raw));
      clearStoredKey();
      try {
        if (persist) localStorage.setItem(STORE_KEY, b64key);
        else sessionStorage.setItem(STORE_KEY, b64key);
      } catch (e) {
        /* 저장이 막힌 브라우저(사생활 보호 모드 등)에서는 이번 방문 동안만 열어 둔다 */
        try { sessionStorage.setItem(STORE_KEY, b64key); } catch (e2) {}
      }
    });
  }

  /* ---------------------------------------------------------- 앱 시작 */
  function releaseLock() {
    document.documentElement.classList.remove("is-locked");
    document.body.style.overflow = "";
    if (lockEl) {
      lockEl.classList.add("is-gone");
      setTimeout(function () {
        if (lockEl && lockEl.parentNode) lockEl.parentNode.removeChild(lockEl);
      }, 400);
    }
    LOCKED_REGIONS.forEach(function (el) { el.removeAttribute("inert"); });
  }

  function addLockButton() {
    var foot = document.querySelector(".site-footer__inner");
    if (!foot || foot.querySelector(".lock-now")) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lock-now";
    btn.textContent = "잠금";
    btn.title = "저장된 잠금 해제 정보를 지우고 잠급니다";
    btn.addEventListener("click", function () {
      clearStoredKey();
      currentKey = null;
      location.reload();
    });
    foot.appendChild(btn);
  }

  function startApp(data) {
    window.CP_ARCHIVE = data;
    releaseLock();
    if (typeof window.__cpStartApp === "function") {
      try {
        window.__cpStartApp();
      } catch (err) {
        console.error(err);
        toast("아카이브를 그리지 못했습니다. 새로고침해 주세요.", "error");
        return;
      }
    } else {
      console.error("app.js 초기화 함수(__cpStartApp)를 찾지 못했습니다.");
      toast("앱을 불러오지 못했습니다. 새로고침해 주세요.", "error");
      return;
    }
    addLockButton();
    hydrateEncImages(document);
    window.__CP_ARCHIVE_UNLOCKED = true;
  }

  /* ---------------------------------------------------------- PDF */
  function pdfDisplayName(path) {
    var clean = String(path || "").split("?")[0].split("#")[0];
    var base = clean.split("/").pop() || "paper.pdf";
    return /\.pdf$/i.test(base) ? base : base + ".pdf";
  }

  function fetchPdf(path) {
    if (!currentKey) return Promise.reject(new Error("먼저 잠금을 해제해 주세요."));
    var clean = String(path).split("?")[0].split("#")[0];
    var url = /\.pdf$/i.test(clean) ? clean + ".enc" : path;
    if (BUILD_VERSION && url.indexOf("?") === -1) url += "?v=" + BUILD_VERSION;
    return fetchJSON(url, "force-cache").then(function (payload) {
      return decryptPayload(currentKey, payload).then(function (bytes) {
        return new Blob([bytes], { type: "application/pdf" });
      });
    });
  }

  function openPdfBlob(blob, win) {
    var url = URL.createObjectURL(blob);
    if (win) {
      win.location.href = url;
      setTimeout(function () { URL.revokeObjectURL(url); }, 180000);
    } else {
      var a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 180000);
    }
  }

  /* ---------------------------------------------------------- 이미지(연구방법 GIF) */
  /* 모달에 들어가는 연구방법 GIF 는 pdfs/.../<name>-methods.gif.enc 로 암호화되어 있다.
     app.js 가 img[data-enc-src] 를 만나면 window.__cpResolveAsset(path) 를 불러
     이 브라우저에서 복호화한 blob: URL 을 src 에 꿶는다(같은 경로는 한 번만 받는다). */
  var assetCache = {};

  function imageMime(path) {
    if (/\.gif$/i.test(path)) return "image/gif";
    if (/\.jpe?g$/i.test(path)) return "image/jpeg";
    if (/\.png$/i.test(path)) return "image/png";
    if (/\.webp$/i.test(path)) return "image/webp";
    return "application/octet-stream";
  }

  function resolveAsset(path) {
    if (!currentKey) return Promise.reject(new Error("먼저 잠금을 해제해 주세요."));
    var clean = String(path || "").split("?")[0].split("#")[0];
    if (!clean) return Promise.reject(new Error("이미지 경로가 비어 있습니다."));
    if (assetCache[clean]) return assetCache[clean];
    var url = /\.(gif|png|jpe?g|webp)$/i.test(clean) ? clean + ".enc" : clean;
    if (BUILD_VERSION && url.indexOf("?") === -1) url += "?v=" + BUILD_VERSION;
    var job = fetchJSON(url, "force-cache")
      .then(function (payload) {
        return decryptPayload(currentKey, payload).then(function (bytes) {
          return URL.createObjectURL(new Blob([bytes], { type: imageMime(clean) }));
        });
      })
      .catch(function (err) {
        delete assetCache[clean];
        throw err;
      });
    assetCache[clean] = job;
    return job;
  }
  window.__cpResolveAsset = resolveAsset;

  /* app.js 가 직접 복호화하지 못한 이미지가 남아 있으면 마저 붙인다(버전 차이 대비). */
  function hydrateEncImages(root) {
    var scope = root && root.querySelectorAll ? root : document;
    var imgs = scope.querySelectorAll("img[data-enc-src]");
    Array.prototype.forEach.call(imgs, function (img) {
      if (img.getAttribute("src")) return;   /* app.js 가 이미 붙였으면 그대로 둔다 */
      var path = img.getAttribute("data-enc-src");
      if (!path) return;
      resolveAsset(path)
        .then(function (url) {
          img.addEventListener("load", function () { img.classList.remove("is-loading"); });
          img.addEventListener("error", function () { img.classList.add("is-error"); });
          img.src = url;
        })
        .catch(function (err) { console.error(err); });
    });
  }
  window.__cpHydrateEncImages = hydrateEncImages;

  function downloadPdfBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name || "paper.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 180000);
  }

  function handlePdf(path, wantsDownload) {
    /* 열기는 사용자 클릭 시점에 창을 먼저 띄워 팝업 차단을 피한다 */
    var win = wantsDownload ? null : window.open("about:blank", "_blank");
    if (win) {
      try {
        win.document.write(
          '<!doctype html><meta charset="utf-8"><title>PDF 복호화 중…</title>' +
          '<body style="font-family:\'Noto Sans KR\',system-ui,-apple-system,\'Apple SD Gothic Neo\',\'Malgun Gothic\',sans-serif;' +
          'padding:40px;color:#463a31">PDF를 복호화하는 중입니다…</body>'
        );
      } catch (e) {}
    }
    toast("PDF를 복호화하는 중…");
    fetchPdf(path)
      .then(function (blob) {
        if (wantsDownload) {
          downloadPdfBlob(blob, pdfDisplayName(path));
          toast("PDF를 저장했습니다.");
        } else if (win) {
          openPdfBlob(blob, win);
          toast("");
        } else {
          openPdfBlob(blob, null);
          toast("팝업이 차단되어 새 탭으로 엽니다. 브라우저의 팝업 허용을 켜면 바로 열립니다.", "error");
        }
      })
      .catch(function (err) {
        if (win) { try { win.close(); } catch (e) {} }
        toast("PDF를 열지 못했습니다. " + ((err && err.message) || "잠시 후 다시 시도해 주세요."), "error");
        console.error(err);
      });
  }

  document.addEventListener(
    "click",
    function (e) {
      var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!a) return;
      var href = a.getAttribute("href") || "";
      if (!/\.pdf(?:[?#]|$)/i.test(href)) return;
      e.preventDefault();
      e.stopPropagation();
      handlePdf(href, a.hasAttribute("download"));
    },
    true
  );

  /* ---------------------------------------------------------- 잠금 해제 */
  function loadArchive() {
    if (archivePayload) return Promise.resolve(archivePayload);
    return fetchJSON(ARCHIVE_URL, "no-cache").then(function (payload) {
      if (!payload || payload.format !== "cp-archive-enc-v1") {
        throw new Error("암호문 형식이 올바르지 않습니다.");
      }
      archivePayload = payload;
      return payload;
    });
  }

  function unlockWithKey(key, persist) {
    return loadArchive()
      .then(function (payload) {
        return decryptPayload(key, payload).then(function (bytes) {
          var data = JSON.parse(new TextDecoder("utf-8").decode(bytes));
          if (!data || !data.items || !data.categories) {
            throw new Error("아카이브 데이터 형식이 올바르지 않습니다.");
          }
          currentKey = key;
          var store = persist === null ? Promise.resolve() : storeKey(key, !!persist);
          return store.then(function () {
            startApp(data);
            return data;
          });
        });
      });
  }

  function lockPageChrome() {
    document.documentElement.classList.add("is-locked");
    LOCKED_REGIONS.forEach(function (el) { el.setAttribute("inert", ""); });
  }

  function bindForm() {
    if (!formEl) return;
    formEl.addEventListener("submit", function (e) {
      e.preventDefault();
      if (busy) return;
      var pw = inputEl.value;
      if (!pw) {
        setStatus("비밀번호를 입력해 주세요.", "error");
        inputEl.focus();
        return;
      }
      busy = true;
      submitEl.disabled = true;
      submitEl.textContent = "확인 중…";
      setStatus("비밀번호를 확인하는 중…");

      loadArchive()
        .then(function (payload) { return deriveKey(pw, payload.kdf); })
        .then(function (key) {
          return unlockWithKey(key, rememberEl.checked).then(function () {
            setStatus("잠금을 해제했습니다.", "ok");
          });
        })
        .catch(function (err) {
          inputEl.value = "";
          var byCrypto =
            err && (err.name === "OperationError" || err.name === "DataError" ||
                    (err.message || "").indexOf("복호화") !== -1);
          fails += 1;
          var delay = 0;
          if (byCrypto) {
            setStatus(
              fails >= 5
                ? "비밀번호가 맞지 않습니다. " + fails + "번째 시도입니다 — 잠시 후 다시 시도해 주세요."
                : (fails >= 3
                    ? "비밀번호가 맞지 않습니다. " + fails + "번째 시도입니다. 다시 확인해 주세요."
                    : "비밀번호가 맞지 않습니다. 다시 확인해 주세요."),
              "error"
            );
            if (fails >= 5) delay = 2000;
          } else {
            setStatus(
              "잠금을 해제하지 못했습니다. " + ((err && err.message) || "네트워크를 확인해 주세요."),
              "error"
            );
            delay = 600;
          }
          return wait(delay);
        })
        .then(function () {
          busy = false;
          submitEl.disabled = false;
          submitEl.textContent = "잠금 해제";
          if (document.documentElement.classList.contains("is-locked")) inputEl.focus();
        });
    });

    if (peekEl) {
      peekEl.addEventListener("click", function () {
        var show = inputEl.type === "password";
        inputEl.type = show ? "text" : "password";
        peekEl.setAttribute("aria-pressed", show ? "true" : "false");
        peekEl.setAttribute("aria-label", show ? "비밀번호 가리기" : "비밀번호 보기");
        peekEl.textContent = show ? "가리기" : "보기";
        inputEl.focus();
      });
    }
  }

  function boot() {
    lockPageChrome();

    if (!window.crypto || !window.crypto.subtle) {
      setStatus("이 브라우저에서는 암호화 기능을 쓸 수 없습니다. 최신 브라우저로 열어 주세요.", "error");
      return;
    }

    bindForm();

    var stored = readStoredKey();
    if (!stored) {
      if (inputEl) inputEl.focus();
      return;
    }

    setStatus("이 기기의 잠금 해제 정보를 확인하는 중…");
    if (inputEl) inputEl.setAttribute("inert", "");
    if (submitEl) submitEl.disabled = true;

    importStoredKey(stored)
      .then(function (key) { return unlockWithKey(key, null); })
      .catch(function () {
        clearStoredKey();
        setStatus("", "");
      })
      .then(function () {
        if (document.documentElement.classList.contains("is-locked")) {
          if (inputEl) { inputEl.removeAttribute("inert"); inputEl.focus(); }
          if (submitEl) submitEl.disabled = false;
        }
      });
  }

  boot();
})();
