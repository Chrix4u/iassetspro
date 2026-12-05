/**
 * Next.js server bootstrap hook.
 *
 * Queue processors must be registered when a Node.js server instance starts so
 * BullMQ jobs are consumed even before any request happens to touch the queue
 * subsystem. Keep Node-only dependencies out of the Edge runtime.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const { isRepairsPilot } = await import('@/lib/installation-profile');
  if (isRepairsPilot()) {
    const { assertRepairsPilotDatabaseReady } = await import('@/lib/installation-profile.server');
    await assertRepairsPilotDatabaseReady();
  }

  // The host's working IPv4 and IPv6 interfaces are in the same supported
  // location. Prefer IPv4 as recommended by hosting support while the upstream
  // IPv6 location classification is investigated. This changes only the
  // iAssetsPro Node process's DNS order, not server routing, TLS or other apps.
  // IPv6 remains available and no provider denial is retried on another route.
  if (process.env.NODE_ENV === 'production') {
    const dns = await import('node:dns');
    dns.setDefaultResultOrder('ipv4first');
    console.info('[iAssetsPro] DNS result order:', dns.getDefaultResultOrder());
  }
  // Deployment canaries must never process live BullMQ jobs or PM schedules
  // alongside the existing production instance. Normal production starts
  // without this flag and retains the full queue bootstrap.
  if (process.env.IASSETSPRO_DEPLOY_CANARY === '1') return;

  const { initQueues } = await import('@/lib/queueInit');
  initQueues();
}
