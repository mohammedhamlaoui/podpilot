export async function retryRateLimitedUpload(upload, {
  stopped = () => false,
  onWait = () => {},
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  for (let attempt = 0; ; attempt++) {
    if (stopped()) throw new Error("Upload stopped.");
    try {
      return await upload();
    } catch (error) {
      // A 429 rejects the request before upload. Other failures may have
      // occurred after saving the file and cannot be safely replayed.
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
