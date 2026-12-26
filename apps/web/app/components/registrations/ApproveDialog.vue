<script setup lang="ts">
import type { RegistrationItem } from '~/types/api'

/**
 * قبول طلب: إنشاء زبون مباشرة إن كان الهاتف جديداً، وإلا اختيار صريح بين الربط بصاحبه
 * وإنشاء زبون آخر. لا خيار محدَّد مسبقاً: الربط يعطي الجهاز حساب ذلك الزبون.
 */
const props = defineProps<{ registration: RegistrationItem | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ done: [] }>()

const { $api } = useNuxtApp()
const toast = useToast()
const { has } = usePermission()

const owners = ref<{ id: string; name: string }[]>([])
const choice = ref('')
/** اعتماد ما كتبه الزبون؛ الافتراضي إبقاء الاسم المسجّل */
const useRequestName = ref(false)
const saving = ref(false)
const serverError = ref('')

watch(open, (isOpen) => {
  if (!isOpen) return
  owners.value = props.registration?.matches ?? []
  choice.value = ''
  serverError.value = ''
})

// اختيار زبون آخر اسمه مختلف: يعود الاسم إلى الافتراضي
watch(choice, () => (useRequestName.value = false))

const registeredName = computed(() =>
  has('customers.update')
    ? differingName(owners.value, choice.value, props.registration?.name ?? '')
    : null,
)
const nameOptions = computed(() => [
  { value: false, label: registeredName.value ?? '', note: 'المسجّل في الصالون' },
  { value: true, label: props.registration?.name ?? '', note: 'كتبه الزبون' },
])
const body = computed(() =>
  approveBody(owners.value, choice.value, Boolean(registeredName.value) && useRequestName.value),
)
const linking = computed(() => Boolean(body.value && 'customerId' in body.value))
const options = computed(() => [
  ...owners.value.map((o) => ({ value: o.id, label: `ربط بـ «${o.name}»`, note: 'هو الشخص نفسه' })),
  { value: NEW_CUSTOMER, label: 'زبون جديد', note: 'شخص آخر يستعمل الرقم نفسه' },
])

async function submit() {
  if (!props.registration || !body.value || saving.value) return
  saving.value = true
  serverError.value = ''
  try {
    await $api(`/registrations/${props.registration.id}/approve`, {
      method: 'POST',
      body: body.value,
    })
    toast.success(`تم قبول ${props.registration.name}`)
    open.value = false
    emit('done')
  } catch (error) {
    const apiError = toApiError(error)
    if (apiError.code === 'PHONE_DUPLICATE' && Array.isArray(apiError.data?.customers)) {
      // سُجّل الهاتف بعد فتح القائمة: يُعرض الاختيار هنا نفسه
      owners.value = apiError.data.customers as { id: string; name: string }[]
      choice.value = ''
    } else if (apiError.status === 404 || apiError.status === 409) {
      toast.info(apiError.message)
      open.value = false
      emit('done')
    } else {
      serverError.value = apiError.message
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppModal v-model:open="open" title="قبول الطلب" :persistent="saving">
    <div v-if="registration" class="flex flex-col gap-4">
      <ExpandTransition>
        <p
          v-if="serverError"
          role="alert"
          class="rounded-xl bg-danger-soft p-3 text-sm font-semibold text-red-800"
        >
          {{ serverError }}
        </p>
      </ExpandTransition>

      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="font-bold wrap-anywhere">{{ registration.name }}</p>
          <p dir="ltr" class="text-end tabular-nums">{{ registration.phone }}</p>
        </div>
        <AppButton :href="`tel:${registration.phone}`" variant="secondary" icon="phone">
          اتصال
        </AppButton>
      </div>

      <FadeTransition>
        <p v-if="!owners.length" key="new" class="text-[15px] text-fg-muted">
          الرقم غير مسجّل، فسيُضاف صاحب الطلب زبوناً جديداً.
        </p>
        <fieldset v-else key="choose" class="flex flex-col gap-2">
          <legend class="mb-2 flex items-start gap-2 font-semibold text-amber-900">
            <AppIcon name="alert" :size="20" class="mt-0.5" />
            <span class="min-w-0 wrap-anywhere">
              الهاتف مسجّل باسم {{ ownerNames(owners) }}. من صاحب الطلب؟
            </span>
          </legend>
          <label
            v-for="option in options"
            :key="option.value"
            class="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-fg-subtle px-3.5 py-2 transition-colors has-checked:border-ink-950 has-checked:bg-gold-50 has-checked:ring-1 has-checked:ring-ink-950 has-focus-visible:ring-2 has-focus-visible:ring-gold-600"
          >
            <input
              v-model="choice"
              type="radio"
              name="registration-owner"
              :value="option.value"
              class="size-5 shrink-0 accent-ink-950"
            />
            <span class="min-w-0">
              <span class="block font-bold wrap-anywhere">{{ option.label }}</span>
              <span class="block text-sm text-ink-700">{{ option.note }}</span>
            </span>
          </label>
          <ExpandTransition>
            <p
              v-if="linking"
              role="status"
              class="flex items-start gap-2 rounded-xl bg-warning-soft p-3 text-sm font-semibold text-amber-900"
            >
              <AppIcon name="shield" :size="18" class="mt-0.5" />
              تأكّد أنه صاحب الرقم: اتصل به، أو طابِق رقم مرسل رسالة واتساب إن وصلتك.
            </p>
          </ExpandTransition>
          <ExpandTransition>
            <fieldset v-if="registeredName" class="flex flex-col gap-2">
              <legend class="mb-2 font-semibold">أي اسم تعتمد؟</legend>
              <label
                v-for="option in nameOptions"
                :key="String(option.value)"
                class="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-fg-subtle px-3.5 py-2 transition-colors has-checked:border-ink-950 has-checked:bg-gold-50 has-checked:ring-1 has-checked:ring-ink-950 has-focus-visible:ring-2 has-focus-visible:ring-gold-600"
              >
                <input
                  v-model="useRequestName"
                  type="radio"
                  name="registration-name"
                  :value="option.value"
                  class="size-5 shrink-0 accent-ink-950"
                />
                <span class="min-w-0">
                  <span class="block font-bold wrap-anywhere">{{ option.label }}</span>
                  <span class="block text-sm text-ink-700">{{ option.note }}</span>
                </span>
              </label>
            </fieldset>
          </ExpandTransition>
        </fieldset>
      </FadeTransition>
    </div>
    <template #footer>
      <AppButton variant="secondary" :disabled="saving" @click="open = false">إلغاء</AppButton>
      <AppButton icon="check" :loading="saving" :disabled="!body" @click="submit">
        {{ linking ? 'قبول وربط' : 'قبول وإضافة' }}
      </AppButton>
    </template>
  </AppModal>
</template>
