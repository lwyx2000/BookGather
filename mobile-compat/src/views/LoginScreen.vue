<script setup>
import { ref } from 'vue'
import { api, setAuth, getRemember, saveRemember, clearRemember } from '../api'
import { haptic } from '../haptics'
import brandLogo from '../assets/logo-shijuan.png'

const emit = defineEmits(['done'])

const username = ref(getRemember()?.username || '')
const password = ref('')
const remember = ref(true)
const error = ref('')
const submitting = ref(false)

async function submit() {
  if (submitting.value) return
  const name = username.value.trim()
  if (!name || !password.value) {
    error.value = '请输入账号和密码'
    return
  }
  submitting.value = true
  error.value = ''
  try {
    const res = await api.login(name, password.value)
    if (!res || !res.token || !res.user) throw new Error('登录失败')
    setAuth(res.token, res.user)
    if (remember.value) saveRemember(name, password.value)
    else clearRemember()
    haptic(10)
    emit('done', res.user)
  } catch (e) {
    error.value = e?.message || '登录失败，请检查网络或账号密码'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="login-screen">
    <div class="login-card">
      <div class="login-brand">
        <div class="login-mark"><img :src="brandLogo" alt="拾卷" /></div>
        <div>
          <h1>拾卷</h1>
          <p>个人书房 · 登录</p>
        </div>
      </div>
      <label class="login-field">
        <span>账号</span>
        <input v-model="username" autocapitalize="off" autocomplete="username" placeholder="请输入账号" />
      </label>
      <label class="login-field">
        <span>密码</span>
        <input v-model="password" type="password" autocomplete="current-password" placeholder="请输入密码" @keyup.enter="submit" />
      </label>
      <label class="login-remember">
        <input type="checkbox" v-model="remember" />
        <span>记住账号（15 天内自动登录）</span>
      </label>
      <p v-if="error" class="login-error">{{ error }}</p>
      <button class="login-submit" :disabled="submitting" @click="submit">
        {{ submitting ? '正在登录…' : '登录' }}
      </button>
      <p class="login-hint">账号由管理员分配，忘记密码请联系管理员。</p>
    </div>
  </div>
</template>

<style scoped>
.login-screen {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--paper, #f6f1e6);
  color: var(--ink, #3e382f);
}
.login-card {
  width: 100%;
  max-width: 360px;
  background: var(--paper-raised, #fdfaf3);
  border: 1px solid var(--line, rgba(31, 28, 23, 0.12));
  border-radius: 20px;
  padding: 30px 24px 22px;
  box-shadow: var(--shadow-lg, 0 24px 64px rgba(58, 44, 26, 0.18));
  box-sizing: border-box;
}
.login-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 22px;
}
.login-mark {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  overflow: hidden;
  flex: none;
  background: #fdfaf3;
  display: flex;
  align-items: center;
  justify-content: center;
}
.login-mark img { width: 100%; height: 100%; object-fit: cover; }
.login-brand h1 { margin: 0; font-size: 21px; letter-spacing: 0.06em; }
.login-brand p { margin: 3px 0 0; font-size: 12px; color: var(--muted, #7a7264); }
.login-field { display: block; margin-bottom: 14px; }
.login-field > span { display: block; font-size: 13px; color: var(--muted, #7a7264); margin-bottom: 6px; }
.login-field input {
  width: 100%;
  height: 44px;
  border: 1px solid var(--line-strong, rgba(31, 28, 23, 0.18));
  border-radius: 11px;
  background: var(--surface, #fff);
  color: var(--ink-strong, #1c1a16);
  padding: 0 12px;
  font-size: 16px;
  outline: none;
  box-sizing: border-box;
}
.login-field input:focus { border-color: var(--accent, #9d5327); box-shadow: 0 0 0 3px rgba(157, 83, 39, 0.12); }
.login-remember {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: -2px 0 14px;
  font-size: 13px;
  color: var(--muted, #7a7264);
  user-select: none;
}
.login-remember input { width: 16px; height: 16px; accent-color: var(--accent, #9d5327); }
.login-error { margin: -4px 0 12px; font-size: 13px; color: var(--danger, #932c1c); }
.login-submit {
  width: 100%;
  height: 46px;
  border: 0;
  border-radius: 12px;
  background: var(--accent, #9d5327);
  color: #fff;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
}
.login-submit:disabled { opacity: 0.55; }
.login-hint { margin: 16px 0 0; font-size: 12px; line-height: 1.7; color: var(--muted, #7a7264); }
.login-hint code { background: var(--bg-soft, #efe8d9); border-radius: 4px; padding: 1px 5px; font-size: 12px; }
</style>
