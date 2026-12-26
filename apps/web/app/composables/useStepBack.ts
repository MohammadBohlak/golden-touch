import { openBackLayer, type BackLayerHandle } from '~/utils/back-stack'

/**
 * خطوات داخل صفحة واحدة مع زر الرجوع: كل خطوة طبقة في سجل المتصفح، فالرجوع يعيد خطوة ولا يغادر
 * الصفحة. `depth` = كم رجوعاً يعيد إلى البداية؛ و`onBack` يُستدعى بالعمق الجديد.
 */
export function useStepBack(
  depth: () => number,
  onBack: (depth: number) => void,
  canBack: () => boolean = () => true,
) {
  const layers: BackLayerHandle[] = []

  function sync(target: number) {
    while (layers.length > target) layers.pop()!.release()
    while (layers.length < target) {
      const below = layers.length
      layers.push(
        openBackLayer({
          canClose: canBack,
          close() {
            layers.length = below
            onBack(below)
          },
        }),
      )
    }
  }

  watch(depth, sync, { flush: 'sync' })
  onBeforeUnmount(() => sync(0))
}
