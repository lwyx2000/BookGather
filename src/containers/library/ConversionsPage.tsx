import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import PageShell from "./PageShell";
import { formatSize } from "../../services/libraryApi";
import { isAdminUser } from "../../services/auth";

/** PDF 转换服务（宿主 8119）与书库服务 8102 同机，不同端口 */
export function previewBase() {
  const host = window.location.hostname || "";
  if (!host || host === "localhost" || host === "127.0.0.1") {
    return "http://192.168.3.53:8119";
  }
  return `${window.location.protocol}//${host}:8119`;
}

export interface ConvertRecord {
  status?: "queued" | "running" | "done" | "error" | string;
  kind?: "preview" | "full" | string;
  at?: string;
  mode?: string;
  pages_done?: number;
  page_range?: [number, number];
  text_pages?: number;
  image_pages?: number;
  size?: number;
  epub?: string;
  start?: number;
  pages?: number;
  progress?: { done?: number; total?: number; page?: number };
  error?: string;
}

export interface PreviewItem {
  filename: string;
  size: number;
  preview_name: string;
  has_preview: boolean;
  preview_size: number;
  record: ConvertRecord | null;
  full_name: string;
  has_full: boolean;
  full_size: number;
  full_record: ConvertRecord | null;
}

export interface ConvertQueue {
  active: string | null;
  active_mode: string | null;
  pending: any[];
  pending_names: string[];
}

interface PreviewResponse {
  items: PreviewItem[];
  queue?: ConvertQueue;
  deps?: { ok?: boolean; error?: string };
}

function statusText(rec: ConvertRecord | null, kind: "preview" | "full") {
  if (!rec || !rec.status) return kind === "full" ? "未转换整本" : "未生成预览";
  if (rec.status === "running") {
    const done = rec.progress?.done || 0;
    const total = rec.progress?.total || rec.pages || 0;
    return `${kind === "full" ? "整本转换中" : "转换中"} ${done}${
      total ? `/${total}` : ""
    } 页`;
  }
  if (rec.status === "queued") return "排队中";
  if (rec.status === "done") {
    return `${kind === "full" ? "已整本转换" : "已生成"} · ${
      rec.pages_done || 0
    } 页 · ${formatSize(rec.size)}`;
  }
  if (rec.status === "error") return `失败：${rec.error || "未知错误"}`;
  return rec.status;
}

function statusClass(rec: ConvertRecord | null) {
  if (!rec || !rec.status) return "sj-conv-tag wait";
  if (rec.status === "done") return "sj-conv-tag ok";
  if (rec.status === "error") return "sj-conv-tag err";
  if (rec.status === "running") return "sj-conv-tag run";
  return "sj-conv-tag wait";
}

