/* PDF 预览功能注入脚本 —— 以独立 <script> 注入 index.html，不改动主 SPA 的 JS/CSS。
 * 作用：在书库「书籍详情」弹窗的操作栏里，为本 PDF 增加「生成 EPUB 预览」「转换整本 EPUB」按钮；
 *       并注入一个入口打开「转换管理页」。 */
(function () {
  var API = location.protocol + "//" + location.hostname + ":8119";
  var injected = new WeakSet();

  function toast(msg, isErr) {
    var t = document.getElementById("__sj_prev_toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "__sj_prev_toast";
      t.style.cssText = "position:fixed;left:50%;bottom:30px;transform:translateX(-50%);" +
        "background:rgba(40,32,26,.94);color:#fff;padding:11px 20px;border-radius:10px;" +
        "font-size:14px;z-index:99999;box-shadow:0 6px 20px rgba(0,0,0,.25);max-width:80vw;text-align:center";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.background = isErr ? "rgba(150,45,42,.95)" : "rgba(40,32,26,.94)";
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 5000);
  }

  // 从详情字段里找「文件」对应的文件名
  function currentFilename(dialog) {
    var fields = dialog.querySelectorAll(".sj-detail-field");
    for (var i = 0; i < fields.length; i++) {
      var dt = fields[i].querySelector("dt");
      var dd = fields[i].querySelector("dd");
      if (dt && dd && dt.textContent.trim() === "文件") {
        var v = dd.textContent.trim();
        return v && v !== "—" ? v : null;
      }
    }
    return null;
  }

  function makeBtn(text, cls) {
    var b = document.createElement("button");
    b.className = "sj-btn " + (cls || "");
    b.type = "button";
    b.textContent = text;
    b.style.marginRight = "8px";
    return b;
  }

  function isAdmin() {
    try {
      var raw = localStorage.getItem("sj_auth_user");
      if (!raw) return false;
      var u = JSON.parse(raw);
      return !!u && u.role === "admin";
    } catch (e) {
      return false;
    }
  }

  function decorate(dialog) {
    if (!dialog || injected.has(dialog)) return;
    if (!isAdmin()) return;
    var actions = dialog.querySelector(".sj-detail-actions");
    if (!actions) return;
    var fn = currentFilename(dialog);
    var isPdf = fn && /\.pdf$/i.test(fn);

    // 生成预览按钮 —— 仅 PDF 显示
    if (isPdf) {
      var gen = makeBtn("生成 EPUB 预览", "primary");
      gen.title = "把第 10-13 页转成可阅读的 EPUB 预览，原 PDF 保留不动";
      gen.onclick = function (ev) {
        ev.stopPropagation();
        if (gen.disabled) return;
        gen.disabled = true;
        fetch(API + "/api/preview/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: fn, start: 10, pages: 4 })
        })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            gen.disabled = false;
            if (d.ok) {
              var ahead = Number(d.ahead || 0);
              var msg = d.dedup
                ? "这本书已经在转换队列里了"
                : "已开始后台转换" + (ahead > 0 ? "（前面还有 " + ahead + " 本，串行处理）" : "（马上开始）");
              toast(msg + "，可在「转换记录」查看进度；转完后会出现在书房书单里。");
            } else {
              toast("无法开始：" + (d.error || "未知错误"), true);
            }
          })
          .catch(function (e) {
            gen.disabled = false;
            toast("请求失败：" + e + "（预览服务未启动？）", true);
          });
      };
      actions.insertBefore(gen, actions.firstChild);

      // 整本转换按钮 —— 与预览共用同一个后台串行队列
      var full = makeBtn("转换整本 EPUB", "");
      full.title = "整本 PDF 转成 EPUB（图片型逐页 OCR，较慢；后台串行排队），原 PDF 保留不动";
      full.onclick = function (ev) {
        ev.stopPropagation();
        if (full.disabled) return;
        full.disabled = true;
        fetch(API + "/api/convert/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: fn })
        })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            full.disabled = false;
            if (d.ok) {
              var ahead = Number(d.ahead || 0);
              var msg = d.dedup
                ? "这本书的整本转换已在队列里了"
                : "已开始整本转换" + (ahead > 0 ? "（前面还有 " + ahead + " 本，串行处理）" : "（马上开始）");
              toast(msg + "，整本较慢请耐心等待；可在「转换记录」查看进度。");
            } else {
              toast("无法开始：" + (d.error || "未知错误"), true);
            }
          })
          .catch(function (e) {
            full.disabled = false;
            toast("请求失败：" + e + "（转换服务未启动？）", true);
          });
      };
      actions.insertBefore(full, gen.nextSibling);
    }

    // 转换管理页入口 —— 始终显示
    var mgr = makeBtn("转换记录", "");
    mgr.title = "查看 PDF 转换列表（预览 / 整本，含排队与进度）";
    mgr.onclick = function (ev) {
      ev.stopPropagation();
      window.open(API + "/", "_blank");
    };
    var spacer = actions.querySelector(".sj-detail-spacer");
    if (spacer) actions.insertBefore(mgr, spacer); else actions.appendChild(mgr);

    injected.add(dialog);
  }

  function scan() {
    var actions = document.querySelectorAll(".sj-detail-actions");
    for (var i = 0; i < actions.length; i++) {
      decorate(actions[i].parentElement);  // .sj-detail 弹窗容器
    }
  }

  // 详情页弹窗是动态挂载的，用 MutationObserver 监听
  var obs = new MutationObserver(function () { scan(); });
  obs.observe(document.body, { childList: true, subtree: true });
  scan();
  // 兜底轮询（部分渲染时机 observer 抓不到）
  setInterval(scan, 1200);
})();
