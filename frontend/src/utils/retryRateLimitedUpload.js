export async function retryRateLimitedRequest(request, {
  stopped = () => false,
  stoppedMessage = "Request stopped.",
  onWait = () => {},
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  for (let attempt = 0; ; attempt++) {
    if (stopped()) throw new Error(stoppedMessage);
    try {
      return await request();
    } catch (error) {
      // Retry explicit rate-limit rejections. An ambiguous failure may have
      // already consumed credits or saved a file.
      if (error?.response?.status !== 429 || attempt >= 3 || stopped()) throw error;
      const retryAfter = error.response.headers?.["retry-after"];
      const seconds = Number(retryAfter);
      const delay = !retryAfter ? 61000 : Number.isFinite(seconds)
        ? Math.max(1000, seconds * 1000)
        : Math.max(1000, (Date.parse(retryAfter) - Date.now()) || 61000);
      for (let remaining = delay; remaining > 0 && !stopped(); remaining -= 1000) {
        onWait(Math.ceil(remaining / 1000));
        await sleep(Math.min(remaining, 1000));
      }
      onWait(0);
    }
  }
}

export function retryRateLimitedUpload(upload, options) {
  return retryRateLimitedRequest(upload, { ...options, stoppedMessage: "Upload stopped." });
}
