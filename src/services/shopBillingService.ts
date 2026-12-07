import {isAndroidStandaloneWebView} from './appearancePrefs';
import {
  formatCurrencyAmount,
  getCookieCheckoutUrl,
  type CookieCurrencyCode,
} from './supportService';

export type ShopProductSku = 'vip_remove_ads';

export interface ShopProduct {
  sku: ShopProductSku;
  title: string;
  subtitle: string;
  grantsAdFree: boolean;
  priceMultiplier: number; // Base price ₱128 PHP / localized USD, EUR, etc.
  badge?: string;
}

export const SHOP_PRODUCTS: ShopProduct[] = [
  {
    sku: 'vip_remove_ads',
    title: 'Golden Cookie Pass · Ad-Free',
    subtitle:
      'One-time purchase that supports Mudai development and permanently removes all ads.',
    grantsAdFree: true,
    priceMultiplier: 1,
    badge: 'Cookie',
  },
];

export type BillingProviderKind = 'google_play_billing' | 'kofi_checkout';

export interface PlayBillingState {
  available: boolean;
  ready: boolean;
  connected: boolean;
  ownedAdFree: boolean;
  productId: string;
  formattedPrice: string;
  currencyCode: string;
  title: string;
}

export interface PlayBillingEvent extends PlayBillingState {
  type: 'sync' | 'purchased' | 'restored' | 'pending' | 'cancelled' | 'not_found' | 'error';
  message?: string;
  orderId?: string;
}

export interface PaymentRequest {
  sku: ShopProductSku;
  currency: CookieCurrencyCode;
  userId?: string;
}

export interface PaymentResult {
  status: 'completed' | 'pending' | 'redirected' | 'cancelled' | 'error';
  provider: BillingProviderKind;
  checkoutUrl?: string;
  transactionId?: string;
  message: string;
}

interface MudaiNativeBillingBridge {
  isPlayBillingAvailable?: () => boolean;
  getPlayBillingStateJson?: () => string;
  launchPlayBillingPurchase?: (productId: string) => void;
  restorePlayBillingPurchases?: () => void;
}

interface DigitalGoodsServiceLike {
  getDetails?: (itemIds: string[]) => Promise<unknown[]>;
}

declare global {
  interface Window {
    getDigitalGoodsService?: (serviceProvider: string) => Promise<DigitalGoodsServiceLike>;
  }
}

const DEFAULT_PLAY_STATE: PlayBillingState = {
  available: false,
  ready: false,
  connected: false,
  ownedAdFree: false,
  productId: 'vip_remove_ads',
  formattedPrice: '',
  currencyCode: '',
  title: 'Golden Cookie Pass',
};

function getNativeBillingBridge(): MudaiNativeBillingBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as {MudaiNative?: MudaiNativeBillingBridge}).MudaiNative;
}

export function isNativePlayBillingAvailable(): boolean {
  const bridge = getNativeBillingBridge();
  try {
    if (bridge?.isPlayBillingAvailable) {
      return Boolean(bridge.isPlayBillingAvailable());
    }
    return Boolean(bridge?.launchPlayBillingPurchase);
  } catch {
    return false;
  }
}

export function getPlayBillingState(): PlayBillingState {
  const bridge = getNativeBillingBridge();
  if (!bridge?.getPlayBillingStateJson) return {...DEFAULT_PLAY_STATE};
  try {
    const raw = bridge.getPlayBillingStateJson();
    const parsed = JSON.parse(raw) as Partial<PlayBillingState>;
    return {
      ...DEFAULT_PLAY_STATE,
      ...parsed,
      available: Boolean(parsed.available),
      ready: Boolean(parsed.ready),
      connected: Boolean(parsed.connected),
      ownedAdFree: Boolean(parsed.ownedAdFree),
    };
  } catch {
    return {...DEFAULT_PLAY_STATE};
  }
}

export function subscribePlayBilling(listener: (event: PlayBillingEvent) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: Event) => {
    const custom = e as CustomEvent<Partial<PlayBillingEvent>>;
    const d = custom.detail;
    if (!d || typeof d !== 'object') return;
    listener({
      ...DEFAULT_PLAY_STATE,
      ...d,
      type: d.type || 'sync',
      available: Boolean(d.available),
      ready: Boolean(d.ready),
      connected: Boolean(d.connected),
      ownedAdFree: Boolean(d.ownedAdFree),
    });
  };
  window.addEventListener('mudai-play-billing', handler);
  return () => window.removeEventListener('mudai-play-billing', handler);
}

export function launchNativePlayBilling(sku: ShopProductSku = 'vip_remove_ads'): boolean {
  const bridge = getNativeBillingBridge();
  if (!bridge?.launchPlayBillingPurchase) return false;
  try {
    bridge.launchPlayBillingPurchase(sku);
    return true;
  } catch {
    return false;
  }
}

export function restoreNativePlayBilling(): boolean {
  const bridge = getNativeBillingBridge();
  if (!bridge?.restorePlayBillingPurchases) return false;
  try {
    bridge.restorePlayBillingPurchases();
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves the active billing provider:
 * - Android app: Native Google Play Billing (Google Play Store & Google Pay)
 * - Web / TWA: Digital Goods API if present, otherwise Ko-fi web checkout
 */
export function getActiveBillingProvider(): BillingProviderKind {
  if (isAndroidStandaloneWebView() || isNativePlayBillingAvailable()) {
    return 'google_play_billing';
  }
  if (typeof window !== 'undefined' && typeof window.getDigitalGoodsService === 'function') {
    return 'google_play_billing';
  }
  return 'kofi_checkout';
}

export function getFormattedProductPrice(
  product: ShopProduct,
  currency: CookieCurrencyCode,
  playState?: PlayBillingState,
): string {
  if (playState?.formattedPrice) {
    return playState.formattedPrice;
  }
  return formatCurrencyAmount(currency, product.priceMultiplier);
}

export async function triggerShopPayment(req: PaymentRequest): Promise<PaymentResult> {
  const product = SHOP_PRODUCTS.find((p) => p.sku === req.sku);
  if (!product) {
    return {
      status: 'error',
      provider: 'kofi_checkout',
      message: 'Unknown support item.',
    };
  }

  // 1. Native Android Google Play Billing (Google Play Store / Google Pay)
  if (isAndroidStandaloneWebView() || isNativePlayBillingAvailable()) {
    const launched = launchNativePlayBilling(req.sku);
    if (launched) {
      return {
        status: 'pending',
        provider: 'google_play_billing',
        message: 'Opening Google Play checkout...',
      };
    }
    return {
      status: 'error',
      provider: 'google_play_billing',
      message: 'Google Play Billing is unavailable on this device right now. Please install Mudai from Google Play and try again.',
    };
  }

  // 2. Web checkout fallback (browser only — never reachable on Android)
  const checkoutUrl = getCookieCheckoutUrl();
  return {
    status: 'redirected',
    provider: 'kofi_checkout',
    checkoutUrl,
    message: 'Complete checkout on the web, then enter your emailed MUDAI code in Redeem Code.',
  };
}
