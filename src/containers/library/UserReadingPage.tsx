import React, { useCallback, useEffect, useState } from "react";
import PageShell from "./PageShell";
import ReadingDetail from "./ReadingDetail";
import { formatDuration, formatRelative } from "./readingFormat";
import { isAdminUser } from "../../services/auth";
import {
  getUsersReading,
  getUserReading,
  ReadingSummary,
  UserReadingDetail,
} from "../../services/libraryApi";

export default function UserReadingPage() {
  const admin = isAdminUser();
  const [users, setUsers] = useState<ReadingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<UserReadingDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await getUsersReading();
      setUsers(res.users || []);
      setError("");
    } catch (e) {
      setError((e as any)?.message || "无法读取阅读记录");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (uid: string) => {
    if (!uid) return;
    setDetailLoading(true);
    try {
      const data = await getUserReading(uid);
      setDetail(data);
    } catch (e) {
      setError((e as any)?.message || "读取用户明细失败");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (admin) load(false);
    else setLoading(false);
  }, [admin, load]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);

  const refreshAll = () => {
    load(true);
    if (selectedId) loadDetail(selectedId);
  };

  if (!admin) {
    return (
      <PageShell title="阅读记录">
        <div className="sj-empty">
          <h3>需要管理员权限</h3>
          <p>只有管理员可以查看全员阅读记录。</p>
        </div>
      </PageShell>
    );
  }

  const selectedSummary = users.find((u) => u.user.id === selectedId);

  return (
    <PageShell
      title={selectedId ? "用户阅读明细" : "阅读记录"}
      sub={
        <>
          <i className={error ? "sj-dot off" : "sj-dot on"} />
          {error
            ? "读取失败"
            : selectedId
            ? `${selectedSummary?.user.display_name || selectedSummary?.user.username || ""} 的阅读情况`
            : `共 ${users.length} 个账号`}
        </>
      }
      actions={
        <>
          {selectedId ? (
            <button className="sj-btn" onClick={() => setSelectedId("")}>
              返回全员列表
            </button>
          ) : null}
          <button className="sj-btn ghost" onClick={refreshAll}>
            刷新
          </button>
        </>
      }
    >
      {selectedId ? (
        detailLoading && !detail ? (
          <div className="sj-loading">
            <i className="sj-spinner" />
            正在读取阅读明细…
          </div>
        ) : detail ? (
          <>
            <div className="sj-user-summary">
              <div>
                <strong>{detail.user.display_name || detail.user.username}</strong>
                <span>
                  {detail.user.username} ·{" "}
                  {detail.user.role === "admin" ? "管理员" : "普通用户"}
                </span>
              </div>
              <div className="sj-user-summary-meta">
                可读 {detail.assigned_count} 本 · 累计{" "}
                {formatDuration(detail.total_seconds)} · 最近阅读{" "}
                {formatRelative(detail.last_read_at)}
              </div>
            </div>
            <ReadingDetail data={detail} />
          </>
        ) : (
          <div className="sj-empty">
            <h3>没有读到这个用户的记录</h3>
          </div>
        )
      ) : loading ? (
        <div className="sj-loading">
          <i className="sj-spinner" />
          正在统计阅读记录…
        </div>
      ) : error ? (
        <div className="sj-empty">
          <h3>读不到阅读记录</h3>
          <p>{error}</p>
          <button className="sj-btn primary" onClick={() => load(false)}>
            重试
          </button>
        </div>
      ) : (
        <div className="sj-table-wrap">
          <table className="sj-table sj-clickable">
            <thead>
              <tr>
                <th>用户</th>
                <th>角色</th>
                <th>可读藏书</th>
                <th>读过的书</th>
                <th>已读完</th>
                <th>今日</th>
                <th>近 7 天</th>
                <th>累计时长</th>
                <th>最近阅读</th>
              </tr>
            </thead>
            <tbody>
              {users.map((row) => (
                <tr
                  key={row.user.id}
                  onClick={() => setSelectedId(row.user.id)}
                  title="点击查看该用户的阅读明细"
                >
                  <td>
                    <strong>{row.user.display_name || row.user.username}</strong>
                    <div className="sj-table-sub">{row.user.username}</div>
                  </td>
                  <td>
                    <span
                      className={
                        row.user.role === "admin"
                          ? "sj-role-tag admin"
                          : "sj-role-tag"
                      }
                    >
                      {row.user.role === "admin" ? "管理员" : "普通用户"}
                    </span>
                  </td>
                  <td>{row.assigned_count}</td>
                  <td>{row.reading_books}</td>
                  <td>{row.finished}</td>
                  <td>{formatDuration(row.today_seconds)}</td>
                  <td>{formatDuration(row.week_seconds)}</td>
                  <td>{formatDuration(row.total_seconds)}</td>
                  <td>{formatRelative(row.last_read_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PageShell>
  );
}
