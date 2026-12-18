#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PDF -> EPUB 转换服务（端口 8119，宿主机运行）。

两种任务，共用同一个【单线程串行】后台队列（同一时刻只跑一个，绝不并行）：
  * preview —— 只转第 10-13 页，产出 <书名>.preview.epub（快速看效果）
  * full    —— 整本转换，产出 <书名>.epub（原 PDF 不动；若同名 epub 已存在则用 <书名>.converted.epub）

设计原则：
  * 独立于 8101(网页) / 8102(书库 API)，不碰它们的容器与数据。
  * 复用同目录 pdf_convert.py（PyMuPDF + tesseract，已在宿主机验证可用）。
  * 前端 POST 立即返回“已开始”，可关掉页面；管理页可看排队位置与逐页进度。
  * 转换记录存 JSON（status: queued/running/done/error + progress）。
    预览记录的 key 是文件名（兼容旧数据）；整本记录的 key 是 文件名 + "::full"。

接口（均允许跨域，供 8101 前端调用）：
  GET  /api/health                 依赖状态 + 队列
  GET  /api/previews               可转换 PDF 列表 + 预览/整本转换记录 + 队列状态
  POST /api/preview/generate       {filename, start?, pages?}      预览任务入队（立即返回）
  POST /api/convert/generate       {filename}                      整本任务入队（立即返回）
  GET  /api/preview/file/<name>    下载/打开生成的 epub（预览与整本都走这里）
  GET  /                           转换管理页 HTML（看进度/排队/重转）
