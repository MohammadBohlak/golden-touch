<script setup lang="ts">
import type * as Leaflet from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Coordinates } from '~/types/api'
import { ICONS } from '~/utils/icons'
import type { GeoReading } from '~/utils/shop-location'

/**
 * خريطة OpenStreetMap: دبوس الصالون (بـ movable يُسحب أو يُوضع بالنقر)، وموضع الزبون بدائرة دقته، والطريق.
 * Leaflet يُحمَّل هنا فقط. الارتفاع من الأب عبر class.
 */
const props = withDefaults(
  defineProps<{
    /** null = لم يُحدَّد بعد: تبدأ الخريطة من حمص */
    shop: Coordinates | null
    movable?: boolean
    visitor?: GeoReading | null
    /** [خط العرض، خط الطول] ما بقي من الطريق */
    path?: [number, number][] | null
  }>(),
  { visitor: null, path: null },
)
const emit = defineEmits<{ moved: [Coordinates] }>()

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const LINK = 'target="_blank" rel="noopener"'
/** شرط رخصة OpenStreetMap: ظاهر على الخريطة دائماً */
const ATTRIBUTION = `© <a href="https://www.openstreetmap.org/copyright" ${LINK}>OpenStreetMap</a>`
const SHOP_ZOOM = 16
/** مدينة حمص وما حولها */
const START: [number, number] = [34.7324, 36.7137]
const START_ZOOM = 11
const FOLLOW_ZOOM = 17
const PADDING: [number, number] = [56, 56]

const box = ref<HTMLElement>()
const state = ref<'loading' | 'ready' | 'failed'>('loading')
/** صور الخريطة تصل بعد الخريطة نفسها، وعلى شبكة بطيئة بثوانٍ */
const tiles = ref<'waiting' | 'shown' | 'failed'>('waiting')

const status = computed(() => {
  if (state.value === 'failed') return 'تعذّر تحميل الخريطة.'
  return state.value === 'ready' && tiles.value === 'failed'
    ? 'تعذّر تحميل صور الخريطة.'
    : 'تُحمَّل الخريطة'
})

let L: typeof Leaflet
let map: Leaflet.Map | undefined
let shopMarker: Leaflet.Marker | undefined
let visitorMarker: Leaflet.Marker | undefined
let accuracyCircle: Leaflet.Circle | undefined
let lines: Leaflet.Polyline[] = []
let observer: ResizeObserver | undefined
let frame = 0
/** تتبع الخريطة موضع الزبون حتى يحرّكها بيده */
let following = true
/** إفلات الدبوس قد يتبعه نقر على الخريطة تحته (فأرة سريعة)، فيقفز من مكانه */
let dropped = false
let disposed = false

