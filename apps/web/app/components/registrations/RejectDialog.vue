<script setup lang="ts">
import { useForm } from 'vee-validate'
import { object, string } from 'yup'
import type { RegistrationItem } from '~/types/api'

const props = defineProps<{ registration: RegistrationItem | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ done: [] }>()

const { $api } = useNuxtApp()
const toast = useToast()
const serverError = ref('')

const { handleSubmit, isSubmitting, resetForm, setErrors, setFieldValue } = useForm({
  validationSchema: object({
    reason: string().trim().required().min(3).max(200).label('سبب الرفض'),
  }),
  initialValues: { reason: '' },
})

watch(open, (isOpen) => {
  if (!isOpen) return
  serverError.value = ''
  resetForm({ values: { reason: '' } })
})

const onSubmit = handleSubmit(async ({ reason }) => {
  if (!props.registration) return
  serverError.value = ''
  try {
    await $api(`/registrations/${props.registration.id}/reject`, {
      method: 'POST',
      body: { reason },
    })
    toast.success(`رُفض طلب ${props.registration.name}`)
    open.value = false
    emit('done')
  } catch (error) {
    const apiError = toApiError(error)
    if (apiError.status === 404 || apiError.status === 409) {
      toast.info(apiError.message)
      open.value = false
      emit('done')
      return
    }
    serverError.value = apiError.message
    setErrors(fieldErrors(apiError))
  }
})
</script>

<template>
  <AppModal
    v-model:open="open"
    title="رفض الطلب"
    :description="registration?.name"
    :persistent="isSubmitting"
  >
    <form id="reject-form" class="flex flex-col gap-4" novalidate @submit="onSubmit">
      <ExpandTransition>
        <p
          v-if="serverError"
          role="alert"
          class="rounded-xl bg-danger-soft p-3 text-sm font-semibold text-red-800"
        >
          {{ serverError }}
        </p>
      </ExpandTransition>
      <div class="flex flex-col gap-2" role="group" aria-label="أسباب جاهزة">
        <button
          v-for="preset in REJECT_PRESETS"
          :key="preset"
          type="button"
          class="min-h-11 rounded-xl border border-fg-subtle px-3.5 py-2 text-start text-[15px] font-semibold hover:border-ink-950 hover:bg-surface-muted"
          @click="setFieldValue('reason', preset)"
        >
          {{ preset }}
        </button>
      </div>
      <FormField
        v-slot="{ field, id, invalid, describedBy }"
        name="reason"
        label="سبب الرفض"
        hint="يراه الزبون كما تكتبه"
      >
        <AppTextarea
          :id="id"
          :model-value="field.modelValue == null ? '' : String(field.modelValue)"
          :invalid="invalid"
          :aria-describedby="describedBy"
          :class="!invalid && 'border-fg-subtle'"
          maxlength="200"
          @update:model-value="field['onUpdate:modelValue']($event)"
          @blur="field.onBlur"
        />
      </FormField>
    </form>
    <template #footer>
      <AppButton variant="secondary" :disabled="isSubmitting" @click="open = false"
        >إلغاء</AppButton
      >
      <AppButton type="submit" form="reject-form" variant="danger" icon="x" :loading="isSubmitting">
        رفض الطلب
      </AppButton>
    </template>
  </AppModal>
</template>
