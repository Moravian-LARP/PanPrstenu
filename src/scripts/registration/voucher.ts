import type { ApiError } from './types';
import type { getDomTranslator } from '../i18n-helper';

export function voucherPayload(root: HTMLElement): { voucher?: string } {
  const voucher = root.querySelector<HTMLInputElement>('[data-voucher]')?.value.trim();
  return voucher ? { voucher } : {};
}

export function registrationError(err: ApiError | undefined, t: ReturnType<typeof getDomTranslator>): string {
  switch (err?.code) {
    case 'registration_closed':
    case 'voucher_required':
    case 'voucher_invalid':
    case 'too_many_attempts':
    case 'busy':
      return t(`reg.error.${err.code}`);
    default:
      return [err?.message || t('reg.error.failed'), ...Object.values(err?.details ?? {})].join(' — ');
  }
}
