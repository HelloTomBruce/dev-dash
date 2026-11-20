/**
 * 内存固定窗口限流（单进程够用）。
 *
 * 主要保护配对接口：远程攻击者即使知道入口也无法高频爆破令牌。
 */

const buckets = new Map<string, { windowStart: number; count: number }>();

/** GC 阈值：桶数量超过该值时清理过期桶，防止键空间无限增长 */
const MAX_BUCKETS = 10_000;

export interface RateLimitResult {
  allowed: boolean;
  /** 当前窗口内已用次数 */
  count: number;
  /** 距离窗口重置的毫秒数 */
  retryAfterMs: number;
}

/**
 * 检查并计数。同一 key 在 windowMs 内最多放行 limit 次。
 *
 * @returns allowed=false 时应拒绝请求（429 + retryAfterMs）
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, v] of buckets) {
      if (now - v.windowStart >= windowMs) buckets.delete(k);
    }
  }
  const bucket = buckets.get(key);
  if (!bucket || now - bucket.windowStart >= windowMs) {
    buckets.set(key, { windowStart: now, count: 1 });
    return { allowed: true, count: 1, retryAfterMs: windowMs };
  }
  bucket.count += 1;
  const retryAfterMs = windowMs - (now - bucket.windowStart);
  return {
    allowed: bucket.count <= limit,
    count: bucket.count,
    retryAfterMs,
  };
}

/** 提取限流键：使用 instrumentation 注入的可信对端地址（见 instrumentation.ts） */
export function rateLimitKeyFromRequest(request: Request): string {
  const peer = request.headers.get("x-devdash-peer");
  return peer ? `ip:${peer}` : "ip:unknown";
}
