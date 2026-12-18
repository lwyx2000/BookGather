import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// Single source of truth for the app version: package.json.
// build.gradle reads the same file, so the APK and the in-app check agree.
const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
)

export default defineConfig({
  plugins: [vue()],
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_VERSION_CODE__: JSON.stringify(pkg.androidVersionCode || 1)
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // 兼容版要跑在老设备（Android 6 起）上，系统 WebView 可能很旧：
    // 语法降到 ES2015，去掉可选链/空值合并（Chrome 80+ 才有），
    // 避免旧 WebView 解析失败导致白屏。
    target: 'es2015',
    cssTarget: 'chrome61',
  },
  server: { host: '0.0.0.0', port: 5174 }
})
