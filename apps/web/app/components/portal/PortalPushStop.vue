<script setup lang="ts">
import { useForm } from 'vee-validate'
import { object, string } from 'yup'

/**
 * إيقاف إشعارات الهاتف، في آخر صفحة الإشعارات وحدها وبكتابة كلمة: من أوقفها بنقرة عابرة يفوته
 * تذكير موعده. التفعيل في PortalPush بصفحة «مواعيدي». يغيب حيث لا إشعارات مفعّلة.
 */
const emit = defineEmits<{ stopped: [] }>()

const { state, busy, disable } = usePortalPush()
const toast = useToast()
const open = ref(false)

const { handleSubmit, resetForm } = useForm({
  validationSchema: object({
    word: string().test('stop-word', `اكتب الكلمة كما هي: ${STOP_WORD}`, isStopWord),
  }),
  initialValues: { word: '' },
})

watch(open, (isOpen) => {
  if (isOpen) resetForm({ values: { word: '' } })
})

const onSubmit = handleSubmit(async () => {
  if (busy.value || !(await disable())) return
  open.value = false
  toast.success('أُوقفت الإشعارات على هذا الجهاز')
  // الحوار يعيد التركيز إلى زره، والزر يختفي
  await nextTick()
  emit('stopped')
})
</script>

<template>
  <ExpandTransition>
    <div v-if="state === 'on'" class="border-t border-line pt-3">
      <AppButton variant="ghost" block @click="open = true">
        إيقاف الإشعارات على هذا الجهاز
      </AppButton>
    </div>
  </ExpandTransition>
  <AppModal v-model:open="open" title="إيقاف الإشعارات؟" size="sm" :persistent="busy">
    <form id="push-stop-form" class="flex flex-col gap-4" novalidate @submit="onSubmit">
      <p class="leading-relaxed text-fg-muted">
        لن يصل هذا الجهاز تذكير بموعدك ولا خبر بتغييره أو إلغائه.
      </p>
      <FormField
        v-slot="{ field, id, invalid, describedBy }"
        name="word"
        :label="`للتأكيد اكتب كلمة: ${STOP_WORD}`"
      >
        <AppInput
          :id="id"
          v-bind="field"
          :invalid="invalid"
          :aria-describedby="describedBy"
          :input-class="invalid ? undefined : 'border-fg-subtle'"
          autocomplete="off"
          data-autofocus
        />
      </FormField>
    </form>
    <template #footer>
      <AppButton variant="secondary" :disabled="busy" @click="open = false">تراجع</AppButton>
      <AppButton type="submit" form="push-stop-form" variant="danger" :loading="busy">
        إيقاف الإشعارات
      </AppButton>
    </template>
  </AppModal>
</template>
