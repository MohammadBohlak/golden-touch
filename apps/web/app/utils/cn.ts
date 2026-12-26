import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** دمج أصناف Tailwind مع حل التعارضات (الصنف الممرَّر من الخارج يفوز) */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

/** `input-class` لشاشات الزبون: حدود ≥ 3:1 ونص بديل 7:1 (الافتراضي في AppInput أفتح من ذلك) */
export function strongInput(invalid: boolean): string {
  return cn('placeholder:text-fg-muted', !invalid && 'border-fg-subtle')
}
