/**
 * Safely broadcasts customer display state via BroadcastChannel and localStorage,
 * stripping base64 data-URI images on QuotaExceededError so POS billing never crashes.
 */
export function broadcastCustomerDisplay(
  msg: Record<string, unknown>,
  keepChannelOpen = false
): (() => void) | undefined {
  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel('fow_customer_display');
      ch.postMessage(msg);
      if (!keepChannelOpen) {
        ch.close();
        ch = null;
      }
    }
  } catch {
    // Ignore BroadcastChannel errors on unsupported browsers
  }

  try {
    localStorage.setItem('fow_customer_display_state', JSON.stringify(msg));
  } catch {
    try {
      const items = Array.isArray(msg.items)
        ? msg.items.map((it) => {
            if (it && typeof it === 'object' && 'image' in it) {
              const img = (it as { image?: unknown }).image;
              if (typeof img === 'string' && img.startsWith('data:')) {
                return { ...it, image: undefined };
              }
            }
            return it;
          })
        : msg.items;
      localStorage.setItem(
        'fow_customer_display_state',
        JSON.stringify({ ...msg, items })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  if (keepChannelOpen) {
    return () => {
      try {
        ch?.close();
      } catch {
        // Ignore close errors
      }
    };
  }
  return undefined;
}