export default function ConversionsPage() {
  const [items, setItems] = useState<PreviewItem[]>([]);
  const [queue, setQueue] = useState<ConvertQueue | null>(null);
  const [deps, setDeps] = useState<{ ok?: boolean; error?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const timerRef = useRef<any>(null);
  const aliveRef = useRef(true);
  const admin = isAdminUser();

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`${previewBase()}/api/previews`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as PreviewResponse;
      if (!aliveRef.current) return;
      setItems(data.items || []);
      setQueue(data.queue || null);
      setDeps(data.deps || null);
      setError("");
    } catch (e) {
      if (!aliveRef.current) return;
      setError("无法连接转换服务（8119），请确认服务已启动");
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    load(false);
    return () => {
      aliveRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [load]);

  const busy =
    !!queue?.active || (queue?.pending && queue.pending.length > 0);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => load(true), busy ? 1500 : 8000);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [items, queue, busy, load]);

  const start = async (item: PreviewItem, kind: "preview" | "full") => {
    if (pending[item.filename]) return;
    setPending((p) => ({ ...p, [item.filename]: true }));
    try {
      const res = await fetch(`${previewBase()}/api/preview/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          kind === "full"
            ? { filename: item.filename, mode: "full" }
            : { filename: item.filename, start: 10, pages: 4, mode: "preview" }
        ),
      });
      const data = await res.json();
      if (data?.ok) {
        const ahead = Number(data.ahead || 0);
        const label = kind === "full" ? "整本转换" : "预览生成";
        toast.success(
          data.dedup
            ? "这本书已经在转换队列里了"
            : `已开始${label}${
                ahead > 0 ? `（前面还有 ${ahead} 本，串行处理）` : "（马上开始）"
              }`
        );
        load(true);
      } else {
        toast.error(`无法开始：${data?.error || "未知错误"}`);
      }
    } catch (e) {
      toast.error("请求失败，请确认转换服务（8119）可用");
    } finally {
      setPending((p) => {
        const next = { ...p };
        delete next[item.filename];
        return next;
      });
    }
  };

  const queueText = useMemo(() => {
    if (!queue) return "读取中…";
    const pend = queue.pending || [];
    if (queue.active) {
      const mode = queue.active_mode === "full" ? "整本转换" : "生成预览";
      return `正在${mode}：${queue.active}${
        pend.length ? `，后面排队 ${pend.length} 本` : ""
      }（串行，一次一本）`;
    }
    if (pend.length) return `排队中 ${pend.length} 本（串行，一次一本）`;
    return "队列空闲";
  }, [queue]);

  if (!admin) {
    return (
      <PageShell title="转换记录">
        <div className="sj-empty">
          <h3>需要管理员权限</h3>
          <p>转换记录只对管理员开放。</p>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="转换记录"
      sub={
        <>
          <i className={error ? "sj-dot off" : "sj-dot on"} />
          {error ? "转换服务未连接" : deps && deps.ok === false ? "转换依赖缺失" : "预览 / 整本转换队列"}
        </>
      }
      actions={
        <button className="sj-btn ghost" onClick={() => load(false)}>
          刷新
        </button>
      }
    >
      <div className="sj-conv-queue">
        <i className={busy ? "sj-dot on" : "sj-dot"} />
        <span>{queueText}</span>
        <span className="sj-conv-queue-hint">
          预览只转第 10–13 页；整本转换较慢，转完后 EPUB 会出现在书单里。
        </span>
      </div>

      {loading && !items.length ? (
        <div className="sj-loading">
          <i className="sj-spinner" />
          正在读取转换记录…
        </div>
      ) : error && !items.length ? (
        <div className="sj-empty">
          <h3>暂时读不到转换记录</h3>
          <p>{error}</p>
          <button className="sj-btn primary" onClick={() => load(false)}>
            重试
          </button>
        </div>
      ) : !items.length ? (
        <div className="sj-empty">
          <h3>书库里还没有 PDF</h3>
          <p>导入 PDF 后，可以在这里生成 EPUB 预览或转换整本。</p>
        </div>
      ) : (
        <div className="sj-conv-list">
          {items.map((item) => {
            const busyPreview =
              item.record?.status === "running" ||
              item.record?.status === "queued";
            const busyFull =
              item.full_record?.status === "running" ||
              item.full_record?.status === "queued";
            const isPending = !!pending[item.filename];
            return (
              <div className="sj-conv-card" key={item.filename}>
                <div className="sj-conv-ico">PDF</div>
                <div className="sj-conv-meta">
                  <div className="sj-conv-name" title={item.filename}>
                    {item.filename.replace(/^\d+-[a-z0-9]+-/i, "")}
                  </div>
                  <div className="sj-conv-file">{item.filename}</div>
                  <div className="sj-conv-row">
                    <span className="sj-conv-lbl">预览</span>
                    <span className={statusClass(item.record)}>
                      {statusText(item.record, "preview")}
                    </span>
                    {item.has_preview ? (
                      <span className="sj-conv-size">
                        EPUB {formatSize(item.preview_size)}
                      </span>
                    ) : null}
                    {item.record?.at ? (
                      <span className="sj-conv-at">{item.record.at}</span>
                    ) : null}
                  </div>
                  <div className="sj-conv-row">
                    <span className="sj-conv-lbl">整本</span>
                    <span className={statusClass(item.full_record)}>
                      {statusText(item.full_record, "full")}
                    </span>
                    {item.has_full ? (
                      <span className="sj-conv-size">
                        EPUB {formatSize(item.full_size)}
                      </span>
                    ) : null}
                    {item.full_record?.at ? (
                      <span className="sj-conv-at">{item.full_record.at}</span>
                    ) : null}
                  </div>
                  <div className="sj-conv-size-line">
                    原文件 {formatSize(item.size)}
                  </div>
                </div>
                <div className="sj-conv-actions">
                  <button
                    className="sj-btn sm"
                    disabled={isPending || busyPreview}
                    onClick={() => start(item, "preview")}
                  >
                    {busyPreview
                      ? "预览转换中…"
                      : item.has_preview
                      ? "重新生成预览"
                      : "生成预览"}
                  </button>
                  {item.has_preview ? (
                    <a
                      className="sj-btn sm primary"
                      href={`${previewBase()}/api/preview/file/${encodeURIComponent(
                        item.preview_name
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      打开预览
                    </a>
                  ) : null}
                  <button
                    className="sj-btn sm"
                    disabled={isPending || busyFull}
                    onClick={() => start(item, "full")}
                  >
                    {busyFull
                      ? "整本转换中…"
                      : item.has_full
                      ? "重新转换整本"
                      : "转换整本"}
                  </button>
                  {item.has_full ? (
                    <a
                      className="sj-btn sm primary"
                      href={`${previewBase()}/api/preview/file/${encodeURIComponent(
                        item.full_name
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      打开整本
                    </a>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </PageShell>
  );
}
