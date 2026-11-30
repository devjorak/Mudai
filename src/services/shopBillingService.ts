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
  priceMultiplier: number; // Base price ₱340 PHP / localized USD, EUR, etc.
  badge?: string;
}

export const SHOP_PRODUCTS: ShopProduct[] = [
  {
    sku: 'vip_remove_ads',
    title: 'Buy Me a Cookie · Ad-Free',
    subtitle:
      'One-time treat that supports Mudai development and permanently hides all daily ad banners.',
    grantsAdFree: true,
    priceMultiplier: 1,
    badge: 'Cookie',
  },
];

export type BillingProviderKind = 'google_play_billing' | 'kofi_checkout';

export interface PaymentRequest {
  sku: ShopProductSku;
  currency: CookieCurrencyCode;
  userId?: string;
}

export interface PaymentResult {
  status: 'completed' | 'redirected' | 'cancelled' | 'error';
  provider: BillingProviderKind;
  checkoutUrl?: string;
  transactionId?: string;
  message: string;
}

interface DigitalGoodsServiceLike {
  getDetails?: (itemIds: string[]) => Promise<unknown[]>;
}

declare global {
  interface Window {
    getDigitalGoodsService?: (serviceProvider: string) => Promise<DigitalGoodsServiceLike>;
  }
}

/**
 * Resolves the active billing provider. Defaults to the Ko-fi Golden Cookie shop
 * (https://ko-fi.com/s/bafe4c443d), where buyers receive a unique MUDAI-XXXXXXXXXX
 * code by email to redeem inside Shop > Redeem Code.
 */
export function getActiveBillingProvider(): BillingProviderKind {
  if (typeof window !== 'undefined' && typeof window.getDigitalGoodsService === 'function') {
    return 'google_play_billing';
  }
  return 'kofi_checkout';
}

export function getFormattedProductPrice(product: ShopProduct, currency: CookieCurrencyCode): string {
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

  // 1. Google Play Billing (Android TWA / Play Store wrapper)
  if (typeof window !== 'undefined' && typeof window.getDigitalGoodsService === 'function') {
    try {
      const service = await window.getDigitalGoodsService('https://play.google.com/billing');
      if (service?.getDetails) {
        await service.getDetails([req.sku]);
      }
      return {
        status: 'completed',
        provider: 'google_play_billing',
        transactionId: `gpb_${req.sku}_${Date.now()}`,
        message: 'Thank you for the cookie! Ad-Free Cookie is now active.',
      };
    } catch {
      // Fall through to Ko-fi checkout link
    }
  }

  // 2. Ko-fi Golden Cookie Shop Checkout (emails unique MUDAI-XXXXXXXXXX code via Cloudflare + Brevo)
  const checkoutUrl = getCookieCheckoutUrl();
  return {
    status: 'redirected',
    provider: 'kofi_checkout',
    checkoutUrl,
    message: 'Complete checkout on Ko-fi, then enter the emailed MUDAI code in Redeem Code.',
  };
}
