import { prefersReducedMotion } from './motion'

/**
 * بعد تبدّل الشاشة: الزر الذي ضُغط اختفى معها، فينتقل التركيز إلى عنوان الجديدة ليقرأه قارئ
 * الشاشة، ويعود التمرير إلى العنوان إن كان فوق الشاشة.
 */
export function focusHeading(el: Element): void {
  const heading = el.querySelector<HTMLElement>('h1')
  if (!heading) return
  if (heading.getBoundingClientRect().top < 0) {
    heading.scrollIntoView({
      block: 'center',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    })
  }
  if (document.activeElement && document.activeElement !== document.body) return
  heading.focus({ preventScroll: true })
}
