/** 阅读统计里用到的时长 / 时间格式化 */

export function formatDuration(seconds?: number | null) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return "—";
  if (total < 60) return `${total} 秒`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const restMin = minutes % 60;
  if (hours < 24) return restMin ? `${hours} 小时 ${restMin} 分` : `${hours} 小时`;
  const days = Math.floor(hours / 24);
  const restHour = hours % 24;
  return restHour ? `${days} 天 ${restHour} 小时` : `${days} 天`;
}

export function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const t = Date.parse(value);
  if (!isFinite(t)) return "—";
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function formatRelative(value?: string | null) {
  if (!value) return "还没读过";
  const t = Date.parse(value);
  if (!isFinite(t)) return "—";
  const diff = Date.now() - t;
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  const days = Math.floor(diff / 86400000);
  if (days < 30) return `${days} 天前`;
  return formatDateTime(value).slice(0, 10);
}
