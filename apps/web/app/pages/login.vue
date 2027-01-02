<script setup lang="ts">
import { useForm } from 'vee-validate'
import { object, string } from 'yup'
import type { PortalInfo } from '~/types/api'

definePageMeta({ layout: 'auth', title: 'تسجيل الدخول' })

const route = useRoute()
const { $api } = useNuxtApp()
const { login } = useAuth()
const serverError = ref('')
/** رقم وكلمة مرور لم يتطابقا: نخبر الزبون بما يفعله إن نسيها */
const forgot = ref(false)
const showPassword = ref(false)
/** زر إنشاء الحساب يختفي حين يُعلم أن التسجيل مغلق فقط؛ وإن فشل السؤال يبقى، وصفحته تعرض الخطأ */
const portal = useApiState((signal) => $api<PortalInfo>('/portal/info', { signal }), {
  immediate: true,
})

const { handleSubmit, isSubmitting } = useForm({
  validationSchema: object({
    identifier: string().test('identifier', (value, { createError }) => {
      const message = loginError(value ?? '')
      return message ? createError({ message }) : true
    }),
    password: string().required().label('كلمة المرور'),
  }),
  initialValues: { identifier: '', password: '' },
})

const onSubmit = handleSubmit(async ({ identifier, password }) => {
  const customer = loginKind(identifier) === 'phone'
  serverError.value = ''
  forgot.value = false
  try {
    if (customer) {
      const phone = toLatinDigits(identifier)
      await $api('/portal/login', { method: 'POST', body: { phone, password } })
    } else {
      await login(identifier.trim(), password)
    }
    await navigateTo(customer ? '/book' : safeRedirect(route.query.redirect), { replace: true })
  } catch (error) {
    const apiError = toApiError(error)
    serverError.value = apiError.message
    forgot.value = customer && apiError.status === 401
  }
})
</script>

<template>
  <div class="rounded-3xl bg-surface p-6 shadow-float sm:p-8">
    <h1 class="text-xl font-extrabold">تسجيل الدخول</h1>

    <ExpandTransition>
      <div
        v-if="serverError"
        role="alert"
        class="mt-5 flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-sm font-semibold text-red-800"
      >
        <AppIcon name="alert" :size="18" class="mt-0.5 shrink-0" />
        <div>
          <p>{{ serverError }}</p>
          <p v-if="forgot" class="mt-1 text-fg">
            {{
              portal.data.value?.enabled === false
                ? 'نسيتها؟ تواصل مع الصالون.'
                : 'نسيتها؟ أنشئ حساباً جديداً برقمك نفسه، ويراجعه الصالون.'
            }}
          </p>
        </div>
      </div>
    </ExpandTransition>

    <form class="mt-5 flex flex-col gap-4" novalidate @submit="onSubmit">
      <FormField v-slot="{ field, id, invalid, describedBy }" name="identifier" label="رقم الهاتف">
        <!-- لوحة email لا tel: الطاقم يكتب بريده في الحقل نفسه، ولوحة الأرقام بلا حروف -->
        <AppInput
          :id="id"
          v-bind="field"
          dir="ltr"
          inputmode="email"
          autocapitalize="none"
          spellcheck="false"
          autocomplete="username"
          maxlength="254"
          placeholder="09xx xxx xxx"
          :invalid="invalid"
          :input-class="strongInput(invalid)"
          :aria-describedby="describedBy"
        />
      </FormField>

      <FormField v-slot="{ field, id, invalid, describedBy }" name="password" label="كلمة المرور">
        <AppInput
          :id="id"
          v-bind="field"
          :type="showPassword ? 'text' : 'password'"
          dir="ltr"
          autocomplete="current-password"
          maxlength="128"
          :invalid="invalid"
          :input-class="strongInput(invalid)"
          :aria-describedby="describedBy"
        >
          <template #end>
            <PasswordToggle v-model="showPassword" />
          </template>
        </AppInput>
      </FormField>

      <AppButton type="submit" size="lg" block :loading="isSubmitting" class="mt-2">
        تسجيل الدخول
      </AppButton>
    </form>

    <ExpandTransition>
      <div v-if="portal.data.value || portal.error.value" class="mt-6 border-t border-line pt-5">
        <AppButton
          v-if="portal.data.value?.enabled !== false"
          to="/book/register"
          variant="secondary"
          size="lg"
          class="border-fg-subtle"
          block
        >
          زبون جديد؟ أنشئ حساباً
        </AppButton>
        <p v-else class="text-center text-sm text-fg-muted">لا تملك حساباً؟ تواصل مع الصالون.</p>
        <PortalLocationLink :located="Boolean(portal.data.value?.location)" class="mt-3" />
      </div>
    </ExpandTransition>
  </div>
</template>
