<script setup lang="ts">
import type { Coordinates } from '~/types/api'

/**
 * موقع الصالون في الإعدادات. يُحفظ وحده لا مع زر «حفظ الإعدادات»، وبعد رؤيته على الخريطة:
 * GPS داخل المباني يخطئ عشرات الأمتار، وخطأ واحد يرسل كل الزبائن إلى مكان آخر.
 */
const settingsStore = useSettingsStore()
const toast = useToast()
const { confirm } = useConfirm()
const { problem, locate } = useGeolocation()

const saved = computed(() => settingsStore.settings?.location ?? null)
const locating = ref(false)
const saving = ref(false)
const removing = ref(false)
const open = ref(false)
const draft = shallowRef<Coordinates | null>(null)
/** دقة قراءة GPS بالأمتار؛ null = الدبوس من المحفوظ أو وُضع باليد */
const accuracy = ref<number | null>(null)
const error = ref('')

const changed = computed(
  () => draft.value !== null && (!saved.value || distanceMeters(saved.value, draft.value) >= 1),
)
const warnings = computed(() => {
  const list: string[] = []
  if (accuracy.value !== null && accuracy.value > POOR_ACCURACY_M) {
    list.push(`القراءة تقريبية (ضمن ${formatDistance(accuracy.value)}). اسحب الدبوس إلى الصالون.`)
  }
  const moved = saved.value && draft.value ? distanceMeters(saved.value, draft.value) : 0
  if (moved > MOVED_FAR_M) list.push(`يبعد ${formatDistance(moved)} عن الموقع المحفوظ.`)
  return list
})

const pageUrl = `${useRequestURL().origin}/book/location`

/** بلا موضع: يختاره المدير من الخريطة */
function show(at: Coordinates | null, reading: number | null = null) {
  draft.value = at
  accuracy.value = reading
  error.value = ''
  open.value = true
}

async function useMyLocation() {
  locating.value = true
  const reading = await locate()
  locating.value = false
  if (!reading) return
  show({ latitude: reading.latitude, longitude: reading.longitude }, reading.accuracy)
}

function onMoved(at: Coordinates) {
  draft.value = at
  accuracy.value = null
}

async function save() {
  if (!draft.value) return
  saving.value = true
  error.value = ''
  try {
    await settingsStore.update({ location: draft.value })
    open.value = false
    toast.success('حُفظ موقع الصالون')
  } catch (caught) {
    error.value = toApiError(caught).message
  } finally {
    saving.value = false
  }
}

async function remove() {
  const agreed = await confirm({
    title: 'إزالة موقع الصالون؟',
    message: 'تختفي الخريطة والطريق عند الزبائن.',
    confirmLabel: 'إزالة',
    tone: 'danger',
  })
  if (!agreed) return
  removing.value = true
  try {
    await settingsStore.update({ location: null })
    toast.success('أُزيل موقع الصالون')
  } catch (caught) {
    toast.error(toApiError(caught).message)
  } finally {
    removing.value = false
  }
}

async function copy() {
  try {
    await navigator.clipboard.writeText(pageUrl)
    toast.success('نُسخ الرابط')
  } catch {
    toast.error('تعذّر النسخ، حدّد الرابط وانسخه يدوياً')
  }
}
</script>

<template>
  <section class="flex flex-col gap-3 rounded-3xl bg-surface p-4 shadow-card">
    <h2 class="flex items-center gap-2 font-bold">
      <AppIcon name="map-pin" :size="18" /> موقع الصالون
    </h2>
    <p class="text-sm text-fg-muted">
      {{
        saved
          ? 'يراه الزبائن على الخريطة مع الطريق إليه.'
          : 'حدّده وأنت داخل الصالون، أو اختره من الخريطة.'
      }}
    </p>

    <AppButton
      :variant="saved ? 'secondary' : 'primary'"
      icon="crosshair"
      block
      :class="saved ? 'border-fg-subtle' : ''"
      :loading="locating"
      @click="useMyLocation"
    >
      {{ locating ? 'يُحدَّد موضعك' : 'تحديد موقعي الحالي' }}
    </AppButton>
    <PortalNotice :message="problem && !locating ? GEO_MESSAGES[problem] : ''" />
    <AppButton
      variant="secondary"
      icon="map-pin"
      block
      class="border-fg-subtle"
      :disabled="locating"
      @click="show(saved)"
    >
      {{ saved ? 'عرض وتعديل على الخريطة' : 'اختيار من الخريطة' }}
    </AppButton>

    <ExpandTransition>
      <div v-if="saved" class="flex flex-col gap-3">
        <div class="flex items-center gap-2 rounded-xl bg-surface-muted py-1 ps-3.5 pe-1">
          <span dir="ltr" class="min-w-0 flex-1 text-end text-sm font-semibold wrap-anywhere">
            {{ pageUrl }}
          </span>
          <AppButton variant="ghost" icon="copy" class="shrink-0" @click="copy">نسخ</AppButton>
        </div>
        <AppButton
          variant="ghost"
          icon="trash"
          class="self-start text-red-800"
          :loading="removing"
          @click="remove"
        >
          إزالة الموقع
        </AppButton>
      </div>
    </ExpandTransition>

    <AppModal v-model:open="open" title="موقع الصالون" :persistent="saving">
      <div class="flex flex-col gap-3">
        <p class="text-sm text-fg-muted">
          {{
            draft
              ? 'انقر على مكان الصالون أو اسحب الدبوس إليه.'
              : 'انقر على منطقة الصالون لتقترب الخريطة، ثم انقر على مكانه ليوضع الدبوس.'
          }}
        </p>
        <ShopMap :shop="draft" movable class="h-[46dvh] min-h-64" @moved="onMoved" />
        <ExpandTransition>
          <ul
            v-if="warnings.length"
            role="status"
            class="flex flex-col gap-1 rounded-xl bg-warning-soft p-3 text-sm font-semibold text-amber-950"
          >
            <li v-for="text in warnings" :key="text" class="flex items-start gap-2">
              <AppIcon name="alert" :size="18" class="mt-0.5 shrink-0" /> {{ text }}
            </li>
          </ul>
        </ExpandTransition>
        <PortalNotice :message="error" />
      </div>
      <template #footer>
        <AppButton variant="secondary" :disabled="saving" @click="open = false">إغلاق</AppButton>
        <AppButton icon="check" :loading="saving" :disabled="!changed" @click="save">
          حفظ الموقع
        </AppButton>
      </template>
    </AppModal>
  </section>
</template>
