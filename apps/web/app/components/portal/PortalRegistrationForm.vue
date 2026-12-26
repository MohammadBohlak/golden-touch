<script setup lang="ts">
import { useForm } from 'vee-validate'
import { object, string } from 'yup'
import type { PortalMe } from '~/types/api'

/** طلب جديد بكلمة مرور، أو تعديل اسم طلب مرفوض وهاتفه وإعادة إرساله (`previous`) */
const props = defineProps<{ previous?: PortalMe }>()
const emit = defineEmits<{ sent: [me: PortalMe]; outdated: [] }>()

const { $api } = useNuxtApp()
const serverError = ref('')
const showPassword = ref(false)

const { handleSubmit, isSubmitting, setErrors } = useForm({
  validationSchema: object({
    name: string()
      .trim()
      .required()
      .min(2)
      .max(80)
      .matches(PORTAL_NAME_PATTERN, 'اكتب اسمك بالحروف، بلا رموز')
      .label('الاسم'),
    phone: string()
      .trim()
      .required()
      .test('dialable', 'اكتب الرقم كاملاً، مثل 0991234567', (value) =>
        isDialablePhone(value ?? ''),
      )
      .label('رقم الهاتف'),
    ...(props.previous
      ? {}
      : { password: string().required().min(8).max(72).label('كلمة المرور') }),
  }),
  initialValues: {
    name: props.previous?.name ?? '',
    phone: props.previous?.phone ?? '',
    password: '',
  },
})

const onSubmit = handleSubmit(async (values) => {
  serverError.value = ''
  try {
    const profile = { name: values.name, phone: toLatinDigits(values.phone) }
    const me = await (props.previous
      ? $api<PortalMe>('/portal/me/resubmit', { method: 'POST', body: profile })
      : $api<PortalMe>('/portal/registrations', {
          method: 'POST',
          body: { ...profile, password: values.password },
        }))
    emit('sent', me)
  } catch (error) {
    const apiError = toApiError(error)
    // الجلسة أُبطلت، أو تغيّرت حالة الطلب أو أُغلقت البوابة: الصفحة تجلب الوضع الحالي
    if ([401, 409, 503].includes(apiError.status)) emit('outdated')
    if (apiError.status !== 401) serverError.value = apiError.message
    setErrors(fieldErrors(apiError))
  }
})
</script>

<template>
  <form class="flex flex-col gap-4" novalidate @submit="onSubmit">
    <ExpandTransition>
      <p
        v-if="serverError"
        role="alert"
        class="flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-sm font-semibold text-red-800"
      >
        <AppIcon name="alert" :size="18" class="mt-0.5" />
        {{ serverError }}
      </p>
    </ExpandTransition>
    <FormField v-slot="{ field, id, invalid, describedBy }" name="name" label="الاسم">
      <AppInput
        :id="id"
        v-bind="field"
        autocomplete="name"
        maxlength="80"
        :invalid="invalid"
        :input-class="strongInput(invalid)"
        :aria-describedby="describedBy"
      />
    </FormField>
    <FormField v-slot="{ field, id, invalid, describedBy }" name="phone" label="رقم الهاتف">
      <AppInput
        :id="id"
        v-bind="field"
        type="tel"
        inputmode="tel"
        dir="ltr"
        autocomplete="tel"
        maxlength="20"
        placeholder="09xx xxx xxx"
        :invalid="invalid"
        :input-class="strongInput(invalid)"
        :aria-describedby="describedBy"
      />
    </FormField>
    <FormField
      v-if="!previous"
      v-slot="{ field, id, invalid, describedBy }"
      name="password"
      label="كلمة المرور"
      hint="8 أحرف على الأقل، تدخل بها مع رقمك من أي جهاز"
    >
      <AppInput
        :id="id"
        v-bind="field"
        :type="showPassword ? 'text' : 'password'"
        dir="ltr"
        autocomplete="new-password"
        maxlength="72"
        :invalid="invalid"
        :input-class="strongInput(invalid)"
        :aria-describedby="describedBy"
      >
        <template #end>
          <PasswordToggle v-model="showPassword" />
        </template>
      </AppInput>
    </FormField>
    <AppButton type="submit" size="lg" block :loading="isSubmitting" class="mt-1">
      {{ previous ? 'إعادة إرسال الطلب' : 'إرسال الطلب' }}
    </AppButton>
  </form>
</template>
