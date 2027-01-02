<script setup lang="ts">
import { useForm } from 'vee-validate'
import { object, string } from 'yup'
import type { Announcement, AnnouncementAudience, AnnouncementBody } from '~/types/api'

/** كتابة إشعار للزبائن: النص، ولمن، ومعاينته على الهاتف، ثم تأكيد بالعدد */
const props = defineProps<{ audience: AnnouncementAudience }>()
const emit = defineEmits<{ sent: [announcement: Announcement]; failed: [] }>()

const { $api } = useNuxtApp()
const toast = useToast()
const { confirm } = useConfirm()
const settings = useSettingsStore()

const serverError = ref('')
const scope = ref<AnnouncementBody['audience']>('ALL')
const scopes = computed(() => [
  { value: 'ALL' as const, label: 'كل الزبائن', count: props.audience.customers.length },
  { value: 'SELECTED' as const, label: 'زبائن محددون' },
])
const selected = ref<string[]>([])
const picking = ref(false)
let attempt: AnnouncementBody | null = null

const { handleSubmit, isSubmitting, resetForm, setErrors, values } = useForm({
  validationSchema: object({
    title: string().trim().required().max(ANNOUNCEMENT_TITLE_MAX).label('العنوان'),
    body: string().trim().required().max(ANNOUNCEMENT_BODY_MAX).label('نص الإشعار'),
  }),
  initialValues: { title: '', body: '' },
})

/** المختارون ما زالوا أصحاب حسابات: من أُوقف بعد اختياره يخرج من العدد */
const chosen = computed(() => props.audience.customers.filter((c) => selected.value.includes(c.id)))
const recipients = computed(() => (scope.value === 'ALL' ? props.audience.customers : chosen.value))
/** سبب تعطيل الإرسال كله، أو فراغ */
const blocked = computed(() => {
  const { customers, remainingToday, dailyLimit } = props.audience
  if (!customers.length) return 'لا يوجد زبون بحساب مقبول بعد.'
  return remainingToday ? '' : `أُرسل اليوم ${dailyLimit} إشعارات، وهو الحد الأقصى.`
})
/** كما يحفظه الخادم: سطر فارغ واحد بين الفقرات */
const previewBody = computed(() => values.body?.trim().replace(/\n\s*\n/g, '\n\n'))
const written = computed(() => Boolean(values.title?.trim() || values.body?.trim()))

const onSubmit = handleSubmit(async (form) => {
  if (blocked.value || !recipients.value.length) return
  serverError.value = ''
  const agreed = await confirm({
    title: `إرسال الإشعار إلى ${customersLabel(recipients.value.length)}؟`,
    message: 'ما يظهر على الهواتف لا يمكن استرداده.',
    confirmLabel: 'إرسال',
  })
  if (!agreed) return
  try {
    attempt = nextAnnouncement(
      attempt,
      {
        title: form.title.trim(),
        body: form.body.trim(),
        audience: scope.value,
        ...(scope.value === 'SELECTED' ? { customerIds: chosen.value.map((c) => c.id) } : {}),
      },
      newRequestId,
    )
    const sent = await $api<Announcement>('/announcements', { method: 'POST', body: attempt })
    attempt = null
    resetForm()
    selected.value = []
    scope.value = 'ALL'
    toast.success(`أُرسل إلى ${customersLabel(sent.recipients)}`)
    emit('sent', sent)
  } catch (error) {
    const apiError = toApiError(error)
    serverError.value = apiError.message
    setErrors(fieldErrors(apiError))
    emit('failed')
  }
})
</script>