"""
import collections
import json
import os
import sys
import threading
import urllib.parse
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pdf_convert  # noqa: E402

# 宿主机真实书库目录（bookgather-server / 8102 挂载的同一份）
DATA_DIR = os.environ.get("PREVIEW_DATA_DIR", "/mnt/mydatac/ebook")
META_DIR = os.environ.get("PREVIEW_META_DIR", "/mnt/mydatac/book-library-meta")
RECORD_PATH = os.path.join(META_DIR, "pdf_previews.json")
PORT = int(os.environ.get("PREVIEW_PORT", "8119"))
DEFAULT_START = 10
DEFAULT_PAGES = 4  # 10,11,12,13
FULL_SUFFIX = "::full"

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(META_DIR, exist_ok=True)

_lock = threading.Lock()          # 保护 records JSON 读写
_cond = threading.Condition()     # 保护队列
_pending = collections.deque()    # [(name, mode, start, pages), ...]
_active = {"name": None, "mode": None}   # 当前正在转换的任务


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _load_records():
    try:
        with open(RECORD_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _save_records(recs):
    tmp = RECORD_PATH + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(recs, f, ensure_ascii=False, indent=2)
        os.replace(tmp, RECORD_PATH)
    except Exception:
        pass


def _safe_name(name):
    """只接受纯文件名，杜绝路径穿越。"""
    name = os.path.basename(str(name or ""))
    return name if name not in ("", ".", "..") else None


def _norm_mode(mode):
    m = str(mode or "preview").lower()
    return "full" if m in ("full", "all", "convert", "whole") else "preview"


def _record_key(name, mode):
    return name + FULL_SUFFIX if _norm_mode(mode) == "full" else name


# ---------------------------------------------------------------- 队列 / worker

def _set_record(key, rec):
    with _lock:
        recs = _load_records()
        recs[key] = rec
        _save_records(recs)


def _full_epub_name(name, recs=None):
    """整本转换的输出文件名：<stem>.epub；若同名 epub 已存在（不是我们产出的）则 <stem>.converted.epub。"""
    recs = recs if recs is not None else _load_records()
    rec = recs.get(_record_key(name, "full")) or {}
    if rec.get("epub"):
        return rec["epub"]
    stem = os.path.splitext(name)[0]
    cand = stem + ".epub"
    if os.path.isfile(os.path.join(DATA_DIR, cand)):
        cand = stem + ".converted.epub"
    return cand


def _run_one(name, mode, start, pages):
    """串行执行一个转换任务（只在 worker 线程里调用）。"""
    mode = _norm_mode(mode)
    src = os.path.join(DATA_DIR, name)
    key = _record_key(name, mode)
    if mode == "full":
        start, pages = 1, 0            # pages=0 -> 整本
    else:
        try:
            start = max(1, int(start))
            pages = min(50, max(1, int(pages)))
        except Exception:
            start, pages = DEFAULT_START, DEFAULT_PAGES

    total_hint = pages
    if mode == "full":                 # 整本：先把总页数探出来，进度条一开始就有分母
        try:
            if pdf_convert.fitz is not None:
                _doc = pdf_convert.fitz.open(src)
                total_hint = _doc.page_count
                _doc.close()
        except Exception:
            total_hint = 0

    _set_record(key, {
        "status": "running", "kind": mode, "at": _now(), "start": start, "pages": pages,
        "progress": {"done": 0, "total": total_hint, "page": start},
    })

    def on_progress(done, total, page_no):
        _set_record(key, {
            "status": "running", "kind": mode, "at": _now(), "start": start, "pages": pages,
            "progress": {"done": done, "total": total, "page": page_no},
        })

    out_name = None
    if mode == "full":
        out_name = _full_epub_name(name)
    res = pdf_convert.convert(src, DATA_DIR, force=True, start=start, pages=pages,
                              preview=(mode != "full"), progress=on_progress, out_name=out_name)
    if res.get("ok"):
        _set_record(key, {
            "status": "done", "kind": mode, "at": _now(), "mode": res.get("mode"),
            "pages_done": res.get("pages_done"), "page_range": res.get("page_range"),
            "text_pages": res.get("text_pages"), "image_pages": res.get("image_pages"),
            "size": res.get("size"), "epub": res.get("epub_filename"),
            "start": start, "pages": pages,
            "progress": {"done": res.get("pages_done", 0),
                         "total": res.get("pages_done", 0), "page": 0},
        })
    else:
        _set_record(key, {
            "status": "error", "kind": mode, "at": _now(), "error": res.get("error", "未知错误"),
            "start": start, "pages": pages,
        })


def _worker_loop():
    while True:
        with _cond:
            while not _pending:
                _cond.wait()
            name, mode, start, pages = _pending.popleft()
            _active["name"] = name
            _active["mode"] = mode
        try:
            _run_one(name, mode, start, pages)
        except Exception as ex:  # 防御：绝不让 worker 线程死掉
            _set_record(_record_key(name, mode),
                        {"status": "error", "kind": mode, "at": _now(),
                         "error": "%s: %s" % (type(ex).__name__, ex)})
        finally:
            with _cond:
                _active["name"] = None
                _active["mode"] = None


def _start_worker():
    t = threading.Thread(target=_worker_loop, name="pdf-preview-worker", daemon=True)
    t.start()


def queue_info():
    with _cond:
        return {
            "active": _active["name"],
            "active_mode": _active["mode"],
            "pending": [{"filename": p[0], "mode": p[1]} for p in _pending],
            "pending_names": [p[0] for p in _pending],
        }


def _ahead_of(name, mode):
    """在队列里，某任务前面还有几个（含正在跑的）。调用方需持 _cond。"""
    ahead = 1 if _active["name"] else 0
    pending = [(p[0], p[1]) for p in _pending]
    if (name, mode) in pending:
        ahead += pending.index((name, mode))
    return ahead


def enqueue(filename, start=DEFAULT_START, pages=DEFAULT_PAGES, mode="preview"):
    """把转换任务加入后台队列，立即返回（不等待转换完成）。

    mode="preview" -> 只转 start 起 pages 页（默认 10-13）
    mode="full"    -> 整本转换
    """
    mode = _norm_mode(mode)
    name = _safe_name(filename)
    if not name or not pdf_convert.is_pdf(name):
        return {"ok": False, "error": "不是有效的 PDF 文件名"}
    if not os.path.isfile(os.path.join(DATA_DIR, name)):
        return {"ok": False, "error": "PDF 不存在: " + name}
    ok, err = pdf_convert.available()
    if not ok:
        return {"ok": False, "error": err}
    if mode == "full":
        start, pages = 1, 0
    else:
        try:
            start = max(1, int(start))
            pages = min(50, max(1, int(pages)))
        except Exception:
            start, pages = DEFAULT_START, DEFAULT_PAGES

    with _cond:
        pending = [(p[0], p[1]) for p in _pending]
        if (_active["name"] == name and _active["mode"] == mode) or (name, mode) in pending:
            status = "running" if _active["name"] == name else "queued"
            return {"ok": True, "queued": True, "dedup": True, "mode": mode,
                    "status": status, "ahead": _ahead_of(name, mode), "filename": name}
        ahead = _ahead_of(name, mode)
        _pending.append((name, mode, start, pages))
        _set_record(_record_key(name, mode), {
            "status": "queued", "kind": mode, "at": _now(), "start": start, "pages": pages,
            "progress": {"done": 0, "total": pages, "page": start},
        })
        _cond.notify()

    return {"ok": True, "queued": True, "mode": mode, "status": "queued", "ahead": ahead,
            "filename": name, "start": start, "pages": pages}


# ---------------------------------------------------------------- 文件扫描

def list_pdfs():
    """扫描书库目录顶层的 PDF，标记是否有预览 / 整本 epub 及各自记录。"""
    recs = _load_records()
    items = []
    try:
        names = os.listdir(DATA_DIR)
    except OSError:
        names = []
    for n in names:
        if not pdf_convert.is_pdf(n):
            continue
        fp = os.path.join(DATA_DIR, n)
        if not os.path.isfile(fp):
            continue
        epub = pdf_convert.target_epub_name(n)
        epub_path = os.path.join(DATA_DIR, epub)
        full_name = _full_epub_name(n, recs)
        full_path = os.path.join(DATA_DIR, full_name)
        items.append({
            "filename": n,
            "size": os.path.getsize(fp),
            "preview_name": epub,
            "has_preview": os.path.isfile(epub_path) and os.path.getsize(epub_path) > 0,
            "preview_size": os.path.getsize(epub_path) if os.path.isfile(epub_path) else 0,
            "record": recs.get(n),
            "full_name": full_name,
            "has_full": os.path.isfile(full_path) and os.path.getsize(full_path) > 0,
            "full_size": os.path.getsize(full_path) if os.path.isfile(full_path) else 0,
            "full_record": recs.get(_record_key(n, "full")),
        })
    items.sort(key=lambda x: max((x.get("record") or {}).get("at", ""),
                                 (x.get("full_record") or {}).get("at", "")), reverse=True)
    return items


ADMIN_HTML = r"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>PDF 转换管理 · 预览 / 整本</title>
<style>
:root{--bg:#f6f3ec;--card:#fff;--ink:#3b3128;--sub:#8a7d6d;--line:#e6ddcd;--brand:#7a4a28;--ok:#3f7d52;--err:#b0413f;--run:#b26a2c}
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--ink)}
.wrap{max-width:1000px;margin:0 auto;padding:28px 20px 60px}h1{font-size:22px;margin:0 0 4px}.sub{color:var(--sub);font-size:13px;margin-bottom:20px}
.qbar{background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin-bottom:16px;font-size:13px;color:var(--sub);display:flex;gap:10px;align-items:center}
.qbar b{color:var(--ink)}.dot{width:8px;height:8px;border-radius:50%;background:#c9bda9;flex:none}.dot.on{background:var(--run);animation:pulse 1.2s infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.35}}
.bar{display:flex;gap:10px;align-items:center;margin-bottom:16px;flex-wrap:wrap}
.bar input[type=number]{width:64px;padding:8px;border:1px solid var(--line);border-radius:8px;background:#fff}
.btn{border:0;border-radius:8px;padding:9px 16px;font-size:14px;cursor:pointer;background:var(--brand);color:#fff}
.btn:disabled{opacity:.5;cursor:default}.btn.ghost{background:#efe8dc;color:var(--ink)}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:10px;display:flex;gap:14px;align-items:flex-start;box-shadow:0 1px 3px rgba(0,0,0,.03)}
.ico{width:40px;height:52px;border-radius:5px;background:linear-gradient(160deg,#c0593f,#8e3327);color:#fff;display:flex;align-items:flex-end;justify-content:center;font-size:10px;padding-bottom:6px;flex:none}
.meta{flex:1;min-width:0}.name{font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.detail{color:var(--sub);font-size:12px;margin-top:6px;display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.lbl{font-weight:600;color:var(--ink);font-size:12px;background:#f1ece2;border-radius:6px;padding:1px 7px}
.tag{padding:1px 8px;border-radius:99px;font-size:11px}.tag.ok{background:#e6f2ea;color:var(--ok)}.tag.err{background:#f8e6e6;color:var(--err)}.tag.wait{background:#efe8dc;color:var(--sub)}.tag.run{background:#f9ecdd;color:var(--run)}
.pbar{height:5px;border-radius:4px;background:#efe8dc;overflow:hidden;width:120px;display:inline-block;vertical-align:middle}
.pbar i{display:block;height:100%;background:var(--run);border-radius:4px;transition:width .4s}
.acts{display:flex;gap:8px;flex:none;flex-wrap:wrap;max-width:330px;justify-content:flex-end}.acts a,.acts button{font-size:13px;padding:7px 11px;border-radius:8px;border:1px solid var(--line);background:#fff;color:var(--ink);cursor:pointer;text-decoration:none;white-space:nowrap}
.acts .primary{background:var(--brand);color:#fff;border-color:var(--brand)}
#msg{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#332a22;color:#fff;padding:10px 18px;border-radius:10px;font-size:14px;display:none;z-index:9}
.empty{text-align:center;color:var(--sub);padding:50px 0}
</style></head><body><div class="wrap">
<h1>PDF 转换管理</h1>
<div class="sub">两种转换共用同一个后台串行队列（一次只跑一本，绝不并行）：<b>预览</b>=只转第 10–13 页（<code>.preview.epub</code>），<b>整本</b>=整本转成 EPUB（原 PDF 保留不动）。可随时关掉本页，转完后自动出现在书房书单里。</div>
<div class="qbar"><span class="dot" id="qdot"></span><span id="queue">读取中…</span></div>
<div class="bar">
  <span>预览页范围：第 <input type="number" id="start" value="10" min="1"/> 页起，共 <input type="number" id="pages" value="4" min="1" max="50"/> 页</span>
  <button class="btn ghost" onclick="load()">刷新列表</button>
  <span id="dep" class="sub"></span>
</div>
<div id="list"></div>
</div><div id="msg"></div>
<script>
const API='';let timer=null;
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
function toast(t){const m=document.getElementById('msg');m.textContent=t;m.style.display='block';clearTimeout(toast._t);toast._t=setTimeout(()=>m.style.display='none',3200)}
function schedule(ms){clearTimeout(timer);timer=setTimeout(load,ms)}
function load(){
  fetch(API+'/api/previews').then(r=>r.json()).then(d=>{
    render(d);
    const q=d.queue||{};
    const busy=!!q.active||(q.pending&&q.pending.length>0);
    schedule(busy?1200:8000);
  }).catch(e=>{document.getElementById('list').innerHTML='<div class="empty">无法连接转换服务：'+esc(e)+'</div>';schedule(5000)});
}
function statusHtml(r,kind,pend,q,fn){
  r=r||{};
  if(r.status==='running'){const p=r.progress||{};const done=p.done||0,total=p.total||(r.pages||0)||1;const pct=Math.min(100,Math.round(done*100/Math.max(total,1)));
    return '<span class="tag run">'+(kind==='full'?'整本转换中 ':'转换中 ')+done+'/'+total+' 页</span><span class="pbar"><i style="width:'+pct+'%"></i></span>';}
  if(r.status==='queued'){const idx=pend.findIndex(p=>p.filename===fn&&(p.mode||'preview')===kind);const ahead=(q.active?1:0)+(idx>=0?idx:0);
    return '<span class="tag wait">排队中'+(ahead>0?'，前面还有 '+ahead+' 本':'')+'</span>';}
  if(r.status==='done'){return '<span class="tag ok">'+(kind==='full'?'已整本转换':'已生成')+' · '+esc(r.mode||'')+' · '+esc(r.pages_done||0)+' 页 · '+Math.round((r.size||0)/1024)+'KB</span>';}
  if(r.status==='error'){return '<span class="tag err">失败：'+esc(r.error)+'</span>';}
  return '<span class="tag wait">'+(kind==='full'?'未转换整本':'未生成预览')+'</span>';
}
function render(d){
  const dep=document.getElementById('dep');dep.textContent=d.deps&&d.deps.ok?'依赖就绪':'依赖缺失：'+((d.deps||{}).error||'');
  const q=d.queue||{};const pend=q.pending||[];
  const qd=document.getElementById('qdot'), qt=document.getElementById('queue');
  if(q.active){qd.className='dot on';qt.innerHTML='正在'+(q.active_mode==='full'?'整本转换':'生成预览')+'：<b>'+esc(q.active)+'</b>'+(pend.length?'，后面排队 '+pend.length+' 本':'')+'（串行，一次一本）';}
  else if(pend.length){qd.className='dot on';qt.innerHTML='排队中 '+pend.length+' 本（串行，一次一本）';}
  else{qd.className='dot';qt.textContent='队列空闲';}
  const box=document.getElementById('list');
  if(!d.items||!d.items.length){box.innerHTML='<div class="empty">书库里没有 PDF 文件</div>';return}
  box.innerHTML=d.items.map(it=>{
    const rp=it.record||{},rf=it.full_record||{};
    const busyP=(rp.status==='queued'||rp.status==='running');
    const busyF=(rf.status==='queued'||rf.status==='running');
    const sz=(it.size/1048576).toFixed(1)+' MB';
    function stat(r,kind){return statusHtml(r,kind,pend,q,it.filename);}
    const prevBtns=busyP?'<button class="btn ghost" disabled>预览转换中…</button>'
      :'<button class="btn" onclick="genPreview(this,'+JSON.stringify(it.filename)+')">'+(it.has_preview?'重新生成预览':'生成预览')+'</button>';
    const openP=it.has_preview?'<a class="primary" target="_blank" href="'+API+'/api/preview/file/'+encodeURIComponent(it.preview_name)+'">打开预览</a>':'';
    const fullBtns=busyF?'<button class="btn ghost" disabled>整本转换中…</button>'
      :'<button class="btn" onclick="genFull(this,'+JSON.stringify(it.filename)+')">'+(it.has_full?'重新转换整本':'转换整本')+'</button>';
    const openF=it.has_full?'<a class="primary" target="_blank" href="'+API+'/api/preview/file/'+encodeURIComponent(it.full_name)+'">打开整本</a>':'';
    return '<div class="card"><div class="ico">PDF</div><div class="meta"><div class="name">'+esc(it.filename)+'</div>'
      +'<div class="detail"><span class="lbl">预览</span><span>'+sz+'</span>'+stat(rp,'preview')+(rp.at?'<span>'+esc(rp.at)+'</span>':'')+'</div>'
      +'<div class="detail"><span class="lbl">整本</span>'+stat(rf,'full')+(rf.at?'<span>'+esc(rf.at)+'</span>':'')+'</div>'
      +'</div><div class="acts">'+prevBtns+openP+fullBtns+openF+'</div></div>';
  }).join('');
}
function genPreview(btn,fn){
  const start=+document.getElementById('start').value||10,pages=+document.getElementById('pages').value||4;
  btn.disabled=true;
  fetch(API+'/api/preview/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({filename:fn,start:start,pages:pages,mode:'preview'})})
  .then(r=>r.json()).then(d=>{
    if(d.ok){toast(d.dedup?('已在队列中：'+fn):('已开始生成预览（后台排队，前面还有 '+(d.ahead||0)+' 本）'));}
    else{toast('无法开始：'+(d.error||'未知错误'));btn.disabled=false;}
    load();
  }).catch(e=>{toast('请求失败：'+e);btn.disabled=false});
}
function genFull(btn,fn){
  btn.disabled=true;
  fetch(API+'/api/preview/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({filename:fn,mode:'full'})})
  .then(r=>r.json()).then(d=>{
    if(d.ok){toast(d.dedup?('已在队列中：'+fn):('已开始整本转换（后台排队，前面还有 '+(d.ahead||0)+' 本；整本较慢请耐心等）'));}
    else{toast('无法开始：'+(d.error||'未知错误'));btn.disabled=false;}
    load();
  }).catch(e=>{toast('请求失败：'+e);btn.disabled=false});
}
load();
</script></body></html>"""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        try:
            sys.stderr.write("[preview] " + (fmt % args) + "\n")
        except Exception:
            pass

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")

    def _json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self._cors()
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path == "/api/health":
            ok, err = pdf_convert.available()
            return self._json(200, {"ok": ok, "error": err, "port": PORT,
                                    "data_dir": DATA_DIR, "queue": queue_info()})
        if path == "/api/previews":
            ok, err = pdf_convert.available()
            return self._json(200, {"items": list_pdfs(), "queue": queue_info(),
                                    "deps": {"ok": ok, "error": err}})
        if path == "/api/queue":
            return self._json(200, queue_info())
        if path.startswith("/api/preview/file/"):
            name = _safe_name(urllib.parse.unquote(path[len("/api/preview/file/"):]))
            if not name or not name.lower().endswith(".epub"):
                return self._json(400, {"error": "bad file"})
            fp = os.path.join(DATA_DIR, name)
            if not os.path.isfile(fp):
                return self._json(404, {"error": "not found"})
            data = open(fp, "rb").read()
            self.send_response(200)
            self.send_header("Content-Type", "application/epub+zip")
            self.send_header("Content-Disposition", 'inline; filename="%s"' % name)
            self.send_header("Content-Length", str(len(data)))
            self._cors()
            self.end_headers()
            self.wfile.write(data)
            return
        if path in ("/", "/index.html"):
            data = ADMIN_HTML.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self._cors()
            self.end_headers()
            self.wfile.write(data)
            return
        return self._json(404, {"error": "not found"})

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in ("/api/preview/generate", "/api/convert/generate"):
            n = int(self.headers.get("Content-Length") or 0)
            try:
                body = json.loads(self.rfile.read(n).decode("utf-8")) if n else {}
            except Exception:
                body = {}
            mode = "full" if parsed.path == "/api/convert/generate" else body.get("mode", "preview")
            res = enqueue(body.get("filename"), body.get("start", DEFAULT_START),
                          body.get("pages", DEFAULT_PAGES), mode=mode)
            return self._json(200, res)
        return self._json(404, {"error": "not found"})


if __name__ == "__main__":
    # 启动时清理上次遗留的 queued/running 记录（进程重启会中断在跑的任务）
    try:
        with _lock:
            recs = _load_records()
            changed = False
            for k, v in recs.items():
                if isinstance(v, dict) and v.get("status") in ("queued", "running"):
                    v["status"] = "error"
                    v["error"] = "服务重启，转换被中断，请重新生成"
                    changed = True
            if changed:
                _save_records(recs)
    except Exception:
        pass

    _start_worker()
    ok, err = pdf_convert.available()
    print("PDF convert service on %d, DATA_DIR=%s, deps=%s %s"
          % (PORT, DATA_DIR, ok, err), flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
