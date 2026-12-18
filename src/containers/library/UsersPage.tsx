import React, { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import PageShell from "./PageShell";
import { isAdminUser } from "../../services/auth";
import {
  createUser,
  deleteUser,
  listBooks,
  listUsers,
  setUserAssignments,
  updateUser,
  ServerBook,
  UserItem,
} from "../../services/libraryApi";
import { formatDateTime } from "./readingFormat";

type EditState =
  | { mode: "new" }
  | { mode: "edit"; user: UserItem }
  | null;

export default function UsersPage() {
  const admin = isAdminUser();
  const [users, setUsers] = useState<UserItem[]>([]);
  const [books, setBooks] = useState<ServerBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<EditState>(null);
  const [assigning, setAssigning] = useState<UserItem | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [uRes, bRes] = await Promise.all([listUsers(), listBooks("all")]);
      setUsers(uRes.users || []);
      // 分配列表只列电子书：实体书没有可读文件，分配给普通用户也没意义
      setBooks((bRes || []).filter((b) => !b.deleted && b.type !== "physical"));
      setError("");
    } catch (e) {
      setError((e as any)?.message || "无法读取用户列表");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (admin) load(false);
    else setLoading(false);
  }, [admin, load]);

  const seriesList = useMemo(() => {
    const set = new Set<string>();
    books.forEach((b) => {
      const s = (b.series || "").trim();
      if (s) set.add(s);
    });
    return [...set].sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));
  }, [books]);

  const handleDelete = async (u: UserItem) => {
    if (
      !window.confirm(
        `确定删除用户「${u.display_name || u.username}」吗？其分配与阅读记录会一并删除。`
      )
    )
      return;
    try {
      await deleteUser(u.id);
      toast.success("已删除用户");
      load(true);
    } catch (e) {
      toast.error((e as any)?.message || "删除失败");
    }
  };

  const toggleDisabled = async (u: UserItem) => {
    try {
      await updateUser(u.id, { disabled: !u.disabled });
      toast.success(u.disabled ? "已启用账号" : "已停用账号");
      load(true);
    } catch (e) {
      toast.error((e as any)?.message || "操作失败");
    }
  };

  if (!admin) {
    return (
      <PageShell title="用户管理">
        <div className="sj-empty">
          <h3>需要管理员权限</h3>
          <p>只有管理员可以管理账号与图书分配。</p>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell
      title="用户管理"
      sub={
        <>
          <i className={error ? "sj-dot off" : "sj-dot on"} />
          {error ? "读取失败" : `共 ${users.length} 个账号`}
        </>
      }
      actions={
        <>
          <button className="sj-btn primary" onClick={() => setEditing({ mode: "new" })}>
            新建用户
          </button>
          <button className="sj-btn ghost" onClick={() => load(false)}>
            刷新
          </button>
        </>
      }
    >
      {loading ? (
        <div className="sj-loading">
          <i className="sj-spinner" />
          正在读取用户…
        </div>
      ) : error ? (
        <div className="sj-empty">
          <h3>读不到用户列表</h3>
          <p>{error}</p>
          <button className="sj-btn primary" onClick={() => load(false)}>
            重试
          </button>
        </div>
      ) : (
        <div className="sj-table-wrap">
          <table className="sj-table">
            <thead>
              <tr>
                <th>账号</th>
                <th>显示名</th>
                <th>角色</th>
                <th>状态</th>
                <th>图书分配</th>
                <th>创建时间</th>
                <th style={{ textAlign: "right" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const a = u.assignments || { book_ids: [], series: [] };
                const roleLabel = u.role === "admin" ? "管理员" : "普通用户";
                const disabled = !!u.disabled;
                return (
                  <tr key={u.id} className={disabled ? "is-disabled" : ""}>
                    <td>
                      <strong>{u.username}</strong>
                    </td>
                    <td>{u.display_name || u.username}</td>
                    <td>
                      <span
                        className={
                          u.role === "admin"
                            ? "sj-role-tag admin"
                            : "sj-role-tag"
                        }
                      >
                        {roleLabel}
                      </span>
                    </td>
                    <td>
                      <span
                        className={
                          disabled ? "sj-state-tag off" : "sj-state-tag on"
                        }
                      >
                        {disabled ? "已停用" : "正常"}
                      </span>
                    </td>
                    <td>
                      {u.role === "admin"
                        ? "全部图书"
                        : `${a.book_ids.length} 本${
                            a.series.length
                              ? ` · ${a.series.length} 个系列`
                              : ""
                          }`}
                    </td>
                    <td>{formatDateTime(u.created_at)}</td>
                    <td>
                      <div className="sj-row-actions">
                        <button
                          className="sj-btn sm"
                          onClick={() => setAssigning(u)}
                        >
                          分配图书
                        </button>
                        <button
                          className="sj-btn sm"
                          onClick={() => setEditing({ mode: "edit", user: u })}
                        >
                          编辑
                        </button>
                        <button
                          className="sj-btn sm ghost"
                          onClick={() => toggleDisabled(u)}
                        >
                          {disabled ? "启用" : "停用"}
                        </button>
                        <button
                          className="sj-btn sm danger"
                          onClick={() => handleDelete(u)}
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing ? (
        <UserEditDialog
          key={editing.mode === "edit" ? editing.user.id : "new"}
          state={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load(true);
          }}
        />
      ) : null}

      {assigning ? (
        <AssignDialog
          user={assigning}
          books={books}
          seriesList={seriesList}
          onClose={() => setAssigning(null)}
          onSaved={() => {
            setAssigning(null);
            load(true);
          }}
        />
      ) : null}
    </PageShell>
  );
}

function UserEditDialog({
  state,
  onClose,
  onSaved,
}: {
  state: Exclude<EditState, null>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const user = state.mode === "edit" ? state.user : null;
  const isEdit = !!user;
  const [username, setUsername] = useState(user?.username || "");
  const [displayName, setDisplayName] = useState(user?.display_name || "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState(user?.role || "user");
  const [disabled, setDisabled] = useState(!!user?.disabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    if (saving) return;
    setError("");
    if (!isEdit) {
      if (!username.trim()) return setError("请输入账号");
      if (password.length < 4) return setError("密码至少 4 位");
    } else if (password && password.length < 4) {
      return setError("新密码至少 4 位");
    }
    setSaving(true);
    try {
      if (!isEdit) {
        await createUser({
          username: username.trim(),
          display_name: displayName.trim(),
          password,
          role,
        });
        toast.success("已创建用户");
      } else if (user) {
        await updateUser(user.id, {
          display_name: displayName.trim(),
          role,
          disabled,
          ...(password ? { password } : {}),
        });
        toast.success("已保存修改");
      }
      onSaved();
    } catch (e) {
      setError((e as any)?.message || "保存失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="sj-mask" onClick={onClose}>
      <div className="sj-dialog" onClick={(e) => e.stopPropagation()}>
        <h3>{isEdit ? `编辑用户 · ${user?.username}` : "新建用户"}</h3>
        <p className="sj-hint">
          {isEdit
            ? "可修改显示名、角色、启停状态；密码留空表示不修改。"
            : "新账号可直接用于 PC 与手机 App 登录。"}
        </p>
        <div className="sj-form">
          {!isEdit ? (
            <label className="sj-field-col">
              <span>账号</span>
              <input
                className="sj-input"
                value={username}
                autoFocus
                onChange={(e) => setUsername(e.target.value)}
                placeholder="登录名，如 zhangsan"
              />
            </label>
          ) : null}
          <label className="sj-field-col">
            <span>显示名</span>
            <input
              className="sj-input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="选填，默认与账号相同"
            />
          </label>
          <label className="sj-field-col">
            <span>{isEdit ? "重置密码（留空不改）" : "密码"}</span>
            <input
              className="sj-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 4 位"
            />
          </label>
          <label className="sj-field-col">
            <span>角色</span>
            <select
              className="sj-input"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="user">普通用户（只能阅读被分配的书）</option>
              <option value="admin">管理员（可管理书库、用户与分配）</option>
            </select>
          </label>
          {isEdit ? (
            <label className="sj-check-row">
              <input
                type="checkbox"
                checked={disabled}
                onChange={(e) => setDisabled(e.target.checked)}
              />
              停用该账号（无法登录，已登录的会话会失效）
            </label>
          ) : null}
        </div>
        {error ? <div className="sj-form-error">{error}</div> : null}
        <div className="sj-dialog-foot">
          <button className="sj-btn ghost" onClick={onClose}>
            取消
          </button>
          <button className="sj-btn primary" disabled={saving} onClick={save}>
            {saving ? "保存中…" : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AssignDialog({
  user,
  books,
  seriesList,
  onClose,
  onSaved,
}: {
  user: UserItem;
  books: ServerBook[];
  seriesList: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const initial = user.assignments || { book_ids: [], series: [] };
  const [bookIds, setBookIds] = useState<string[]>(initial.book_ids || []);
  const [series, setSeries] = useState<string[]>(initial.series || []);
  const [query, setQuery] = useState("");
  const [seriesInput, setSeriesInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const allSeries = useMemo(() => {
    const set = new Set<string>(seriesList);
    series.forEach((s) => set.add(s));
    return [...set];
  }, [seriesList, series]);

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return books;
    return books.filter((b) =>
      [b.title, b.author, b.series, b.filename]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [books, query]);

  const toggleBook = (id: string) =>
    setBookIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  const toggleSeries = (name: string) =>
    setSeries((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );

  const addSeries = (raw: string) => {
    const names = raw
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!names.length) return;
    setSeries((prev) => [...new Set([...prev, ...names])]);
    setSeriesInput("");
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await setUserAssignments(user.id, { book_ids: bookIds, series });
      toast.success("已保存图书分配");
      onSaved();
    } catch (e) {
      setError((e as any)?.message || "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const allChecked =
    filteredBooks.length > 0 &&
    filteredBooks.every((b) => bookIds.includes(b.id));

  return (
    <div className="sj-mask" onClick={onClose}>
      <div className="sj-dialog sj-assign-dialog" onClick={(e) => e.stopPropagation()}>
        <h3>分配图书 · {user.display_name || user.username}</h3>
        <p className="sj-hint">
          普通用户只能看到并阅读下面勾选的书，以及勾选系列里的全部书。
        </p>

        <div className="sj-assign-section">
          <div className="sj-assign-head">
            <strong>按系列分配</strong>
            <span>同一系列的书全部可读（含以后加入该系列的新书）</span>
          </div>
          <div className="sj-assign-chips">
            {allSeries.length ? (
              allSeries.map((name) => (
                <button
                  key={name}
                  className={
                    series.includes(name) ? "sj-chip is-on" : "sj-chip"
                  }
                  onClick={() => toggleSeries(name)}
                >
                  {name}
                </button>
              ))
            ) : (
              <span className="sj-hint">书库里还没有系列</span>
            )}
          </div>
          <div className="sj-assign-add">
            <input
              className="sj-input"
              value={seriesInput}
              onChange={(e) => setSeriesInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addSeries(seriesInput);
                }
              }}
              placeholder="输入系列名后回车添加（可逗号分隔多个）"
            />
            <button
              className="sj-btn sm"
              onClick={() => addSeries(seriesInput)}
              disabled={!seriesInput.trim()}
            >
              添加系列
            </button>
          </div>
        </div>

        <div className="sj-assign-section">
          <div className="sj-assign-head">
            <strong>按书分配</strong>
            <span>
              已选 {bookIds.length} 本 / 共 {books.length} 本
            </span>
          </div>
          <div className="sj-assign-toolbar">
            <input
              className="sj-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索书名、作者、系列"
            />
            <button
              className="sj-btn sm"
              onClick={() =>
                setBookIds((prev) => {
                  const ids = filteredBooks.map((b) => b.id);
                  if (allChecked) return prev.filter((x) => !ids.includes(x));
                  return [...new Set([...prev, ...ids])];
                })
              }
            >
              {allChecked ? "取消本页全选" : "全选筛选结果"}
            </button>
            <button
              className="sj-btn sm ghost"
              onClick={() => {
                setBookIds([]);
                setSeries([]);
              }}
            >
              清空分配
            </button>
          </div>
          <div className="sj-assign-books">
            {filteredBooks.length ? (
              filteredBooks.map((b) => {
                const bySeries = b.series && series.includes(b.series);
                return (
                  <label
                    key={b.id}
                    className={
                      bookIds.includes(b.id) || bySeries
                        ? "sj-assign-book checked"
                        : "sj-assign-book"
                    }
                  >
                    <input
                      type="checkbox"
                      checked={bookIds.includes(b.id) || !!bySeries}
                      onChange={() => toggleBook(b.id)}
                    />
                    <span className="sj-assign-book-title">{b.title}</span>
                    <span className="sj-assign-book-meta">
                      {b.author || "—"}
                      {b.series ? ` · ${b.series}` : ""}
                      {bySeries ? " · 已含在系列" : ""}
                    </span>
                  </label>
                );
              })
            ) : (
              <div className="sj-hint">没有匹配的书</div>
            )}
          </div>
        </div>

        {error ? <div className="sj-form-error">{error}</div> : null}
        <div className="sj-dialog-foot">
          <button className="sj-btn ghost" onClick={onClose}>
            取消
          </button>
          <button className="sj-btn primary" disabled={saving} onClick={save}>
            {saving ? "保存中…" : "保存分配"}
          </button>
        </div>
      </div>
    </div>
  );
}
