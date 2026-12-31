// Tiny Cloudflare Worker that wakes the shop every hour so it can send the daily summary.
// Pages Functions cannot run on a schedule by themselves, so this little worker does it.
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(fetch(`${env.SHOP_URL.replace(/\/+$/, "")}/api/daily-summary`, { headers: { "x-cron-key": env.CRON_SECRET } }));
  },
};
