import React from "react";
import type { UserReadingDetail } from "../../services/libraryApi";
import { formatDateTime, formatDuration, formatRelative } from "./readingFormat";

interface Props {
  data: UserReadingDetail;
  /** 紧凑模式：嵌在「我的」页卡片里时减少外边距 */
  compact?: boolean;
}

/** 阅读统计：时长概览 + 近 30 天趋势 + 逐本明细（我的 / 用户阅读记录共用） */
export default function ReadingDetail({ data, compact }: Props) {
  const trend = data.trend || [];
  const maxSec = Math.max(1, ...trend.map((t) => t.seconds || 0));
  const total = data.total_seconds || 0;
  const stats = [
    { label: "今日阅读", value: formatDuration(data.today_seconds) },
    { label: "近 7 天", value: formatDuration(data.week_seconds) },
    { label: "近 30 天", value: formatDuration(data.month_seconds) },
    { label: "累计阅读", value: formatDuration(total) },
    { label: "读过的书", value: `${data.reading_books || 0} 本` },
    { label: "已读完", value: `${data.finished || 0} 本` },
  ];

  return (
    <div className={compact ? "sj-reading-block compact" : "sj-reading-block"}>
      <div className="sj-read-stats">
        {stats.map((s) => (
          <div className="sj-read-stat" key={s.label}>
            <span>{s.label}</span>
            <strong>{s.value}</strong>
          </div>
        ))}
      </div>

      <div className="sj-read-meta">
        <span>
          可读藏书 <b>{data.assigned_count}</b> 本
        </span>
        <span>
          最近阅读 <b>{formatRelative(data.last_read_at)}</b>
        </span>
      </div>

      <div className="sj-read-trend">
        <div className="sj-read-trend-head">
          <h4>近 30 天阅读时长</h4>
          <span>每天按北京时间累计 · 最高 {formatDuration(maxSec)}</span>
        </div>
        <div className="sj-read-bars">
          {trend.map((t) => {
            const pct = t.seconds ? Math.max(4, Math.round((t.seconds / maxSec) * 100)) : 0;
            return (
              <i
                key={t.day}
                className={t.seconds ? "on" : ""}
                style={{ height: `${pct}%` }}
                title={`${t.day} · ${formatDuration(t.seconds)}`}
              />
            );
          })}
        </div>
      </div>

      {data.books && data.books.length ? (
        <div className="sj-read-books">
          <div className="sj-read-books-head">
            <h4>阅读明细</h4>
            <span>共 {data.books.length} 本</span>
          </div>
          <div className="sj-read-table-wrap">
            <table className="sj-read-table">
              <thead>
                <tr>
                  <th>书名</th>
                  <th>作者</th>
                  <th>进度</th>
                  <th>阅读时长</th>
                  <th>最近阅读</th>
                </tr>
              </thead>
              <tbody>
                {data.books.map((b) => (
                  <tr key={b.book_id}>
                    <td>
                      <div className="sj-read-book-title">{b.title}</div>
                      {b.series ? (
                        <div className="sj-read-book-sub">{b.series}</div>
                      ) : null}
                    </td>
                    <td>{b.author || "—"}</td>
                    <td>
                      {b.progress >= 99.5
                        ? "已读完"
                        : b.progress > 0
                        ? `${Math.round(b.progress * 10) / 10}%`
                        : "—"}
                    </td>
                    <td>{formatDuration(b.seconds)}</td>
                    <td title={formatDateTime(b.last_read_at)}>
                      {formatRelative(b.last_read_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="sj-read-empty">还没有阅读记录，打开一本书读一会儿就会出现在这里。</div>
      )}
    </div>
  );
}
