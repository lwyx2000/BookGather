<script setup>
/**
 * 普通用户的「阅读记录」页：只显示自己账号读过的书与时长。
 * 数据来自服务端 /api/me/reading（按登录令牌取当前用户），管理员的藏书汇总仍在 Summary.vue。
 */
import { ref, computed, onMounted } from 'vue'
import { api } from '../api'

const props = defineProps({
  books: { type: Array, default: () => [] }
})
const emit = defineEmits(['open'])

function openBook(record) {
  const full = props.books.find((b) => String(b.id) === String(record.book_id))
  emit('open', full || { id: record.book_id, title: record.title })
}

const loading = ref(true)
const error = ref('')
const data = ref(null)

function formatDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec || 0)))
  if (!s) return '0 分钟'
  if (s < 60) return s + ' 秒'
  const m = Math.floor(s / 60)
  if (m < 60) return m + ' 分钟'
  const h = Math.floor(m / 60)
  const rm = m % 60
  if (h < 24) return rm ? h + ' 小时 ' + rm + ' 分' : h + ' 小时'
  return Math.floor(h / 24) + ' 天 ' + (h % 24) + ' 小时'
}

function shortDate(iso) {
  const s = String(iso || '')
  return s.length >= 10 ? s.slice(5, 10) : ''
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = await api.meReading()
  } catch (e) {
    error.value = e && e.message ? e.message : '读取失败'
  } finally {
    loading.value = false
  }
}

onMounted(load)
defineExpose({ reload: load })

const trend = computed(() => (data.value && data.value.trend) || [])
const maxSec = computed(() => Math.max(1, ...trend.value.map((t) => t.seconds || 0)))
const books = computed(() => (data.value && data.value.books) || [])

const stats = computed(() => {
  const d = data.value || {}
  return [
    { label: '今日阅读', value: formatDuration(d.today_seconds) },
    { label: '近 7 天', value: formatDuration(d.week_seconds) },
    { label: '近 30 天', value: formatDuration(d.month_seconds) },
    { label: '累计阅读', value: formatDuration(d.total_seconds) },
    { label: '读过的书', value: (d.reading_books || 0) + ' 本' },
    { label: '已读完', value: (d.finished || 0) + ' 本' }
  ]
})

const lastRead = computed(() => {
  const d = data.value || {}
  if (!d.last_read_at) return '尚未开始'
  return shortDate(d.last_read_at)
})

const progressText = (p) => {
  const n = Number(p || 0)
  if (n >= 99.5) return '已读完'
  if (n > 0) return Math.round(n * 10) / 10 + '%'
  return '刚刚开始'
}
</script>

<template>
  <div class="myread">
    <div v-if="loading" class="myread-state">正在读取阅读记录…</div>
    <div v-else-if="error" class="myread-state">
      <p>阅读记录暂时读不到：{{ error }}</p>
      <button class="myread-retry" @click="load">重试</button>
    </div>

    <template v-else>
      <section class="myread-hero">
        <span class="eyebrow">我的阅读</span>
        <div class="myread-lead">
          <span class="myread-total">{{ formatDuration((data && data.total_seconds) || 0) }}</span>
          <p class="muted">累计阅读 · 最近读过 {{ lastRead }}</p>
        </div>
        <div class="myread-kpi">
          <div v-for="s in stats" :key="s.label" class="myread-cell">
            <span>{{ s.label }}</span>
            <b>{{ s.value }}</b>
          </div>
        </div>
      </section>

      <h3>近 30 天阅读</h3>
      <div class="myread-trend">
        <i
          v-for="t in trend"
          :key="t.day"
          :class="t.seconds ? 'on' : ''"
          :style="{ height: t.seconds ? Math.max(6, Math.round((t.seconds / maxSec) * 100)) + '%' : '3%' }"
          :title="t.day + ' · ' + formatDuration(t.seconds)"
        ></i>
      </div>

      <h3>逐本记录 <span class="myread-count">共 {{ books.length }} 本</span></h3>
      <div v-if="!books.length" class="myread-empty">还没有阅读记录，打开一本书读一会儿就会出现在这里。</div>
      <button v-for="b in books" :key="b.book_id" class="myread-book" @click="openBook(b)">
        <span class="myread-book-main">
          <span class="myread-book-title">{{ b.title }}</span>
          <span class="muted">{{ b.author || '未知作者' }}{{ b.series ? ' · ' + b.series : '' }}</span>
          <span class="myread-bar"><i :style="{ width: Math.min(100, Number(b.progress || 0)) + '%' }"></i></span>
        </span>
        <span class="myread-book-side">
          <b>{{ progressText(b.progress) }}</b>
          <span class="muted">{{ formatDuration(b.seconds) }}</span>
          <span class="muted">{{ shortDate(b.last_read_at) }}</span>
        </span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.myread-state { padding: 48px 16px; text-align: center; color: var(--muted); }
.myread-retry { margin-top: 12px; padding: 8px 20px; border: 1px solid var(--line-strong); border-radius: 10px; background: var(--surface); color: var(--accent-ink); }
.myread-hero { background: var(--hero-a); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 18px; box-shadow: var(--shadow-sm); }
.myread-lead { margin: 10px 0 16px; }
.myread-total { font-size: 30px; font-weight: 700; color: var(--ink-strong); letter-spacing: 0.5px; }
.myread-lead p { margin: 4px 0 0; font-size: 13px; }
.myread-kpi { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px; background: var(--line); border-radius: var(--radius-md); overflow: hidden; }
.myread-cell { background: var(--surface); padding: 12px 6px; text-align: center; }
.myread-cell span { display: block; font-size: 12px; color: var(--muted); }
.myread-cell b { display: block; margin-top: 4px; font-size: 15px; color: var(--ink-strong); }
.myread h3 { margin: 22px 0 10px; font-size: 15px; color: var(--ink-strong); }
.myread-count { font-size: 12px; font-weight: 400; color: var(--muted); }
.myread-trend { display: flex; align-items: flex-end; gap: 2px; height: 90px; padding: 8px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-md); }
.myread-trend i { flex: 1; min-width: 0; background: var(--neutral-soft); border-radius: 2px 2px 0 0; }
.myread-trend i.on { background: var(--accent); }
.myread-empty { padding: 24px 12px; text-align: center; color: var(--muted); font-size: 13px; border: 1px dashed var(--line-strong); border-radius: var(--radius-md); }
.myread-book { display: flex; width: 100%; gap: 12px; text-align: left; padding: 12px; margin-bottom: 8px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-md); box-shadow: var(--shadow-sm); }
.myread-book-main { flex: 1; min-width: 0; }
.myread-book-title { display: block; font-size: 14px; font-weight: 600; color: var(--ink-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.myread-book-main .muted { display: block; font-size: 12px; margin-top: 2px; }
.myread-bar { display: block; height: 5px; margin-top: 8px; border-radius: 3px; background: var(--track); overflow: hidden; }
.myread-bar i { display: block; height: 100%; background: var(--accent); }
.myread-book-side { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; flex-shrink: 0; }
.myread-book-side b { font-size: 13px; color: var(--accent-ink); }
.myread-book-side .muted { font-size: 11px; }
</style>
