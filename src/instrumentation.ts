export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { ensureEmbeddedServicesStarted } = await import("@/lib/worker/embedded");
    await ensureEmbeddedServicesStarted();
  }
}