<template>
  <form
    class="flex flex-col gap-4 rounded-3xl bg-surface p-4 shadow-card"
    novalidate
    @submit="onSubmit"
  >
    <ExpandTransition>
      <p
        v-if="serverError"
        role="alert"
        class="rounded-xl bg-danger-soft p-3 text-[15px] font-semibold text-red-800"
      >
        {{ serverError }}
      </p>
    </ExpandTransition>

    <FormField v-slot="{ field, id, invalid, describedBy }" name="title" label="العنوان">
      <AppInput
        :id="id"
        v-bind="field"
        :maxlength="ANNOUNCEMENT_TITLE_MAX"
        :invalid="invalid"
        :input-class="strongInput(invalid)"
        :aria-describedby="describedBy"
      />
    </FormField>

    <FormField
      v-slot="{ field, id, invalid, describedBy }"
      name="body"
      label="نص الإشعار"
      hint="يظهر على شاشة الهاتف المقفلة، فلا تكتب ما يخص زبوناً بعينه."
    >
      <AppTextarea
        :id="id"
        :model-value="field.modelValue == null ? '' : String(field.modelValue)"
        rows="4"
        :maxlength="ANNOUNCEMENT_BODY_MAX"
        :invalid="invalid"
        :class="!invalid && 'border-fg-subtle'"
        :aria-describedby="describedBy"
        @update:model-value="field['onUpdate:modelValue']($event)"
        @blur="field.onBlur"
      />
    </FormField>

    <div class="flex flex-col gap-2">
      <p class="text-sm font-semibold" aria-hidden="true">لمن يُرسَل</p>
      <SegmentedControl v-model="scope" :options="scopes" label="لمن يُرسَل" />
      <ExpandTransition>
        <AppButton
          v-if="scope === 'SELECTED'"
          variant="secondary"
          icon="users"
          block
          class="border-fg-subtle"
          :disabled="!audience.customers.length"
          @click="picking = true"
        >
          {{ chosen.length ? `اخترت ${customersLabel(chosen.length)}` : 'اختيار الزبائن' }}
        </AppButton>
      </ExpandTransition>
      <ExpandTransition>
        <p v-if="recipients.length" class="flex items-start gap-2 text-[15px]" role="status">
          <AppIcon name="users" :size="18" class="mt-0.5 shrink-0 text-gold-800" />
          <span
            ><strong>يصل إلى {{ customersLabel(recipients.length) }}:</strong>
            {{ reachLabel(recipients) }}.</span
          >
        </p>
      </ExpandTransition>
    </div>

    <ExpandTransition>
      <div v-if="written" class="flex flex-col gap-2">
        <p class="text-sm font-semibold">كما يظهر على الهاتف</p>
        <div class="flex gap-3 rounded-2xl bg-ink-950 p-4 text-white">
          <img src="/icon-192.png" alt="" width="40" height="40" class="size-10 rounded-xl" />
          <div class="min-w-0 flex-1">
            <p class="text-sm text-gold-300">{{ settings.settings?.shopName ?? 'Golden Touch' }}</p>
            <p class="font-bold wrap-anywhere">{{ values.title?.trim() || 'العنوان' }}</p>
            <p class="text-[15px] leading-relaxed wrap-anywhere whitespace-pre-line">
              {{ previewBody || 'نص الإشعار' }}
            </p>
          </div>
        </div>
      </div>
    </ExpandTransition>

    <ExpandTransition>
      <p
        v-if="blocked"
        role="status"
        class="flex items-start gap-2 rounded-xl bg-warning-soft p-3 text-[15px] font-semibold text-amber-950"
      >
        <AppIcon name="info" :size="18" class="mt-0.5 shrink-0" />
        {{ blocked }}
      </p>
    </ExpandTransition>

    <div class="flex flex-col gap-2">
      <AppButton
        type="submit"
        size="lg"
        icon="bell"
        block
        :loading="isSubmitting"
        :disabled="Boolean(blocked) || !recipients.length"
      >
        إرسال
      </AppButton>
      <p v-if="!blocked" class="text-center text-sm text-fg-muted">
        بقي لك اليوم {{ audience.remainingToday }} من {{ audience.dailyLimit }}
      </p>
    </div>

    <AudiencePicker
      v-model:open="picking"
      v-model:selected="selected"
      :customers="audience.customers"
    />
  </form>
</template>
