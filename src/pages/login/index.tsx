import React, { useEffect, useState } from "react";
import { useHistory } from "react-router-dom";
import { login } from "../../services/libraryApi";
import { getAuthToken, setAuth } from "../../services/auth";
import "./login.css";

/**
 * 拾卷账号登录页：账号密码由书库服务（8102）校验，
 * 默认管理员 sos / qwe123，登录成功后进入书房。
 */
const AuthLogin: React.FC = () => {
  const history = useHistory();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.body.classList.add("sj-focus");
    if (getAuthToken()) history.replace("/manager/ebooks");
    return () => document.body.classList.remove("sj-focus");
  }, [history]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const name = username.trim();
    if (!name || !password) {
      setError("请输入账号和密码");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await login(name, password);
      if (!res.token || !res.user) throw new Error("登录失败");
      setAuth(res.token, res.user);
      history.replace("/manager/ebooks");
    } catch (err) {
      setError(err?.message || "登录失败，请稍后再试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sj-auth-page">
      <form className="sj-auth-card" onSubmit={submit}>
        <div className="sj-auth-brand">
          <span className="sj-auth-mark">拾</span>
          <div>
            <h1>拾卷</h1>
            <p>个人书房 · 登录</p>
          </div>
        </div>
        <label className="sj-auth-field">
          <span>账号</span>
          <input
            className="sj-auth-input"
            value={username}
            autoFocus
            autoComplete="username"
            placeholder="请输入账号"
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <label className="sj-auth-field">
          <span>密码</span>
          <input
            className="sj-auth-input"
            type="password"
            value={password}
            autoComplete="current-password"
            placeholder="请输入密码"
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error ? <div className="sj-auth-error">{error}</div> : null}
        <button className="sj-auth-submit" type="submit" disabled={submitting}>
          {submitting ? "正在登录…" : "登录"}
        </button>
        <p className="sj-auth-hint">
          首次使用可用默认管理员账号 <code>sos</code>，密码 <code>qwe123</code>，
          登录后请到「我的」修改密码。
        </p>
      </form>
    </div>
  );
};

export default AuthLogin;
