import {doc, runTransaction, serverTimestamp} from 'firebase/firestore';
import {db, handleFirestoreError, OperationType} from '../lib/firebase';
import {isValidPromoCodeFormat, normalizePromoCode} from './supportService';

export interface RedeemPromoCodeResult {
  ok: boolean;
  code?: string;
  message: string;
}

class PromoCodeValidationError extends Error {
  readonly kind: 'NOT_FOUND' | 'ALREADY_USED' | 'INACTIVE';

  constructor(kind: 'NOT_FOUND' | 'ALREADY_USED' | 'INACTIVE', message: string) {
    super(message);
    this.kind = kind;
  }
}

/**
 * Atomically redeems a single-use Ko-fi Golden Cookie code (`MUDAI-XXXXXXXXXX`)
 * from `/promo_codes/{code}` and activates `isAdFree` + `cookieSupporter` on `/users/{uid}`.
 *
 * Caller must ensure the user root document `/users/{uid}` exists before calling.
 */
export async function redeemPromoCodeTransaction(
  uid: string,
  rawCode: string,
): Promise<RedeemPromoCodeResult> {
  const code = normalizePromoCode(rawCode);

  if (!code) {
    return {
      ok: false,
      message: 'Please enter your Golden Cookie code (for example, MUDAI-7K9P2QX4RM).',
    };
  }

  if (!isValidPromoCodeFormat(code)) {
    return {
      ok: false,
      message: 'Invalid code format. Codes start with MUDAI- followed by letters and numbers.',
    };
  }

  const promoPath = `promo_codes/${code}`;
  const promoRef = doc(db, 'promo_codes', code);
  const userRef = doc(db, 'users', uid);

  try {
    await runTransaction(db, async (tx) => {
      const promoSnap = await tx.get(promoRef);
      if (!promoSnap.exists()) {
        throw new PromoCodeValidationError(
          'NOT_FOUND',
          'Code not found. Double-check the email from Mudai App and try again.',
        );
      }

      const data = promoSnap.data() as {
        active?: boolean;
        used?: boolean;
        isAdFree?: boolean;
      };

      if (data.used === true) {
        throw new PromoCodeValidationError(
          'ALREADY_USED',
          'This Golden Cookie code has already been redeemed.',
        );
      }

      if (data.active !== true || data.isAdFree !== true) {
        throw new PromoCodeValidationError(
          'INACTIVE',
          'This code is no longer active. Please contact support with your Ko-fi receipt.',
        );
      }

      tx.update(promoRef, {
        used: true,
        redeemedBy: uid,
        redeemedAt: serverTimestamp(),
      });

      tx.update(userRef, {
        isAdFree: true,
        cookieSupporter: true,
        updatedAt: serverTimestamp(),
      });
    });

    return {
      ok: true,
      code,
      message: 'Golden Cookie redeemed! Permanent Ad-Free is now active on your account.',
    };
  } catch (err) {
    if (err instanceof PromoCodeValidationError) {
      return {ok: false, message: err.message};
    }

    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
      return {
        ok: false,
        message: 'Could not reach Firebase right now. Check your internet connection and retry.',
      };
    }

    if (msg.includes('permission') || msg.includes('denied')) {
      try {
        handleFirestoreError(err, OperationType.WRITE, promoPath);
      } catch {
        // Surface structured context in console without crashing the redeem modal
      }
      return {
        ok: false,
        message:
          'Unable to redeem this code right now. Make sure you are signed in and the code has not been used.',
      };
    }

    return {
      ok: false,
      message: 'Something went wrong while redeeming your code. Please try again.',
    };
  }
}
