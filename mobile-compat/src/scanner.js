// 兼容版不含原生扫码插件（barcode-scanning 依赖较新的 Google Play 服务，
// 老设备体验差）。这里保留同样的导出接口，让 ImportSheet 等调用方无需改动；
// 真正的扫码入口在 App 里已隐藏，手动录入 / 文件导入功能不受影响。

/** 扫码覆盖层点「手动录入」时返回的标记（保留接口兼容） */
export const MANUAL_REQUEST = '__MANUAL_FORM__'

export function normalizeIsbn(value) {
  const v = String(value || '')
    .replace(/[^0-9Xx]/g, '')
    .toUpperCase()
  return v.length === 10 || v.length === 13 ? v : null
}

/** 兼容版不支持摄像头扫码，给出明确提示 */
export async function scanIsbn() {
  throw new Error('兼容版不支持扫码，请用「手动录入」按书名或 ISBN 添加图书')
}
