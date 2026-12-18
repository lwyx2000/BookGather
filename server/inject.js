/* PDF 预览功能注入脚本 —— 以独立 <script> 注入 index.html，不改动主 SPA 的 JS/CSS。
 * 作用：在书库「书籍详情」弹窗的操作栏里，为本 PDF 增加「生成 EPUB 预览」按钮；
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

  function decorate(dialog) {
    if (!dialog || injected.has(dialog)) return;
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
        gen.disabled = true;
        var old = gen.textContent;
        gen.textContent = "正在生成…";
        toast("正在生成「" + fn + "」的预览（10-13 页），图片型会做 OCR，约需十几秒…");
        fetch(API + "/api/preview/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: fn, start: 10, pages: 4 })
        })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            gen.disabled = false;
            gen.textContent = old;
            if (d.ok) {
              toast("生成成功：" + d.epub_filename + "（" + (d.mode || "") + "，" +
                (d.pages_done || 0) + " 页）。在书房书单里可找到它，直接打开阅读。");
            } else {
              toast("生成失败：" + (d.error || "未知错误"), true);
            }
          })
          .catch(function (e) {
            gen.disabled = false;
            gen.textContent = old;
            toast("请求失败：" + e + "（预览服务未启动？）", true);
          });
      };
      actions.insertBefore(gen, actions.firstChild);
    }

    // 转换管理页入口 —— 始终显示
    var mgr = makeBtn("转换记录", "");
    mgr.title = "查看最近的 PDF 转换列表";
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