const latLng = (c: Coordinates): [number, number] => [c.latitude, c.longitude]
const motion = () => ({ animate: !prefersReducedMotion() })
const svg = (name: 'store') =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`

async function create() {
  state.value = 'loading'
  try {
    L = (await import('leaflet')).default
  } catch {
    state.value = 'failed'
    return
  }
  if (disposed || !box.value) return
  map = L.map(box.value, {
    center: props.shop ? latLng(props.shop) : START,
    zoom: props.shop ? SHOP_ZOOM : START_ZOOM,
    zoomControl: false, // أزرارنا 44px
    scrollWheelZoom: false, // العجلة تمرّر الصفحة
    doubleClickZoom: !props.movable, // النقر هنا يضع الدبوس
    zoomAnimation: !prefersReducedMotion(),
    fadeAnimation: !prefersReducedMotion(),
  })
  map.attributionControl.setPrefix(false)
  map.on('dragstart', () => (following = false))
  L.tileLayer(TILES, {
    maxZoom: 19,
    attribution: ATTRIBUTION,
    // الخادم يرفض الطلب بلا مصدر، وسياسة الموقع same-origin تحجبه: يُرسل اسم الموقع وحده
    referrerPolicy: 'strict-origin-when-cross-origin',
  })
    .on('tileload', () => (tiles.value = 'shown'))
    .on('tileerror', () => {
      if (tiles.value === 'waiting') tiles.value = 'failed'
    })
    .addTo(map)

  if (props.movable) map.on('click', (event) => pick(event.latlng))
  drawShop()

  observer = new ResizeObserver(() => map?.invalidateSize({ animate: false }))
  observer.observe(box.value)
  state.value = 'ready'
  drawVisitor()
  drawPath()
}

function move(at: Leaflet.LatLng) {
  const { lat, lng } = at.wrap()
  emit('moved', { latitude: lat, longitude: lng })
}

/** من بعيد يقرّب النقر الخريطة ولا يضع الدبوس: النقطة الواحدة هناك مئات الأمتار */
function pick(at: Leaflet.LatLng) {
  if (!map || dropped) return
  const zoom = map.getZoom()
  if (zoom >= SHOP_ZOOM) move(at)
  else map.setView(at, Math.min(zoom + 3, SHOP_ZOOM), motion())
}

function drawShop() {
  if (!map || !props.shop) return
  if (shopMarker) {
    shopMarker.setLatLng(latLng(props.shop))
    return
  }
  shopMarker = L.marker(latLng(props.shop), {
    icon: L.divIcon({
      className: 'map-shop',
      html: svg('store'),
      iconSize: [44, 44],
      iconAnchor: [22, 52],
    }),
    title: 'الصالون',
    alt: 'الصالون',
    draggable: props.movable,
    autoPan: true,
    zIndexOffset: 500,
  }).addTo(map)
  shopMarker.on('dragend', () => {
    dropped = true
    setTimeout(() => (dropped = false))
    move(shopMarker!.getLatLng())
  })
}

/** ينتقل الموضع بسلاسة بين قراءتين بدل القفز */
function glide(marker: Leaflet.Marker, to: GeoReading) {
  cancelAnimationFrame(frame)
  const from = marker.getLatLng()
  const started = performance.now()
  const place = (at: [number, number]) => {
    marker.setLatLng(at)
    accuracyCircle?.setLatLng(at)
  }
  if (prefersReducedMotion() || document.hidden) return place(latLng(to))
  const step = (now: number) => {
    const t = easeOutCubic((now - started) / 600)
    place([from.lat + (to.latitude - from.lat) * t, from.lng + (to.longitude - from.lng) * t])
    if (t < 1) frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
}

function drawVisitor() {
  if (!map) return
  const { visitor } = props
  if (!visitor) {
    cancelAnimationFrame(frame)
    visitorMarker?.remove()
    accuracyCircle?.remove()
    visitorMarker = accuracyCircle = undefined
    return
  }
  if (!visitorMarker) {
    accuracyCircle = L.circle(latLng(visitor), {
      radius: visitor.accuracy,
      className: 'map-accuracy',
      interactive: false,
    }).addTo(map)
    visitorMarker = L.marker(latLng(visitor), {
      icon: L.divIcon({ className: 'map-visitor', iconSize: [24, 24] }),
      title: 'موضعك',
      alt: 'موضعك',
      keyboard: false,
      interactive: false,
      zIndexOffset: 1000,
    }).addTo(map)
    showAll()
    return
  }
  accuracyCircle?.setRadius(visitor.accuracy)
  glide(visitorMarker, visitor)
  // يبقى ظاهراً وهو يتحرك، ما لم يحرّك الزبون الخريطة بيده
  if (following) map.panInside(latLng(visitor), { padding: PADDING, ...motion() })
}

/** طبقة بيضاء أعرض تحت الخط: يبقى مرئياً فوق أي لون في الخريطة */
function drawPath() {
  if (!map) return
  const path = props.path ?? []
  if (!path.length) {
    lines.forEach((line) => line.remove())
    lines = []
    return
  }
  if (lines.length) {
    lines.forEach((line) => line.setLatLngs(path))
    return
  }
  lines = ['map-path-edge', 'map-path'].map((className) =>
    L.polyline(path, { className, interactive: false }).addTo(map!),
  )
  showAll()
}

/** الصالون والزبون والطريق في إطار واحد */
function showAll() {
  if (!map) return
  following = true
  const points = [...(props.path ?? [])]
  if (props.shop) points.push(latLng(props.shop))
  if (props.visitor) points.push(latLng(props.visitor))
  map.fitBounds(L.latLngBounds(points), { padding: PADDING, maxZoom: FOLLOW_ZOOM, ...motion() })
}

function toVisitor() {
  if (!map || !props.visitor) return
  following = true
  map.setView(latLng(props.visitor), Math.max(map.getZoom(), FOLLOW_ZOOM), motion())
}

function zoom(by: 1 | -1) {
  map?.setZoom(map.getZoom() + by, motion())
}

watch(() => props.visitor, drawVisitor)
watch(() => props.path, drawPath)
watch(() => props.shop, drawShop)

onMounted(create)
onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(frame)
  observer?.disconnect()
  map?.remove()
  map = undefined
})
</script>

<template>
  <div class="shop-map relative isolate overflow-hidden rounded-2xl border border-line-strong">
    <div
      ref="box"
      dir="ltr"
      role="region"
      aria-label="خريطة موقع الصالون"
      class="absolute inset-0 bg-surface-muted"
    />
    <div v-if="state === 'ready'" class="absolute end-2 top-2 z-[1000] flex flex-col gap-2">
      <AppButton
        variant="secondary"
        size="icon"
        icon="plus"
        aria-label="تكبير الخريطة"
        class="border-fg-subtle"
        @click="zoom(1)"
      />
      <AppButton
        variant="secondary"
        size="icon"
        icon="minus"
        aria-label="تصغير الخريطة"
        class="border-fg-subtle"
        @click="zoom(-1)"
      />
      <AppButton
        v-if="visitor"
        variant="secondary"
        size="icon"
        icon="crosshair"
        aria-label="العودة إلى موضعي"
        title="موضعي"
        class="border-fg-subtle"
        @click="toVisitor"
      />
    </div>
    <Transition name="fade">
      <div
        v-if="state !== 'ready' || tiles !== 'shown'"
        :class="
          cn(
            'pointer-events-none absolute inset-x-0 z-[1000] flex flex-col items-center gap-3 p-4',
            state === 'ready' ? 'bottom-10' : 'inset-y-0 justify-center',
          )
        "
      >
        <p
          role="status"
          class="flex items-center gap-2 rounded-xl bg-surface px-3 py-2 text-center text-[15px] font-semibold shadow-card"
        >
          <AppSpinner v-if="state === 'loading' || (state === 'ready' && tiles === 'waiting')" />
          {{ status }}
        </p>
        <AppButton
          v-if="state === 'failed'"
          variant="secondary"
          icon="refresh"
          class="pointer-events-auto border-fg-subtle"
          @click="create"
        >
          إعادة المحاولة
        </AppButton>
      </div>
    </Transition>
  </div>
</template>

<!-- بلا scoped: العناصر يرسمها Leaflet خارج قالب Vue -->
<style>
.shop-map .leaflet-container {
  font: inherit;
  background: var(--color-surface-muted);
}
.shop-map .leaflet-container:focus-visible {
  outline-offset: -3px;
}
.shop-map .leaflet-control-attribution {
  background: var(--color-surface);
  color: var(--color-ink-800);
  font-size: 13px;
  line-height: 1.6;
  padding-inline: 8px;
  border-start-end-radius: 8px;
}
.shop-map .leaflet-control-attribution a {
  color: inherit;
  text-decoration: underline;
}
.shop-map .map-shop {
  display: grid;
  place-items: center;
  border: 3px solid var(--color-surface);
  border-radius: 9999px;
  background: var(--color-ink-950);
  color: var(--color-gold-300);
  box-shadow: var(--shadow-float);
}
/* رأس الدبوس: طرفه السفلي هو الموقع نفسه */
.shop-map .map-shop::after {
  content: '';
  position: absolute;
  top: 100%;
  inset-inline-start: 50%;
  width: 4px;
  height: 11px;
  margin-inline-start: -2px;
  background: var(--color-ink-950);
  box-shadow: 0 0 0 1.5px var(--color-surface);
}
.shop-map .map-visitor {
  border: 4px solid var(--color-surface);
  border-radius: 9999px;
  background: var(--color-info);
  box-shadow: 0 0 0 2px var(--color-info);
}
.shop-map .map-accuracy {
  fill: var(--color-info);
  fill-opacity: 0.12;
  stroke: var(--color-info);
  stroke-width: 1.5px;
}
.shop-map .map-path-edge {
  stroke: var(--color-surface);
  stroke-width: 11px;
}
.shop-map .map-path {
  stroke: var(--color-info);
  stroke-width: 6px;
}
</style>
