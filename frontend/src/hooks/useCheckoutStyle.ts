import { useSiteSetting } from './useSiteSettingsAll';

export type CheckoutStyle = 'popup' | 'page';

export const parseCheckoutStyle = (raw: unknown): CheckoutStyle =>
  (raw as { style?: unknown } | null)?.style === 'page' ? 'page' : 'popup';

/** Settings → Checkout: the order form as a pop-up (default) or on its own page at /checkout. */
export const useCheckoutStyle = () => useSiteSetting<CheckoutStyle>('checkout_config', 'popup', parseCheckoutStyle);
