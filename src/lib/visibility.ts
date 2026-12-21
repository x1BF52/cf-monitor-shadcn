import type { SysConfig } from './types'

export interface VisibilityPolicy {
  showPrice: boolean
  showExpire: boolean
  showValue: boolean
  showTraffic: boolean
  showThreeNet: boolean
}

function isPolicyFlagEnabled(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null || value === '') return fallback
  if (value === false || value === 0) return false
  if (value === true || value === 1) return true
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === '0' || normalized === 'false' || normalized === 'off' || normalized === 'no') {
      return false
    }
    if (normalized === '1' || normalized === 'true' || normalized === 'on' || normalized === 'yes') {
      return true
    }
  }
  return fallback
}

// sysConfig 尚未拉取确认时默认闭合受控展示项，避免直达详情页时后台已隐藏的价格/到期日先闪现后消失；
// 一旦拿到明确 sysConfig（即使是空对象），缺省项默认放行，并兼容 D1 字符串布尔值 "0"/"1"。
export function resolveVisibilityPolicy(
  sysConfig?: SysConfig | null
): VisibilityPolicy {
  if (!sysConfig) {
    return {
      showPrice: false,
      showExpire: false,
      showValue: false,
      showTraffic: false,
      showThreeNet: false,
    }
  }
  const showPrice = isPolicyFlagEnabled(sysConfig.show_price, true)
  const showExpire = isPolicyFlagEnabled(sysConfig.show_expire, true)
  return {
    showPrice,
    showExpire,
    showValue: showPrice && showExpire,
    showTraffic: isPolicyFlagEnabled(sysConfig.show_tf, true),
    showThreeNet: isPolicyFlagEnabled(sysConfig.show_three_net_details, true),
  }
}
