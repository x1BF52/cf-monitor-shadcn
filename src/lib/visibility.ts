import type { SysConfig } from './types'

export interface VisibilityPolicy {
  showPrice: boolean
  showExpire: boolean
  showValue: boolean
  showTraffic: boolean
  showThreeNet: boolean
}

export function resolveVisibilityPolicy(
  sysConfig?: SysConfig | null
): VisibilityPolicy {
  const showPrice = sysConfig?.show_price !== false
  const showExpire = sysConfig?.show_expire !== false
  return {
    showPrice,
    showExpire,
    showValue: showPrice && showExpire,
    showTraffic: sysConfig?.show_tf !== false,
    showThreeNet: sysConfig?.show_three_net_details !== false,
  }
}
